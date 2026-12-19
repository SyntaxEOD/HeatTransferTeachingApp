import type { Assumptions, BoundaryCondition, Problem } from '../types';
import { integrability } from './assumptions';
import { algebra } from './algebra';
import { buildDerivation2D } from './derive2d';
import { buildDerivation3D } from './derive3d';
import { buildRadialMultiDerivation } from './deriveRadial';
import { formatKatex, formatPlain, polynomialTex } from './format';
import { domainOf, field, type Solution } from './solve';
import { solve2D } from './sov2d';
import { solve3D } from './sov3d';
import { translate } from './translate';
import { buildTransientDerivation } from './deriveTransient';
import type { TransientInput } from './transient';

const E = '\\dot{e}_{\\text{gen}}';

export interface StruckTerm {
  tex: string;
  joiner: '' | '+' | '-' | '=';
  dropped: boolean;
}

export interface DerivationStep {
  id: string;
  index: string;
  title: string;
  prose: string;
  math: string[];
  /** Full equation with dropped terms struck through, drawn above the math lines. */
  struck?: StruckTerm[];
}

export interface Derivation {
  available: boolean;
  reason: string;
  variable:
    | 'x'
    | 'r'
    | 'x, y'
    | 'x, y, z'
    | 'r, z'
    | 'r, φ'
    | 'r, φ, z'
    | 'r, θ'
    | 'r, θ, φ'
    | 'x, t'
    | 'r, t'
    | 'x, y, t'
    | 'x, y, z, t'
    | 'r, z, t'
    | 'r, φ, t'
    | 'r, φ, z, t'
    | 'r, θ, t'
    | 'r, θ, φ, t';
  steps: DerivationStep[];
}

function numericProfile(problem: Problem, C1: number, C2: number): { temperature: string; flux: string } {
  const shape = field(problem, C1, C2);
  return {
    temperature: `T(x) = ${polynomialTex([
      { coef: C2, basis: '' },
      { coef: C1, basis: 'x' },
      { coef: shape.a, basis: 'x^{2}' },
    ])}`,
    flux: `\\dot{q}_x(x) = ${polynomialTex([
      { coef: -problem.k * C1, basis: '' },
      { coef: problem.eGen, basis: 'x' },
    ])}`,
  };
}

export function buildDerivation(
  assumptions: Assumptions,
  problem: Problem,
  solution: Solution,
  referenceC2: number,
  nTerms = 40,
  transient?: TransientInput,
): Derivation {
  const gate = integrability(assumptions);
  if (!gate.ok) {
    return {
      available: false,
      reason: gate.reason,
      variable:
        assumptions.coordinate === 'cartesian'
          ? assumptions.dimension === '3D'
            ? 'x, y, z'
            : assumptions.dimension === '2D'
              ? 'x, y'
              : 'x'
          : assumptions.dimension === '1D'
            ? 'r'
            : assumptions.coordinate === 'spherical'
              ? assumptions.dimension === '3D'
                ? 'r, θ, φ'
                : 'r, θ'
              : assumptions.dimension === '3D'
                ? 'r, φ, z'
                : 'r, z',
      steps: [],
    };
  }
  if (!assumptions.steady && transient) {
    return buildTransientDerivation(assumptions, problem, transient);
  }
  if (assumptions.coordinate === 'cartesian' && assumptions.dimension === '3D') {
    return buildDerivation3D(assumptions, problem, solve3D(problem, nTerms, referenceC2), referenceC2);
  }
  if (assumptions.coordinate === 'cartesian' && assumptions.dimension === '2D') {
    return buildDerivation2D(assumptions, problem, solve2D(problem, nTerms, referenceC2), referenceC2);
  }
  if ((problem.coordinate ?? 'cartesian') !== 'cartesian' && assumptions.dimension !== '1D') {
    return buildRadialMultiDerivation(assumptions, problem, referenceC2, nTerms);
  }
  if ((problem.coordinate ?? 'cartesian') !== 'cartesian') {
    return buildRadialDerivation(problem, solution, referenceC2, gate.reason);
  }

  const e = problem.eGen;
  const ode =
    e === 0
      ? '\\dfrac{d^{2}T}{dx^{2}} = 0'
      : `\\dfrac{d^{2}T}{dx^{2}} + \\dfrac{${E}}{k} = 0`;
  const closed = algebra(problem);
  const left = translate('left', problem.left);
  const right = translate('right', problem.right);

  const rightLines =
    problem.right.type === 'convection'
      ? [
          `\\text{At } x = L:\\quad -k\\left(-\\dfrac{${E}}{k}L+C_1\\right)`,
          `= h_2\\left(-\\dfrac{${E}L^{2}}{2k}+C_1 L+C_2-T_{\\infty 2}\\right)`,
        ]
      : [`\\text{At } x = L:\\quad ${right.substitutedTex}`];
  const step4Math = [`\\text{At } x = 0:\\quad ${left.substitutedTex}`, ...rightLines];
  if (solution.status === 'unique' || solution.status === 'nonunique') {
    step4Math.push(closed.c1Tex, closed.c2Tex);
  }

  let step4Prose =
    'Each boundary condition is written with the integrals substituted in. The first integration says the slope at x = 0 is exactly C₁, and T(0) is exactly C₂.';
  if (solution.status === 'nosolution') {
    step4Prose = `${step4Prose} ${solution.message}`;
  } else if (solution.status === 'nonunique') {
    step4Prose = `${step4Prose} ${solution.message}`;
  } else if (solution.status === 'invalid') {
    step4Prose = solution.message;
  } else {
    step4Prose = `${step4Prose} The two equations fix both constants.`;
  }

  const step5Math: string[] = [];
  let step5Prose = '';
  if (solution.status === 'unique' && solution.C1 !== null && solution.C2 !== null) {
    const numbers = numericProfile(problem, solution.C1, solution.C2);
    step5Math.push(closed.tTex, numbers.temperature, closed.qTex, numbers.flux);
    step5Prose = `Symbolic result first, then the same profile with L = ${formatPlain(problem.L, 3)} m and k = ${formatPlain(problem.k, 2)} W/m·°C filled in. x is in meters, T is in °C, and q̇_x is in W/m². Positive q̇_x points in the +x direction.`;
  } else if (solution.status === 'nonunique' && solution.C1 !== null) {
    const numbers = numericProfile(problem, solution.C1, referenceC2);
    step5Math.push(closed.tTex, `${numbers.temperature} \\quad\\text{with the chosen } C_2`, numbers.flux);
    step5Prose =
      'The shape of the profile is fixed. The plotted curve uses the reference temperature you set for C₂; any other constant is an equally valid steady solution. The heat flux does not depend on that constant.';
  } else if (solution.status === 'nosolution') {
    step5Math.push('\\text{No steady } T(x) \\text{ and no steady } \\dot{q}_x(x).');
    step5Prose = solution.message;
  } else {
    step5Math.push('\\text{The constants are not available for these inputs.}');
    step5Prose = solution.message;
  }

  return {
    available: true,
    reason: gate.reason,
    variable: 'x',
    steps: [
      {
        id: 'ode',
        index: '1',
        title: 'Reduced governing equation',
        prose:
          e === 0
            ? 'Steady, one-dimensional, constant-k conduction with no generation collapses to the statement that the slope does not change with x.'
            : 'Steady, one-dimensional, constant-k conduction with uniform generation collapses to an ordinary differential equation. The generation term survives as ė_gen/k.',
        math: [ode],
      },
      {
        id: 'first',
        index: '2',
        title: 'First integration',
        prose: 'Integrate once with respect to x. The term −(ė_gen/k) x is zero at x = 0, so C₁ is exactly the slope on the left face.',
        math: [`\\dfrac{dT}{dx} = -\\dfrac{${E}}{k} x + C_1`],
      },
      {
        id: 'second',
        index: '3',
        title: 'Second integration',
        prose: 'Integrate again. C₂ is the temperature at x = 0. Both constants are still unknown until the boundary conditions are applied.',
        math: [`T(x) = -\\dfrac{${E}}{2k} x^{2} + C_1 x + C_2`],
      },
      {
        id: 'constants',
        index: '4',
        title: 'Apply the two boundary conditions',
        prose: step4Prose,
        math: step4Math,
      },
      {
        id: 'result',
        index: '5',
        title: 'Temperature and heat flux',
        prose: step5Prose,
        math: step5Math,
      },
    ],
  };
}

function signedFlux(face: 'left' | 'right', bc: BoundaryCondition): string {
  if (bc.type === 'insulated' || bc.type === 'symmetry') return '0';
  if (bc.type !== 'flux') return '';
  const into = bc.direction === 'into';
  const positive = face === 'left' ? into : !into;
  const symbol = face === 'left' ? '\\dot{q}_{1}' : '\\dot{q}_{2}';
  return positive ? `+${symbol}` : `-${symbol}`;
}

function radialNumeric(problem: Problem, C1: number, C2: number): { temperature: string; flux: string } {
  const domain = domainOf(problem);
  const shape = field(problem, C1, C2);
  const temperature =
    domain.kind === 'cylinder'
      ? `T(r) = ${polynomialTex([
          { coef: C2, basis: '' },
          { coef: C1, basis: '\\ln r' },
          { coef: shape.a, basis: 'r^{2}' },
        ])}`
      : `T(r) = ${polynomialTex([
          { coef: C2, basis: '' },
          { coef: C1, basis: 'r^{-1}' },
          { coef: shape.a, basis: 'r^{2}' },
        ])}`;
  const fluxCoef = domain.kind === 'cylinder' ? problem.eGen / 2 : problem.eGen / 3;
  const singular = domain.kind === 'cylinder' ? -problem.k * C1 : problem.k * C1;
  const singularBasis = domain.kind === 'cylinder' ? 'r^{-1}' : 'r^{-2}';
  return {
    temperature,
    flux: `\\dot{q}_r(r) = ${polynomialTex([
      { coef: singular, basis: singularBasis },
      { coef: fluxCoef, basis: 'r' },
    ])}`,
  };
}

function textbookProfile(problem: Problem): string | null {
  const domain = domainOf(problem);
  const e = problem.eGen;
  if (domain.solid && problem.right.type === 'convection') {
    const denom = domain.kind === 'cylinder' ? '2h' : '3h';
    const cond = domain.kind === 'cylinder' ? '4k' : '6k';
    return `T(r) = T_{\\infty} + \\dfrac{${E} r_{0}}{${denom}} + \\dfrac{${E}}{${cond}}\\left(r_{0}^{2}-r^{2}\\right)`;
  }
  if (domain.solid && problem.right.type === 'temperature' && e !== 0) {
    const cond = domain.kind === 'cylinder' ? '4k' : '6k';
    return `T(r) = T_{2} + \\dfrac{${E}}{${cond}}\\left(r_{0}^{2}-r^{2}\\right)`;
  }
  if (!domain.solid && e === 0 && problem.left.type === 'temperature' && problem.right.type === 'temperature') {
    if (domain.kind === 'cylinder') {
      return 'T(r) = T_{1} + \\dfrac{T_{2}-T_{1}}{\\ln(r_{2}/r_{1})}\\ln\\dfrac{r}{r_{1}}';
    }
    return 'T(r) = T_{2} + \\dfrac{T_{1}-T_{2}}{1/r_{1}-1/r_{2}}\\left(\\dfrac{1}{r}-\\dfrac{1}{r_{2}}\\right)';
  }
  return null;
}

function buildRadialDerivation(problem: Problem, solution: Solution, referenceC2: number, reason: string): Derivation {
  const domain = domainOf(problem);
  const cylinder = domain.kind === 'cylinder';
  const body = cylinder ? 'cylinder' : 'sphere';
  const ode =
    problem.eGen === 0
      ? cylinder
        ? '\\dfrac{1}{r}\\dfrac{d}{dr}\\left(r\\dfrac{dT}{dr}\\right) = 0'
        : '\\dfrac{1}{r^{2}}\\dfrac{d}{dr}\\left(r^{2}\\dfrac{dT}{dr}\\right) = 0'
      : cylinder
        ? `\\dfrac{1}{r}\\dfrac{d}{dr}\\left(r\\dfrac{dT}{dr}\\right) + \\dfrac{${E}}{k} = 0`
        : `\\dfrac{1}{r^{2}}\\dfrac{d}{dr}\\left(r^{2}\\dfrac{dT}{dr}\\right) + \\dfrac{${E}}{k} = 0`;
  const first = cylinder
    ? `\\dfrac{dT}{dr} = -\\dfrac{${E}}{2k} r + \\dfrac{C_1}{r}`
    : `\\dfrac{dT}{dr} = -\\dfrac{${E}}{3k} r - \\dfrac{C_1}{r^{2}}`;
  const second = cylinder
    ? `T(r) = -\\dfrac{${E}}{4k} r^{2} + C_1 \\ln r + C_2`
    : `T(r) = -\\dfrac{${E}}{6k} r^{2} + \\dfrac{C_1}{r} + C_2`;
  const fluxGeneral = cylinder
    ? `\\dot{q}_r(r) = \\dfrac{${E}}{2} r - \\dfrac{k C_1}{r}`
    : `\\dot{q}_r(r) = \\dfrac{${E}}{3} r + \\dfrac{k C_1}{r^{2}}`;

  const station = (face: 'left' | 'right') => {
    const bc = face === 'left' ? problem.left : problem.right;
    const symbol = face === 'left' ? 'r_1' : domain.solid ? 'r_0' : 'r_2';
    const where = face === 'left' ? (domain.solid ? 'r = 0' : 'r = r_1') : domain.solid ? 'r = r_0' : 'r = r_2';
    if (domain.solid && face === 'left') {
      return `\\text{At } r = 0:\\quad C_1 = 0`;
    }
    if (bc.type === 'temperature') {
      const value = face === 'left' ? 'T_1' : 'T_2';
      return cylinder
        ? `\\text{At } ${where}:\\quad -\\dfrac{${E}}{4k} ${symbol}^{2} + C_1 \\ln ${symbol} + C_2 = ${value}`
        : `\\text{At } ${where}:\\quad -\\dfrac{${E}}{6k} ${symbol}^{2} + \\dfrac{C_1}{${symbol}} + C_2 = ${value}`;
    }
    const q = signedFlux(face, bc);
    if (bc.type === 'convection') {
      const h = face === 'left' ? 'h_1' : 'h_2';
      const fluid = face === 'left' ? 'T_{\\infty 1}-T' : 'T-T_{\\infty 2}';
      return `\\text{At } ${where}:\\quad -k\\dfrac{dT}{dr} = ${h}(${fluid})`;
    }
    return `\\text{At } ${where}:\\quad \\dot{q}_r = ${q || '0'}`;
  };

  const step4Math = [station('left'), station('right')];
  let step4Prose = domain.solid
    ? `A solid ${body} stays finite at the center, so the singular constant is zero: C₁ = 0. That is the symmetry condition dT/dr = 0 at r = 0. The outer boundary condition then fixes C₂.`
    : `Each surface condition is written with the integrals substituted in. The inner surface is r₁ and the outer surface is r₂.`;
  if (solution.status === 'unique' && solution.C1 !== null && solution.C2 !== null) {
    step4Math.push(`C_1 = ${formatKatex(solution.C1)}`, `C_2 = ${formatKatex(solution.C2)}`);
    step4Prose = `${step4Prose} The two equations fix both constants.`;
  } else if (solution.status === 'nonunique' && solution.C1 !== null) {
    step4Math.push(`C_1 = ${formatKatex(solution.C1)}`, 'C_2 \\text{ is arbitrary}');
    step4Prose = `${step4Prose} ${solution.message}`;
  } else if (solution.status === 'nosolution' || solution.status === 'invalid') {
    step4Prose = `${step4Prose} ${solution.message}`;
  }

  const step5Math: string[] = [second, fluxGeneral];
  let step5Prose = '';
  const book = textbookProfile(problem);
  if (book) step5Math.unshift(book);
  if (solution.status === 'unique' && solution.C1 !== null && solution.C2 !== null) {
    const numbers = radialNumeric(problem, solution.C1, solution.C2);
    step5Math.push(numbers.temperature, numbers.flux);
    step5Prose = `Symbolic result first, then the same profile with the radii and k = ${formatPlain(problem.k, 2)} W/m·°C filled in. r is in meters, T is in °C, and q̇_r is in W/m². Positive q̇_r points outward.`;
  } else if (solution.status === 'nonunique' && solution.C1 !== null) {
    const numbers = radialNumeric(problem, solution.C1, referenceC2);
    step5Math.push(`${numbers.temperature} \\quad\\text{with the chosen } C_2`, numbers.flux);
    step5Prose = 'The shape of T(r) is fixed. The plotted curve uses the reference temperature you set for C₂. The heat flux does not depend on that constant.';
  } else if (solution.status === 'nosolution') {
    step5Math.push('\\text{No steady } T(r) \\text{ and no steady } \\dot{q}_r(r).');
    step5Prose = solution.message;
  } else {
    step5Math.push('\\text{The constants are not available for these inputs.}');
    step5Prose = solution.message;
  }

  return {
    available: true,
    reason,
    variable: 'r',
    steps: [
      {
        id: 'ode',
        index: '1',
        title: 'Reduced governing equation',
        prose:
          problem.eGen === 0
            ? `Steady, one-dimensional, constant-k conduction in a ${body} with no generation. Angular and axial derivatives are gone, so only the radial operator remains.`
            : `Steady, one-dimensional, constant-k conduction in a ${body} with uniform generation. The generation term survives as ė_gen/k.`,
        math: [ode],
      },
      {
        id: 'first',
        index: '2',
        title: 'First integration',
        prose: cylinder
          ? 'Multiply through by r and integrate once. C₁ is that constant. In a solid cylinder it must vanish, otherwise q̇_r = −k C₁/r is infinite at the centerline.'
          : 'Multiply through by r² and integrate once. C₁ is that constant. In a solid sphere it must vanish, otherwise the temperature itself is infinite at the center.',
        math: [first],
      },
      {
        id: 'second',
        index: '3',
        title: 'Second integration',
        prose: cylinder
          ? 'Divide by r and integrate again. The logarithm is the hollow-cylinder term. C₂ shifts the whole temperature without changing the heat flux.'
          : 'Divide by r² and integrate again. The 1/r term is the hollow-sphere term. C₂ shifts the whole temperature without changing the heat flux.',
        math: [second],
      },
      {
        id: 'constants',
        index: '4',
        title: 'Apply the boundary conditions',
        prose: step4Prose,
        math: step4Math,
      },
      {
        id: 'result',
        index: '5',
        title: 'Temperature and heat flux',
        prose: step5Prose,
        math: step5Math,
      },
    ],
  };
}
