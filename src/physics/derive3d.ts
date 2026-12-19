import type { Assumptions, BoundaryCondition, FaceId, Problem } from '../types';
import { differentialTerms } from './equation';
import { faceAxis, faceSymbols, isLowFace } from './faces';
import { formatKatex, formatPlain } from './format';
import { boundary3, solve3D, type Solution3D } from './sov3d';
import type { Derivation, DerivationStep, StruckTerm } from './derive';

const E = '\\dot{e}_{\\text{gen}}';
const FACES: FaceId[] = ['left', 'right', 'bottom', 'top', 'back', 'front'];

function facePoint(face: FaceId): string {
  if (face === 'left') return '0, y, z';
  if (face === 'right') return 'L, y, z';
  if (face === 'bottom') return 'x, 0, z';
  if (face === 'top') return 'x, H, z';
  if (face === 'back') return 'x, y, 0';
  return 'x, y, W';
}

function faceStationTex(face: FaceId): string {
  if (face === 'left') return 'x=0';
  if (face === 'right') return 'x=L';
  if (face === 'bottom') return 'y=0';
  if (face === 'top') return 'y=H';
  if (face === 'back') return 'z=0';
  return 'z=W';
}

function slopeAt(face: FaceId): string {
  const axis = faceAxis(face);
  return `\\left.\\dfrac{\\partial T}{\\partial ${axis}}\\right|_{${faceStationTex(face)}}`;
}

function fourierAt(face: FaceId): string {
  const axis = faceAxis(face);
  return `\\dot{q}_{${axis}}\\!\\left(${facePoint(face)}\\right) = -k ${slopeAt(face)}`;
}

function faceMath(problem: Problem): string[] {
  return FACES.flatMap((face) => {
    const bc: BoundaryCondition = boundary3(problem, face);
    const point = facePoint(face);
    const axis = faceAxis(face);
    const symbols = faceSymbols(face);
    const low = isLowFace(face);
    const lines: string[] = [];

    switch (bc.type) {
      case 'temperature':
        lines.push(`T\\!\\left(${point}\\right) = ${symbols.T}`);
        lines.push(fourierAt(face));
        break;
      case 'insulated':
      case 'symmetry':
        lines.push(`${slopeAt(face)} = 0`);
        lines.push(`\\dot{q}_{${axis}}\\!\\left(${point}\\right) = 0`);
        lines.push(fourierAt(face));
        break;
      case 'flux': {
        const into = bc.direction === 'into';
        const positive = low ? into : !into;
        const sign = positive ? '+' : '-';
        lines.push(`\\dot{q}_{${axis}}\\!\\left(${point}\\right) = ${sign}${symbols.q}`);
        lines.push(`-k ${slopeAt(face)} = ${sign}${symbols.q}`);
        break;
      }
      case 'convection':
        if (low) {
          lines.push(`\\dot{q}_{${axis}}\\!\\left(${point}\\right) = ${symbols.h}\\left(${symbols.Tinf}-T\\!\\left(${point}\\right)\\right)`);
          lines.push(`-k ${slopeAt(face)} = ${symbols.h}\\left(${symbols.Tinf}-T\\!\\left(${point}\\right)\\right)`);
        } else {
          lines.push(`\\dot{q}_{${axis}}\\!\\left(${point}\\right) = ${symbols.h}\\left(T\\!\\left(${point}\\right)-${symbols.Tinf}\\right)`);
          lines.push(`-k ${slopeAt(face)} = ${symbols.h}\\left(T\\!\\left(${point}\\right)-${symbols.Tinf}\\right)`);
        }
        break;
    }
    return lines;
  });
}

function struckEquation(assumptions: Assumptions): StruckTerm[] {
  return differentialTerms(assumptions).map((term) => ({
    tex: term.tex,
    joiner: term.joiner,
    dropped: term.dropped,
  }));
}

export function buildDerivation3D(
  assumptions: Assumptions,
  problem: Problem,
  solution: Solution3D,
  referenceC2: number,
): Derivation {
  const H = problem.H ?? 0;
  const W = problem.W ?? 0;
  const steps: DerivationStep[] = [];

  const reduced =
    problem.eGen === 0
      ? '\\dfrac{\\partial^{2} T}{\\partial x^{2}} + \\dfrac{\\partial^{2} T}{\\partial y^{2}} + \\dfrac{\\partial^{2} T}{\\partial z^{2}} = 0'
      : `\\dfrac{\\partial^{2} T}{\\partial x^{2}} + \\dfrac{\\partial^{2} T}{\\partial y^{2}} + \\dfrac{\\partial^{2} T}{\\partial z^{2}} + \\dfrac{${E}}{k} = 0`;

  steps.push({
    id: 'equation',
    index: '1',
    title: 'Heat equation with the dropped terms struck',
    prose:
      problem.eGen === 0
        ? 'Start from the full heat equation. Steady state strikes the storage term, so α drops out. No generation strikes ė_gen/k. The surviving equation is Laplace’s equation on the block. Temperature depends on x, y, and z, so the equation is not an ordinary differential equation and cannot be integrated twice the way the 1-D wall is.'
        : 'Start from the full heat equation. Steady state strikes the storage term, so α drops out. Uniform generation stays as ė_gen/k, and the surviving equation is Poisson’s equation on the block. Heat is free to move in x, in y, and in z.',
    struck: struckEquation(assumptions),
    math: [reduced],
  });

  steps.push({
    id: 'bcs',
    index: '2',
    title: 'Boundary conditions in mathematical form',
    prose:
      'Each face is written as a function of the two coordinates that run on that face. The diagram labels each face by its station: x = 0 is T(0, y, z), x = L is T(L, y, z), y = 0 is T(x, 0, z), y = H is T(x, H, z), z = 0 is T(x, y, 0), and z = W is T(x, y, W). Fourier’s law keeps its minus sign on every face: q̇_x = −k ∂T/∂x, q̇_y = −k ∂T/∂y, and q̇_z = −k ∂T/∂z. On a low-coordinate face, heat entering the block is a positive axis flux. On a high-coordinate face, heat entering the block is a negative axis flux.',
    math: faceMath(problem),
  });

  if (solution.allFlux) {
    const balance = solution.balance;
    steps.push({
      id: 'balance',
      index: '3',
      title: 'Global energy balance',
      prose:
        solution.status === 'nosolution'
          ? `Every face prescribes a heat flux, or is insulated or a symmetry plane. A steady field can exist only when the heat entering the block, plus generation, equals the heat leaving. ${balance?.note ?? ''} ${solution.message}`
          : `Every face prescribes a heat flux, or is insulated or a symmetry plane. The global balance closes, so a steady field exists. ${balance?.note ?? ''} ${solution.message}`,
      math: balance
        ? [balance.tex + ' = 0', `\\text{residual} = ${formatKatex(balance.residual)}\\ \\text{W}`]
        : ['\\text{The flux balance could not be formed.}'],
    });
    if (solution.status === 'nonunique' && solution.field) {
      const sample = solution.field;
      steps.push({
        id: 'neumann',
        index: '4',
        title: 'Temperature and heat flux',
        prose:
          'With uniform flux on every face, the steady field is a quadratic: the second derivatives are constant and their sum cancels generation. The plotted field uses the reference temperature at the origin. Any other constant is equally valid, and the heat flux does not depend on that constant.',
        math: [
          `T(x,y,z) = ${formatKatex(referenceC2)} + \\text{the quadratic fixed by the six fluxes}`,
          `T(L/2, H/2, W/2) = ${formatKatex(sample.T(problem.L / 2, H / 2, W / 2))}\\ ^\\circ\\text{C}`,
          `\\dot{q}_x(L/2, H/2, W/2) = ${formatKatex(sample.qx(problem.L / 2, H / 2, W / 2))}\\ \\text{W/m}^{2}`,
          `\\dot{q}_y(L/2, H/2, W/2) = ${formatKatex(sample.qy(problem.L / 2, H / 2, W / 2))}\\ \\text{W/m}^{2}`,
          `\\dot{q}_z(L/2, H/2, W/2) = ${formatKatex(sample.qz(problem.L / 2, H / 2, W / 2))}\\ \\text{W/m}^{2}`,
        ],
      });
    }
    return {
      available: true,
      reason: solution.message,
      variable: 'x, y, z',
      steps,
    };
  }

  if (problem.eGen !== 0) {
    steps.push({
      id: 'particular',
      index: '3',
      title: 'Particular solution for generation',
      prose:
        `Uniform generation is removed with one particular solution, T_p(x) = −(ė_gen/(2k)) x². It satisfies d²T_p/dx² + ė_gen/k = 0 and does not depend on y or z. Write T = T_p + θ. Then θ satisfies Laplace’s equation, and the face conditions on θ are the original conditions shifted by T_p. ${solution.changedBoundaries.join(' ')}`,
      math: [
        solution.particularTex ?? `T_p(x) = -\\dfrac{${E}}{2k} x^{2}`,
        '\\dfrac{\\partial^{2}\\theta}{\\partial x^{2}} + \\dfrac{\\partial^{2}\\theta}{\\partial y^{2}} + \\dfrac{\\partial^{2}\\theta}{\\partial z^{2}} = 0',
      ],
    });
  }

  const splitIndex = problem.eGen !== 0 ? '4' : '3';
  const subLines =
    solution.subproblems.length === 0
      ? ['\\theta(x,y,z) = 0']
      : solution.subproblems.map(
          (item, index) =>
            `\\theta_{${index + 1}}:\\ \\text{nonhomogeneous on the } ${item.face} \\text{ face; sinh or cosh in } ${item.hyperbolicAxis}`,
        );

  steps.push({
    id: 'split',
    index: splitIndex,
    title: 'Superposition split',
    prose:
      `A combination of the five uniform boundary-condition types is separable once the problem is split. Each subproblem keeps one nonhomogeneous face. The other five faces are replaced by the homogeneous form of their own condition: specified temperature becomes 0, a flux or insulation or symmetry condition becomes zero slope, and convection becomes convection to a fluid at 0 °C. The subproblem solutions are added. In each subproblem the sinh or cosh factor is placed in the direction whose faces include that subproblem’s nonhomogeneous condition. ${solution.subproblems.map((item) => `The ${item.face} subproblem uses ${item.eigenvalueFamily}, with the hyperbolic factor in ${item.hyperbolicAxis}.`).join(' ')}`,
    math: ['\\theta = \\theta_1 + \\theta_2 + \\theta_3 + \\theta_4 + \\theta_5 + \\theta_6', ...subLines],
  });

  const first = solution.subproblems[0];
  const sepIndex = problem.eGen !== 0 ? '5' : '4';
  const hyperbolic = first?.hyperbolicAxis ?? 'z';
  const others = (['x', 'y', 'z'] as const).filter((axis) => axis !== hyperbolic);
  steps.push({
    id: 'separate',
    index: sepIndex,
    title: 'Separate one subproblem',
    prose: first
      ? `Take the subproblem whose nonhomogeneous face is the ${first.face} face. Assume a product θ = X(x) Y(y) Z(z). Laplace’s equation separates. The two directions parallel to the nonhomogeneous face oscillate and produce eigenvalues. The remaining direction is the one that contains the nonhomogeneous face, so that direction carries sinh and cosh of the combined eigenvalue γ = √(λ² + μ²), or a straight line when γ = 0. The eigenvalue families are ${first.eigenvalueFamily}. The same construction is repeated for every other subproblem, with the hyperbolic direction turned toward that subproblem’s nonhomogeneous face.`
      : 'Every face is already homogeneous after the generation shift, so θ is zero and the temperature is the particular solution alone.',
    math: first
      ? [
          '\\theta(x,y,z) = X(x)\\, Y(y)\\, Z(z)',
          `\\dfrac{${others[0] === 'x' ? "X''" : others[0] === 'y' ? "Y''" : "Z''"}}{${others[0] === 'x' ? 'X' : others[0] === 'y' ? 'Y' : 'Z'}} = -\\lambda^{2},\\quad \\dfrac{${others[1] === 'x' ? "X''" : others[1] === 'y' ? "Y''" : "Z''"}}{${others[1] === 'x' ? 'X' : others[1] === 'y' ? 'Y' : 'Z'}} = -\\mu^{2}`,
          `\\gamma^{2} = \\lambda^{2} + \\mu^{2}`,
          hyperbolic === 'x'
            ? "X'' - \\gamma^{2} X = 0"
            : hyperbolic === 'y'
              ? "Y'' - \\gamma^{2} Y = 0"
              : "Z'' - \\gamma^{2} Z = 0",
        ]
      : ['\\theta(x,y,z) = 0'],
  });

  const coeffIndex = problem.eGen !== 0 ? '6' : '5';
  steps.push({
    id: 'fourier',
    index: coeffIndex,
    title: 'Double Fourier coefficients',
    prose:
      'The eigenfunctions of the two homogeneous directions are orthogonal on the nonhomogeneous face. The coefficient of each product mode is the double integral of the nonhomogeneous datum times both eigenfunctions, divided by the product of the two norms. When generation has made a temperature or a fluid temperature vary with x, that integral uses the shifted function, not a single number. The series drawn here keeps ' +
      `${solution.nTerms} modes in each of the two oscillating directions, so each subproblem keeps up to ${solution.nTerms * solution.nTerms} product terms.`,
    math: [
      'c_{mn} = \\dfrac{1}{N_m N_n}\\iint f(s,t)\\, U_m(s)\\, V_n(t)\\, ds\\, dt',
      'N_m = \\int U_m^{2}\\, ds,\\quad \\quad N_n = \\int V_n^{2}\\, dt',
      `m,n = 1,\\ldots,${solution.nTerms}`,
    ],
  });

  const resultIndex = problem.eGen !== 0 ? '7' : '6';
  const resultMath: string[] = [];
  let resultProse = '';
  if (solution.status === 'unique' && solution.field) {
    const field = solution.field;
    const cx = problem.L / 2;
    const cy = H / 2;
    const cz = W / 2;
    resultMath.push(
      problem.eGen === 0
        ? 'T(x,y,z) = \\sum_p \\theta_p(x,y,z)'
        : `T(x,y,z) = -\\dfrac{${E}}{2k} x^{2} + \\sum_p \\theta_p(x,y,z)`,
      `T\\!\\left(${formatKatex(cx)}, ${formatKatex(cy)}, ${formatKatex(cz)}\\right) = ${formatKatex(field.T(cx, cy, cz))}\\ ^\\circ\\text{C}`,
      `\\dot{q}_x = -k\\dfrac{\\partial T}{\\partial x},\\quad \\dot{q}_y = -k\\dfrac{\\partial T}{\\partial y},\\quad \\dot{q}_z = -k\\dfrac{\\partial T}{\\partial z}`,
      `\\dot{q}_x\\!\\left(${formatKatex(cx)}, ${formatKatex(cy)}, ${formatKatex(cz)}\\right) = ${formatKatex(field.qx(cx, cy, cz))}\\ \\text{W/m}^{2}`,
      `\\dot{q}_y\\!\\left(${formatKatex(cx)}, ${formatKatex(cy)}, ${formatKatex(cz)}\\right) = ${formatKatex(field.qy(cx, cy, cz))}\\ \\text{W/m}^{2}`,
      `\\dot{q}_z\\!\\left(${formatKatex(cx)}, ${formatKatex(cy)}, ${formatKatex(cz)}\\right) = ${formatKatex(field.qz(cx, cy, cz))}\\ \\text{W/m}^{2}`,
    );
    resultProse = `The symbolic sum comes first. The numbers are the same series with L = ${formatPlain(problem.L, 3)} m, H = ${formatPlain(H, 3)} m, W = ${formatPlain(W, 3)} m, and k = ${formatPlain(problem.k, 2)} W/m·°C, evaluated at the center of the block. Positive q̇_x points in +x, positive q̇_y points in +y, and positive q̇_z points in +z. The heat rate through a face is the integral of that flux over the face.`;
  } else {
    resultMath.push('\\text{No steady } T(x,y,z).');
    resultProse = solution.message;
  }

  steps.push({
    id: 'result',
    index: resultIndex,
    title: 'Temperature and heat flux',
    prose: resultProse,
    math: resultMath,
  });

  const checkIndex = problem.eGen !== 0 ? '8' : '7';
  const checkMath: string[] = [];
  if (solution.balance) {
    checkMath.push(solution.balance.tex + ' = 0', `\\text{residual} = ${formatKatex(solution.balance.residual)}\\ \\text{W}`);
  }
  checkMath.push(
    '\\text{If the back and front faces are insulated, } T \\text{ does not depend on } z \\text{ and the field matches the 2-D rectangle.}',
    '\\text{If the } y \\text{ and } z \\text{ faces are insulated, } T \\text{ depends only on } x \\text{ and the field matches the 1-D wall.}',
  );

  const cornerProse =
    solution.cornerNotes.length > 0
      ? solution.cornerNotes.join(' ')
      : 'No pair of adjacent faces imposes two different specified temperatures.';

  const balanceProse = solution.balance ? solution.balance.note : 'The energy balance could not be formed from this series.';

  steps.push({
    id: 'checks',
    index: checkIndex,
    title: 'Checks',
    prose:
      `${balanceProse} ${cornerProse} Insulating the back and front faces recovers the 2-D rectangle. Insulating every y and z face recovers the 1-D wall.`,
    math: checkMath,
  });

  return {
    available: solution.status !== 'invalid',
    reason: solution.message,
    variable: 'x, y, z',
    steps: solution.status === 'invalid' ? [] : steps,
  };
}

/** Used by the KaTeX audit so every 3-D expression is rendered once. */
export function derivation3DForAudit(problem: Problem): Derivation {
  return buildDerivation3D(
    {
      coordinate: 'cartesian',
      dimension: '3D',
      steady: true,
      constantK: true,
      generation: problem.eGen !== 0,
      directions: ['+x', '+y', '+z'],
    },
    problem,
    solve3D(problem, 4),
    40,
  );
}
