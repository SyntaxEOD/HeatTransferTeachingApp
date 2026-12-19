import type { Assumptions, FaceId, Problem } from '../types';
import { differentialTerms } from './equation';
import { facesFor } from './faces';
import { formatKatex, formatPlain } from './format';
import { solveCyl3 } from './cyl3d';
import { solveCylRPhi } from './cylrphi';
import { solveCylRZ } from './cylrz';
import { solveSphere } from './sphsteady';
import type { RadialSolution } from './radialCommon';
import { cylinderLength, phiSpan, radii, thetaSpan } from './radialCommon';
import type { Derivation, DerivationStep, StruckTerm } from './derive';

const E = '\\dot{e}_{\\text{gen}}';

function layoutOf(assumptions: Assumptions, problem: Problem): RadialSolution['layout'] {
  if (assumptions.coordinate === 'spherical') return assumptions.dimension === '3D' ? 'rthetaphi' : 'rtheta';
  if (assumptions.dimension === '3D') return 'rphiz';
  return problem.radialPlane === 'rphi' ? 'rphi' : 'rz';
}

function variableOf(layout: RadialSolution['layout']): Derivation['variable'] {
  if (layout === 'rz') return 'r, z';
  if (layout === 'rphi') return 'r, φ';
  if (layout === 'rphiz') return 'r, φ, z';
  if (layout === 'rtheta') return 'r, θ';
  return 'r, θ, φ';
}

function solveLayout(assumptions: Assumptions, problem: Problem, nTerms: number, referenceC2: number): RadialSolution {
  const layout = layoutOf(assumptions, problem);
  if (layout === 'rz') return solveCylRZ(problem, nTerms, referenceC2);
  if (layout === 'rphi') return solveCylRPhi(problem, nTerms, referenceC2);
  if (layout === 'rphiz') return solveCyl3(problem, nTerms, referenceC2);
  return solveSphere(problem, layout === 'rthetaphi', nTerms, referenceC2);
}

function struck(assumptions: Assumptions): StruckTerm[] {
  return differentialTerms(assumptions).map((term) => ({
    tex: term.tex,
    joiner: term.joiner,
    dropped: term.dropped,
  }));
}

function faceLine(problem: Problem, face: FaceId, assumptions: Assumptions): string {
  const bc =
    face === 'left'
      ? problem.left
      : face === 'right'
        ? problem.right
        : face === 'bottom'
          ? (problem.bottom ?? { type: 'insulated' as const })
          : face === 'top'
            ? (problem.top ?? { type: 'insulated' as const })
            : face === 'back'
              ? (problem.back ?? { type: 'insulated' as const })
              : (problem.front ?? { type: 'insulated' as const });
  const station =
    face === 'left'
      ? problem.geometry === 'solid'
        ? 'r=0'
        : 'r=r_1'
      : face === 'right'
        ? problem.geometry === 'solid'
          ? 'r=r_0'
          : 'r=r_2'
        : face === 'bottom'
          ? 'z=0'
          : face === 'top' && assumptions.coordinate === 'spherical'
            ? '\\theta=\\Theta'
            : face === 'top'
              ? 'z=H'
              : face === 'back'
                ? '\\phi=0'
                : '\\phi=\\Phi';
  if (problem.geometry === 'solid' && face === 'left') {
    const sector = (problem.phiMax ?? Math.PI * 2) < Math.PI * 2 - 1e-9 && problem.coordinate === 'cylindrical';
    return sector
      ? '\\text{At } r=0:\\quad T \\text{ stays bounded. The angle } \\phi \\text{ is undefined on the axis.}'
      : '\\text{At } r=0:\\quad \\partial T/\\partial r = 0';
  }
  if (face === 'right' && problem.coordinate === 'spherical' && bc.type === 'temperature' && (Math.abs(problem.polarAmp ?? 0) > 0 || Math.abs(problem.azimuthAmp ?? 0) > 0)) {
    return `T\\!\\left(r_2,\\theta,\\phi\\right) = ${formatKatex(bc.T)} + ${formatKatex(problem.polarAmp ?? 0)}\\cos\\theta + ${formatKatex(problem.azimuthAmp ?? 0)}\\sin\\theta\\cos\\phi`;
  }
  if (bc.type === 'temperature') return `T\\!\\left(${station}\\right) = ${formatKatex(bc.T)}`;
  if (bc.type === 'insulated' || bc.type === 'symmetry') return `\\left.\\dfrac{\\partial T}{\\partial n}\\right|_{${station}} = 0`;
  if (bc.type === 'flux') {
    const low = face === 'left' || face === 'bottom' || face === 'back';
    const positive = low ? bc.direction === 'into' : bc.direction === 'out';
    return `\\dot{q}\\!\\left(${station}\\right) = ${positive ? '+' : '-'}${formatKatex(bc.q)}`;
  }
  return `-k\\left.\\dfrac{\\partial T}{\\partial n}\\right|_{${station}} = ${formatKatex(bc.h)}\\left(T - ${formatKatex(bc.Tinf)}\\right)`;
}

export function buildRadialMultiDerivation(
  assumptions: Assumptions,
  problem: Problem,
  referenceC2: number,
  nTerms: number,
): Derivation {
  const solution = solveLayout(assumptions, problem, nTerms, referenceC2);
  const layout = solution.layout;
  const variable = variableOf(layout);
  const { r1, r2, solid } = radii(problem);
  const steps: DerivationStep[] = [];
  const faces = facesFor(assumptions.coordinate, assumptions.dimension, {
    geometry: problem.geometry,
    radialPlane: problem.radialPlane,
    phiMax: problem.phiMax,
    thetaMax: problem.thetaMax,
  });

  const reduced =
    layout === 'rz'
      ? problem.eGen === 0
        ? '\\dfrac{1}{r}\\dfrac{\\partial}{\\partial r}\\left(r\\dfrac{\\partial T}{\\partial r}\\right) + \\dfrac{\\partial^{2} T}{\\partial z^{2}} = 0'
        : `\\dfrac{1}{r}\\dfrac{\\partial}{\\partial r}\\left(r\\dfrac{\\partial T}{\\partial r}\\right) + \\dfrac{\\partial^{2} T}{\\partial z^{2}} + \\dfrac{${E}}{k} = 0`
      : layout === 'rphi'
        ? '\\dfrac{1}{r}\\dfrac{\\partial}{\\partial r}\\left(r\\dfrac{\\partial T}{\\partial r}\\right) + \\dfrac{1}{r^{2}}\\dfrac{\\partial^{2} T}{\\partial \\phi^{2}} = 0'
        : layout === 'rphiz'
          ? '\\dfrac{1}{r}\\dfrac{\\partial}{\\partial r}\\left(r\\dfrac{\\partial T}{\\partial r}\\right) + \\dfrac{1}{r^{2}}\\dfrac{\\partial^{2} T}{\\partial \\phi^{2}} + \\dfrac{\\partial^{2} T}{\\partial z^{2}} = 0'
          : layout === 'rtheta'
            ? '\\dfrac{1}{r^{2}}\\dfrac{\\partial}{\\partial r}\\left(r^{2}\\dfrac{\\partial T}{\\partial r}\\right) + \\dfrac{1}{r^{2}\\sin\\theta}\\dfrac{\\partial}{\\partial \\theta}\\left(\\sin\\theta\\dfrac{\\partial T}{\\partial \\theta}\\right) = 0'
            : '\\dfrac{1}{r^{2}}\\dfrac{\\partial}{\\partial r}\\left(r^{2}\\dfrac{\\partial T}{\\partial r}\\right) + \\dfrac{1}{r^{2}\\sin\\theta}\\dfrac{\\partial}{\\partial \\theta}\\left(\\sin\\theta\\dfrac{\\partial T}{\\partial \\theta}\\right) + \\dfrac{1}{r^{2}\\sin^{2}\\theta}\\dfrac{\\partial^{2} T}{\\partial \\phi^{2}} = 0';

  steps.push({
    id: 'equation',
    index: '1',
    title: 'Heat equation with the dropped terms struck',
    prose:
      'Start from the full heat equation in these coordinates. Steady state strikes the storage term, so α drops out. Directions that are not part of this setup are struck as well. What remains is the equation that the series has to satisfy. Çengel writes this constant-k equation in the chapter on the heat equation. The series below is the separation of that same equation. Çengel’s closed-form radial examples are the one-dimensional cases; the multidimensional series is not given there as a numbered formula.',
    struck: struck(assumptions),
    math: [reduced],
  });

  steps.push({
    id: 'bcs',
    index: '2',
    title: 'Boundary conditions in mathematical form',
    prose:
      'Each surface is written with the coordinates that remain free on that surface. Fourier’s law keeps its minus sign: q̇_r = −k ∂T/∂r, and the same pattern holds for φ, θ, and z, with the metric factor that belongs to that coordinate. On a low-coordinate face, heat entering the material is a positive axis flux. On a high-coordinate face, heat entering the material is a negative axis flux.',
    math: faces.map((face) => faceLine(problem, face, assumptions)),
  });

  if (solution.allFlux || solution.status === 'nosolution' || solution.status === 'nonunique') {
    steps.push({
      id: 'balance',
      index: '3',
      title: 'Global energy balance',
      prose: solution.message,
      math: solution.balance ? [solution.balance.tex + ' = 0', `\\text{residual} = ${formatKatex(solution.balance.residual)}`] : ['\\text{See the balance statement above.}'],
    });
  }

  if (problem.eGen !== 0) {
    steps.push({
      id: 'particular',
      index: solution.allFlux ? '4' : '3',
      title: 'Particular solution for generation',
      prose:
        (assumptions.coordinate === 'spherical'
          ? 'Uniform generation is removed by T_p(r) = −(ė_gen/(6k)) r². That choice satisfies the spherical Poisson equation. It changes a specified surface temperature and a specified radial flux, because T_p and its slope are not zero on a surface of fixed radius.'
          : 'Uniform generation is removed by T_p(r) = −(ė_gen/(4k)) r². That choice satisfies the cylindrical Poisson equation. It changes a specified radial temperature and a specified radial flux. An end at fixed z keeps a zero axial slope, so an insulated end stays homogeneous.') +
        (solution.changedBoundaries.length ? ` ${solution.changedBoundaries.join(' ')}` : ''),
      math: [
        solution.particularTex ??
          (assumptions.coordinate === 'spherical'
            ? 'T_p(r) = -\\dfrac{\\dot{e}_{\\text{gen}}}{6k} r^{2}'
            : 'T_p(r) = -\\dfrac{\\dot{e}_{\\text{gen}}}{4k} r^{2}'),
      ],
    });
  }

  const sepIndex = String(steps.length + 1);
  steps.push({
    id: 'separate',
    index: sepIndex,
    title: 'Eigenfunctions and why they appear',
    prose: `${solution.eigenfunctions} The product solution is substituted into the reduced equation, and the separation constant is chosen so that the homogeneous direction oscillates. The other direction then carries the matching radial or axial factor.`,
    math:
      layout === 'rz'
        ? ['T(r,z) = R(r)\\, Z(z)', 'r^{2} R\'\' + r R\' + \\lambda^{2} r^{2} R = 0', 'R(r) = c_1 J_0(\\lambda r) + c_2 Y_0(\\lambda r)']
        : layout === 'rphi'
          ? ['T(r,\\phi) = R(r)\\, \\Phi(\\phi)', '\\Phi\'\' + \\nu^{2} \\Phi = 0', 'R(r) = A r^{\\nu} + B r^{-\\nu}']
          : layout === 'rtheta' || layout === 'rthetaphi'
            ? ['T(r,\\theta) = R(r)\\, \\Theta(\\theta)', '\\dfrac{d}{d\\mu}\\left[(1-\\mu^{2})\\dfrac{d\\Theta}{d\\mu}\\right] + n(n+1)\\Theta = 0', '\\Theta = P_n(\\cos\\theta),\\quad R = A r^{n} + B r^{-n-1}']
            : ['T(r,\\phi,z) = R(r)\\, \\Phi(\\phi)\\, Z(z)', 'R = c_1 J_n(\\lambda r) + c_2 Y_n(\\lambda r)'],
  });

  steps.push({
    id: 'coefficients',
    index: String(steps.length + 1),
    title: 'Coefficients',
    prose:
      'Each coefficient is the integral of the surface datum times the eigenfunction, divided by the integral of the eigenfunction squared. On a cylindrical radius the weight is r. On a sphere the weight is sin θ, or the equivalent integral in cos θ. The plot keeps ' +
      `${solution.nTerms} terms.`,
    math: ['c_n = \\dfrac{1}{N_n}\\int f\\, \\psi_n\\, w\\, ds'],
  });

  const sample = samplePoint(layout, problem, solid, r1, r2);
  const resultMath: string[] = [];
  let resultProse = solution.message;
  if (solution.field && (solution.status === 'unique' || solution.status === 'nonunique')) {
    const T = solution.field.T(...sample.coords);
    resultMath.push(`T\\!\\left(${sample.label}\\right) = ${formatKatex(T)}\\ ^\\circ\\text{C}`);
    resultProse = `The field is the series, or the 1-D radial solution when the extra surfaces do not drive a second coordinate. The number below is that field at ${sample.where}, with the entered radii and k = ${formatPlain(problem.k, 2)} W/m·°C.`;
  } else {
    resultMath.push('\\text{No steady temperature field is returned for this case.}');
  }
  steps.push({
    id: 'result',
    index: String(steps.length + 1),
    title: 'Temperature and heat flux',
    prose: resultProse,
    math: resultMath,
  });

  steps.push({
    id: 'checks',
    index: String(steps.length + 1),
    title: 'Checks',
    prose:
      (solution.notes.join(' ') || 'The checks are the limit back to the 1-D radial solution, symmetry, and the energy balance.') +
      ' If the extra surfaces are insulated or symmetry planes, the field has to collapse to the existing 1-D cylinder or sphere.',
    math: [
      solid
        ? '\\text{Solid body: the singular radial term is omitted so } T \\text{ stays finite at } r = 0.'
        : `r_1 = ${formatKatex(r1)},\\quad r_2 = ${formatKatex(r2)}`,
      layout === 'rz' || layout === 'rphiz' ? `H = ${formatKatex(cylinderLength(problem))}` : `\\Phi = ${formatKatex(phiSpan(problem))}`,
      assumptions.coordinate === 'spherical' ? `\\Theta = ${formatKatex(thetaSpan(problem))}` : '\\text{Cylindrical coordinates }(r,\\phi,z).',
    ],
  });

  return {
    available: solution.status !== 'invalid' || solution.message.length > 0,
    reason: solution.message,
    variable,
    steps: solution.status === 'invalid' && !solution.field ? steps : steps,
  };
}

function samplePoint(
  layout: RadialSolution['layout'],
  problem: Problem,
  solid: boolean,
  r1: number,
  r2: number,
): { coords: number[]; label: string; where: string } {
  const r = solid ? r2 / 2 : 0.5 * (r1 + r2);
  if (layout === 'rz') return { coords: [r, cylinderLength(problem) / 2], label: `${formatKatex(r)},\\ ${formatKatex(cylinderLength(problem) / 2)}`, where: 'mid-radius and mid-length' };
  if (layout === 'rphi') return { coords: [r, phiSpan(problem) / 2], label: `${formatKatex(r)},\\ \\Phi/2`, where: 'mid-radius and mid-angle' };
  if (layout === 'rphiz') return { coords: [r, phiSpan(problem) / 2, cylinderLength(problem) / 2], label: 'r,\\ \\phi,\\ z', where: 'the middle of the cylinder' };
  if (layout === 'rtheta') return { coords: [r, thetaSpan(problem) / 2], label: `${formatKatex(r)},\\ \\Theta/2`, where: 'mid-radius and mid-polar-angle' };
  return { coords: [r, thetaSpan(problem) / 2, 0], label: 'r,\\ \\theta,\\ \\phi', where: 'the middle of the sphere' };
}

export function radialSolutionFor(
  assumptions: Assumptions,
  problem: Problem,
  nTerms: number,
  referenceC2: number,
): RadialSolution {
  return solveLayout(assumptions, problem, nTerms, referenceC2);
}
