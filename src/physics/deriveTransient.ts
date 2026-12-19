import type { Assumptions, BoundaryCondition, Problem } from '../types';
import { differentialTerms } from './equation';
import { formatKatex, formatPlain } from './format';
import { solveTransient, type TransientInput, type TransientSolution } from './transient';
import { coefficientFor, rootsFor } from './transientMath';
import type { Derivation, DerivationStep, StruckTerm } from './derive';

function struckEquation(assumptions: Assumptions): StruckTerm[] {
  return differentialTerms(assumptions).map((term) => ({
    tex: term.tex,
    joiner: term.joiner,
    dropped: term.dropped,
  }));
}

function conditionLine(where: string, bc: BoundaryCondition, axis: string): string {
  if (bc.type === 'temperature') return `\\text{At } ${where}:\\quad T = ${formatKatex(bc.T)}\\,^{\\circ}\\mathrm{C}`;
  if (bc.type === 'insulated' || bc.type === 'symmetry') {
    return `\\text{At } ${where}:\\quad \\dfrac{\\partial T}{\\partial ${axis}} = 0`;
  }
  if (bc.type === 'flux') {
    const into = bc.direction === 'into';
    return `\\text{At } ${where}:\\quad \\dot{q} = ${into ? '' : '-'}${formatKatex(bc.q)}\\ \\mathrm{W/m^{2}}\\ \\text{into the solid}`;
  }
  return `\\text{At } ${where}:\\quad -k\\dfrac{\\partial T}{\\partial n} = ${formatKatex(bc.h)}\\,(T - ${formatKatex(bc.Tinf)})`;
}

function variableOf(assumptions: Assumptions): Derivation['variable'] {
  if (assumptions.coordinate === 'cartesian') {
    if (assumptions.dimension === '3D') return 'x, y, z, t';
    if (assumptions.dimension === '2D') return 'x, y, t';
    return 'x, t';
  }
  if (assumptions.dimension === '1D') return 'r, t';
  if (assumptions.coordinate === 'spherical') return assumptions.dimension === '3D' ? 'r, θ, φ, t' : 'r, θ, t';
  return assumptions.dimension === '3D' ? 'r, φ, z, t' : 'r, z, t';
}

export function buildTransientDerivation(
  assumptions: Assumptions,
  problem: Problem,
  input: TransientInput,
): Derivation {
  const solution = solveTransient(problem, assumptions, input);
  const steps: DerivationStep[] = [];
  const alpha = solution.alpha;

  steps.push({
    id: 'equation',
    index: '1',
    title: 'Heat equation with the dropped terms struck',
    prose:
      'Start from the full heat equation. The storage term stays, because the temperature still depends on time, so α remains in the equation. Directions the setup does not keep are struck. Generation is struck when it is off. The surviving equation is the transient equation for this body.',
    struck: struckEquation(assumptions),
    math: [
      assumptions.coordinate === 'cartesian'
        ? '\\dfrac{\\partial T}{\\partial t} = \\alpha \\nabla^{2} T'
        : '\\dfrac{\\partial T}{\\partial t} = \\alpha \\left(\\text{the conduction terms that remain}\\right)',
    ],
  });

  const bcMath = [
    `T = T_i = ${formatKatex(input.Ti)}\\,^{\\circ}\\mathrm{C} \\quad \\text{at } t = 0`,
    conditionLine(assumptions.coordinate === 'cartesian' ? 'x = 0' : 'r = r_1', problem.left, assumptions.coordinate === 'cartesian' ? 'x' : 'r'),
    input.semiInfinite
      ? 'T \\to T_i \\quad \\text{as } x \\to \\infty'
      : conditionLine(assumptions.coordinate === 'cartesian' ? 'x = L' : 'r = r_o', problem.right, assumptions.coordinate === 'cartesian' ? 'x' : 'r'),
  ];
  steps.push({
    id: 'conditions',
    index: '2',
    title: 'Initial condition and boundary conditions',
    prose:
      'The body starts at a uniform temperature T_i. Each surface condition is then written in the form the solution uses. Fourier’s law keeps its minus sign: the conduction flux is proportional to −∂T/∂n. A specified surface temperature is the limit of convection as h → ∞, which is the limit Çengel uses for the charts and the series.',
    math: bcMath,
  });

  if (solution.status !== 'unique') {
    steps.push({
      id: 'gap',
      index: '3',
      title: 'No Çengel closed form or series for this setup',
      prose: solution.message,
      math: ['\\text{No temperature field is returned for this case.}'],
    });
    return { available: true, reason: solution.message, variable: variableOf(assumptions), steps };
  }

  steps.push({
    id: 'biot',
    index: '3',
    title: 'Biot number and the choice of method',
    prose: biotProse(solution),
    math: biotMath(solution, problem, input),
  });

  if (solution.method === 'lumped') {
    steps.push(...lumpedSteps(solution, problem, input));
  } else if (solution.method === 'semi-infinite') {
    steps.push(...semiInfiniteSteps(solution, problem, input, alpha));
  } else {
    steps.push(...seriesSteps(solution, problem, input, assumptions));
  }

  steps.push({
    id: 'checks',
    index: '7',
    title: 'Checks',
    prose: solution.checks.join(' '),
    math: ['\\text{The numerical checks are stated above.}'],
  });

  return { available: true, reason: solution.message, variable: variableOf(assumptions), steps };
}

function biotProse(solution: TransientSolution): string {
  if (solution.method === 'semi-infinite') {
    return 'A semi-infinite solid has no thickness that can be used as L_c. The lumped criterion does not apply. The temperature near the surface is set by the surface condition and by how far heat has diffused, which is measured by √(αt).';
  }
  if (solution.biotLumped === null) {
    return 'The Biot number for lumped analysis uses L_c = V/A_s. That number is not available for the surface conditions now set, so the distributed solution is used when Çengel gives one.';
  }
  return solution.lumpedJustified
    ? 'The first step is the Biot number with L_c = V/A_s. Bi is below 0.1, so Çengel’s criterion says the temperature inside the body stays nearly uniform and lumped analysis is justified. The series Biot number, when a series is also available, uses the half-thickness or the outer radius instead of V/A_s.'
    : 'The first step is the Biot number with L_c = V/A_s. Bi is not below 0.1, so the temperature varies appreciably inside the body and lumped analysis is not justified. The series uses a Biot number based on the half-thickness of a plane wall, or on the outer radius of a cylinder or sphere.';
}

function biotMath(solution: TransientSolution, _problem: Problem, input: TransientInput): string[] {
  const lines = [
    `\\alpha = \\dfrac{k}{\\rho c_p} = ${formatKatex(solution.alpha)}\\ \\mathrm{m^{2}/s}`,
    `T_i = ${formatKatex(input.Ti)}\\,^{\\circ}\\mathrm{C},\\quad t = ${formatKatex(input.time)}\\ \\mathrm{s}`,
  ];
  if (solution.biotLumped !== null) {
    lines.push(`\\mathrm{Bi} = \\dfrac{h L_c}{k} = ${formatKatex(solution.biotLumped)},\\quad L_c = \\dfrac{V}{A_s}`);
    lines.push(solution.lumpedJustified ? '\\mathrm{Bi} < 0.1' : '\\mathrm{Bi} \\ge 0.1');
  }
  if (solution.biotSeries !== null && Number.isFinite(solution.biotSeries)) {
    lines.push(`\\mathrm{Bi}_{\\text{series}} = ${formatKatex(solution.biotSeries)}`);
  } else if (solution.biotSeries !== null) {
    lines.push('\\mathrm{Bi}_{\\text{series}} \\to \\infty \\quad \\text{(specified surface temperature)}');
  }
  if (solution.fourier !== null) lines.push(`\\mathrm{Fo} = \\dfrac{\\alpha t}{L_c^{2}} = ${formatKatex(solution.fourier)}`);
  return lines;
}

function lumpedSteps(solution: TransientSolution, _problem: Problem, input: TransientInput): DerivationStep[] {
  const T = solution.profile[0]?.T ?? input.Ti;
  return [
    {
      id: 'balance',
      index: '4',
      title: 'Energy balance on the lumped body',
      prose:
        'If the temperature is uniform, the energy of the body changes only because of convection at the surface. In a time dt the heat entering the body equals the increase in internal energy. There is no generation in this balance.',
      math: [
        'h A_s \\left(T_{\\infty} - T\\right) dt = \\rho V c_p\\, dT',
        '\\dfrac{d\\left(T - T_{\\infty}\\right)}{T - T_{\\infty}} = -\\dfrac{h A_s}{\\rho V c_p}\\, dt',
      ],
    },
    {
      id: 'integrate',
      index: '5',
      title: 'Integration from the initial temperature',
      prose:
        'Integrate from t = 0, where T = T_i, to time t. The exponent is the dimensionless group h A_s t / (ρ V c_p). The temperature approaches T∞ exponentially.',
      math: [
        '\\dfrac{T(t) - T_{\\infty}}{T_i - T_{\\infty}} = \\exp\\left(-\\dfrac{h A_s}{\\rho V c_p} t\\right)',
        `T(${formatPlain(input.time, 1)}\\ \\mathrm{s}) = ${formatKatex(T)}\\,^{\\circ}\\mathrm{C}`,
      ],
    },
    {
      id: 'heat',
      index: '6',
      title: 'Heat transfer during the process',
      prose:
        'The heat transfer between the body and the fluid is the change in the energy of the body. The maximum heat transfer is the change that would occur if the body reached T∞.',
      math: [
        'Q = \\rho V c_p \\left[T(t) - T_i\\right]',
        'Q_{\\max} = \\rho V c_p \\left(T_{\\infty} - T_i\\right)',
      ],
    },
  ];
}

function semiInfiniteSteps(solution: TransientSolution, problem: Problem, input: TransientInput, alpha: number): DerivationStep[] {
  const surface = problem.left;
  const formula =
    surface.type === 'temperature'
      ? '\\dfrac{T(x,t) - T_i}{T_s - T_i} = \\mathrm{erfc}\\left(\\dfrac{x}{2\\sqrt{\\alpha t}}\\right)'
      : surface.type === 'flux'
        ? 'T(x,t) - T_i = \\dfrac{\\dot{q}_s}{k}\\left[\\dfrac{2\\sqrt{\\alpha t}}{\\sqrt{\\pi}}\\exp\\left(-\\dfrac{x^{2}}{4\\alpha t}\\right) - x\\,\\mathrm{erfc}\\left(\\dfrac{x}{2\\sqrt{\\alpha t}}\\right)\\right]'
        : '\\dfrac{T(x,t) - T_i}{T_{\\infty} - T_i} = \\mathrm{erfc}\\left(\\dfrac{x}{2\\sqrt{\\alpha t}}\\right) - \\exp\\left(\\dfrac{h x}{k} + \\dfrac{h^{2}\\alpha t}{k^{2}}\\right)\\mathrm{erfc}\\left(\\dfrac{x}{2\\sqrt{\\alpha t}} + \\dfrac{h\\sqrt{\\alpha t}}{k}\\right)';
  const surfaceT = solution.profile[0]?.T ?? input.Ti;
  return [
    {
      id: 'similarity',
      index: '4',
      title: 'Similarity variable',
      prose:
        'The solid extends to infinity, so separation of variables does not close the problem. Çengel combines x and t into the similarity variable η = x / (2√(αt)). The heat equation becomes an ordinary differential equation in η. The far field stays at T_i, and the surface carries the imposed condition.',
      math: [
        '\\eta = \\dfrac{x}{2\\sqrt{\\alpha t}}',
        '\\dfrac{d^{2}T}{d\\eta^{2}} + 2\\eta\\dfrac{dT}{d\\eta} = 0',
        'T \\to T_i \\quad \\text{as } \\eta \\to \\infty',
      ],
    },
    {
      id: 'erfc',
      index: '5',
      title: 'Complementary error function',
      prose:
        'The solution of that ordinary equation is written with the complementary error function. The three surface conditions Çengel gives — specified temperature, specified heat flux, and convection — each have their own form. The specified surface temperature is also the convection solution in the limit h → ∞.',
      math: [
        '\\mathrm{erfc}(\\eta) = 1 - \\mathrm{erf}(\\eta) = \\dfrac{2}{\\sqrt{\\pi}}\\int_{\\eta}^{\\infty} e^{-u^{2}}\\, du',
        formula,
      ],
    },
    {
      id: 'numeric',
      index: '6',
      title: 'Temperature at the chosen time',
      prose: `At t = ${formatPlain(input.time, 1)} s the surface temperature is ${formatPlain(surfaceT, 2)} °C. Far from the surface the temperature is still T_i = ${formatPlain(input.Ti, 1)} °C. α = ${formatPlain(alpha, 6)} m²/s.`,
      math: [
        `T(0, t) = ${formatKatex(surfaceT)}\\,^{\\circ}\\mathrm{C}`,
        surface.type === 'temperature'
          ? `\\dot{q}_s(t) = \\dfrac{k(T_s - T_i)}{\\sqrt{\\pi \\alpha t}}`
          : '\\text{The interior profile is the curve on the plot.}',
      ],
    },
  ];
}

function seriesSteps(
  solution: TransientSolution,
  _problem: Problem,
  input: TransientInput,
  _assumptions: Assumptions,
): DerivationStep[] {
  const oneTerm = solution.method === 'one-term';
  const product = solution.method === 'product';
  const bi = solution.biotSeries ?? 1;
  const geometry = solution.geometryLabel.includes('sphere')
    ? 'sphere'
    : solution.geometryLabel.includes('long cylinder') || (solution.geometryLabel.includes('cylinder') && !product)
      ? 'cylinder'
      : 'wall';
  const lambda = rootsFor(geometry === 'sphere' ? 'sphere' : geometry === 'cylinder' ? 'cylinder' : 'wall', bi, 1)[0];
  const A1 = coefficientFor(geometry === 'sphere' ? 'sphere' : geometry === 'cylinder' ? 'cylinder' : 'wall', lambda);
  const eigenvalue =
    geometry === 'cylinder'
      ? '\\dfrac{\\lambda_n J_1(\\lambda_n)}{J_0(\\lambda_n)} = \\mathrm{Bi}'
      : geometry === 'sphere'
        ? '1 - \\lambda_n \\cot \\lambda_n = \\mathrm{Bi}'
        : '\\lambda_n \\tan \\lambda_n = \\mathrm{Bi}';
  const series =
    geometry === 'cylinder'
      ? '\\theta = \\sum_{n=1}^{\\infty} A_n \\exp(-\\lambda_n^{2}\\,\\mathrm{Fo})\\, J_0(\\lambda_n r/r_o)'
      : geometry === 'sphere'
        ? '\\theta = \\sum_{n=1}^{\\infty} A_n \\exp(-\\lambda_n^{2}\\,\\mathrm{Fo})\\, \\dfrac{\\sin(\\lambda_n r/r_o)}{\\lambda_n r/r_o}'
        : '\\theta = \\sum_{n=1}^{\\infty} A_n \\exp(-\\lambda_n^{2}\\,\\mathrm{Fo})\\, \\cos(\\lambda_n x/L)';
  const oneTermEq =
    geometry === 'cylinder'
      ? '\\theta \\approx A_1 \\exp(-\\lambda_1^{2}\\,\\mathrm{Fo})\\, J_0(\\lambda_1 r/r_o)'
      : geometry === 'sphere'
        ? '\\theta \\approx A_1 \\exp(-\\lambda_1^{2}\\,\\mathrm{Fo})\\, \\dfrac{\\sin(\\lambda_1 r/r_o)}{\\lambda_1 r/r_o}'
        : '\\theta \\approx A_1 \\exp(-\\lambda_1^{2}\\,\\mathrm{Fo})\\, \\cos(\\lambda_1 x/L)';

  const steps: DerivationStep[] = [
    {
      id: 'dimensionless',
      index: '4',
      title: 'Dimensionless temperature, Biot number, and Fourier number',
      prose:
        'Subtract the fluid temperature, or the specified surface temperature, and divide by the initial difference. Distance is divided by the half-thickness L of a plane wall, or by the outer radius. Time becomes the Fourier number. The series Biot number uses that same length. For a plane wall of thickness 2L, L is the half-thickness. A wall of thickness L with one face adiabatic is the same mathematical problem.',
      math: [
        '\\theta = \\dfrac{T - T_{\\infty}}{T_i - T_{\\infty}}',
        geometry === 'wall' ? '\\mathrm{Bi} = \\dfrac{h L}{k},\\quad \\mathrm{Fo} = \\dfrac{\\alpha t}{L^{2}}' : '\\mathrm{Bi} = \\dfrac{h r_o}{k},\\quad \\mathrm{Fo} = \\dfrac{\\alpha t}{r_o^{2}}',
      ],
    },
    {
      id: 'separation',
      index: '5',
      title: 'Separation of variables and the eigenvalues',
      prose:
        'Assume a product of a space function and a time function. The space problem is a Sturm–Liouville problem. Symmetry at the midplane, or at the center, removes the odd or singular term. The surface convection condition produces a transcendental equation for the eigenvalues. Those roots are found numerically. The coefficients A_n come from expanding the uniform initial condition, θ = 1, in the eigenfunctions.',
      math: [
        product && solution.geometryLabel.includes('cylinder')
          ? '\\dfrac{\\lambda_n J_1(\\lambda_n)}{J_0(\\lambda_n)} = \\mathrm{Bi}_{\\text{cyl}},\\qquad \\lambda_m \\tan\\lambda_m = \\mathrm{Bi}_{\\text{wall}}'
          : eigenvalue,
        geometry === 'wall'
          ? 'A_n = \\dfrac{4\\sin\\lambda_n}{2\\lambda_n + \\sin(2\\lambda_n)}'
          : geometry === 'cylinder'
            ? 'A_n = \\dfrac{2}{\\lambda_n}\\dfrac{J_1(\\lambda_n)}{J_0^{2}(\\lambda_n) + J_1^{2}(\\lambda_n)}'
            : 'A_n = \\dfrac{4(\\sin\\lambda_n - \\lambda_n\\cos\\lambda_n)}{2\\lambda_n - \\sin(2\\lambda_n)}',
        `\\lambda_1 = ${formatKatex(lambda)},\\quad A_1 = ${formatKatex(A1)}`,
      ],
    },
    {
      id: 'series',
      index: '6',
      title: oneTerm ? 'One-term approximation' : product ? 'Series factors and the product solution' : 'Series solution',
      prose: product
        ? 'Each one-dimensional factor is the plane-wall, cylinder, or sphere solution. Çengel’s product solution multiplies those dimensionless temperatures. The product is valid when the body is the intersection of those one-dimensional bodies, the initial temperature is uniform, there is no generation, and every exposed surface has the same convection condition. A direction with both faces adiabatic contributes a factor of 1.'
        : oneTerm
          ? 'For Fo > 0.2 the terms after the first are negligible, and Çengel keeps only the first term. The center temperature uses cos(0) = 1, J_0(0) = 1, and sin(u)/u → 1.'
          : 'The temperature is the infinite series. Higher eigenvalues decay faster, so after a short time the first few terms carry the solution. The one-term approximation is the first term alone.',
      math: [
        oneTerm ? oneTermEq : series,
        product ? '\\theta_{\\text{body}} = \\theta_1\\,\\theta_2\\,\\theta_3' : `\\theta_0 = A_1 \\exp(-\\lambda_1^{2}\\,\\mathrm{Fo})\\quad\\text{(one-term center)}`,
        `T_{\\text{center}} = ${formatKatex(solution.seriesCenter ?? input.Ti)}\\,^{\\circ}\\mathrm{C}`,
        `T_{\\text{center, one-term}} = ${formatKatex(solution.oneTermCenter ?? input.Ti)}\\,^{\\circ}\\mathrm{C}`,
      ],
    },
  ];
  return steps;
}
