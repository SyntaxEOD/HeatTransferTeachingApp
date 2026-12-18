import type { FaceId, Problem } from '../types';
import { faceStation } from './faces';
import { formatKatex, formatPlain } from './format';
import { solve2D, type Solution2D } from './sov2d';
import { translate } from './translate';
import type { Derivation, DerivationStep } from './derive';

const E = '\\dot{e}_{\\text{gen}}';
const FACES: FaceId[] = ['left', 'right', 'bottom', 'top'];

function bcOf(problem: Problem, face: FaceId) {
  if (face === 'left') return problem.left;
  if (face === 'right') return problem.right;
  if (face === 'bottom') return problem.bottom ?? { type: 'insulated' as const };
  return problem.top ?? { type: 'insulated' as const };
}

function faceMath(problem: Problem): string[] {
  return FACES.flatMap((face) => {
    const translation = translate(face, bcOf(problem, face));
    return translation.finalTex.map((tex) => `\\text{${faceStation(face).replace(' = ', '=')}:}\\quad ${tex}`);
  });
}

export function buildDerivation2D(problem: Problem, solution: Solution2D, referenceC2: number): Derivation {
  const H = problem.H ?? 0;
  const steps: DerivationStep[] = [];

  const reduced =
    problem.eGen === 0
      ? '\\dfrac{\\partial^{2} T}{\\partial x^{2}} + \\dfrac{\\partial^{2} T}{\\partial y^{2}} = 0'
      : `\\dfrac{\\partial^{2} T}{\\partial x^{2}} + \\dfrac{\\partial^{2} T}{\\partial y^{2}} + \\dfrac{${E}}{k} = 0`;

  steps.push({
    id: 'equation',
    index: '1',
    title: 'Reduced governing equation',
    prose:
      problem.eGen === 0
        ? 'Steady, two-dimensional, constant-k conduction with no generation leaves Laplace’s equation on the rectangle. The z term and the storage term have already dropped. Temperature still depends on both x and y, so the equation is not an ordinary differential equation and cannot be integrated twice the way the 1-D wall is.'
        : 'Steady, two-dimensional, constant-k conduction with uniform generation leaves Poisson’s equation. Heat is free to move in x and in y. The generation term stays as ė_gen/k.',
    math: [reduced],
  });

  steps.push({
    id: 'bcs',
    index: '2',
    title: 'Boundary conditions in mathematical form',
    prose:
      'Each edge keeps the sign from Fourier’s law. On a low-coordinate edge, heat entering the plate is a positive axis flux. On a high-coordinate edge, heat entering the plate is a negative axis flux. These are the same four statements written on the boundary cards.',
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
          ? `Every edge prescribes a heat flux, or is insulated or a symmetry plane. A steady field can exist only when the heat entering the rectangle, plus generation, equals the heat leaving. ${solution.message}`
          : `Every edge prescribes a heat flux, or is insulated or a symmetry plane. The global balance closes, so a steady field exists. ${solution.message}`,
      math: balance
        ? [balance.tex + ' = 0', `\\text{residual} = ${formatKatex(balance.residual)}\\ \\text{W/m}`]
        : ['\\text{The flux balance could not be formed.}'],
    });
    if (solution.status === 'nonunique' && solution.field) {
      const sample = solution.field;
      steps.push({
        id: 'neumann',
        index: '4',
        title: 'Temperature and heat flux',
        prose:
          'With uniform flux on every edge, the steady field is a quadratic: the second derivatives are constant and their sum cancels generation. The plotted field uses the reference temperature at the origin. Any other constant is equally valid, and the heat flux does not depend on that constant.',
        math: [
          `T(x,y) = ${formatKatex(referenceC2)} + \\text{the quadratic fixed by the four fluxes}`,
          `T(L/2, H/2) = ${formatKatex(sample.T(problem.L / 2, H / 2))}\\ ^\\circ\\text{C}`,
          `\\dot{q}_x(L/2, H/2) = ${formatKatex(sample.qx(problem.L / 2, H / 2))}\\ \\text{W/m}^{2}`,
          `\\dot{q}_y(L/2, H/2) = ${formatKatex(sample.qy(problem.L / 2, H / 2))}\\ \\text{W/m}^{2}`,
        ],
      });
    }
    return {
      available: true,
      reason: solution.message,
      variable: 'x, y',
      steps,
    };
  }

  if (problem.eGen !== 0) {
    steps.push({
      id: 'particular',
      index: '3',
      title: 'Particular solution for generation',
      prose:
        `Uniform generation is removed with one particular solution, T_p(x) = −(ė_gen/(2k)) x². It satisfies d²T_p/dx² + ė_gen/k = 0 and does not depend on y. Write T = T_p + θ. Then θ satisfies Laplace’s equation, and the edge conditions on θ are the original conditions shifted by T_p. ${solution.changedBoundaries.join(' ')}`,
      math: [
        solution.particularTex ?? `T_p(x) = -\\dfrac{${E}}{2k} x^{2}`,
        '\\dfrac{\\partial^{2}\\theta}{\\partial x^{2}} + \\dfrac{\\partial^{2}\\theta}{\\partial y^{2}} = 0',
      ],
    });
  }

  const splitIndex = problem.eGen !== 0 ? '4' : '3';
  const subLines =
    solution.subproblems.length === 0
      ? ['\\theta(x,y) = 0']
      : solution.subproblems.map(
          (item, index) =>
            `\\theta_{${index + 1}}:\\ \\text{nonhomogeneous on } ${faceStation(item.face).replace(' = ', '=')}`,
        );

  steps.push({
    id: 'split',
    index: splitIndex,
    title: 'Superposition split',
    prose:
      `A combination of the five uniform boundary-condition types is separable once the problem is split. Each subproblem keeps one nonhomogeneous edge. The other three edges are replaced by the homogeneous form of their own condition: specified temperature becomes 0, a flux or insulation or symmetry condition becomes zero slope, and convection becomes convection to a fluid at 0 °C. The subproblem solutions are added. That split is what lets separation of variables apply even when several edges are nonhomogeneous. ${solution.subproblems.map((item) => `The ${item.face} subproblem uses the ${item.eigenvalueFamily}.`).join(' ')}`,
      math: ['\\theta = \\theta_1 + \\theta_2 + \\theta_3 + \\theta_4', ...subLines],
  });

  const first = solution.subproblems[0];
  const sepIndex = problem.eGen !== 0 ? '5' : '4';
  steps.push({
    id: 'separate',
    index: sepIndex,
    title: 'Separate one subproblem',
      prose: first
      ? `Take the subproblem whose nonhomogeneous edge is the ${first.face} edge. Assume a product θ = X(x) Y(y). Laplace’s equation separates into X''/X = −Y''/Y = −λ². The sign is chosen so the homogeneous direction oscillates and produces eigenvalues. The other direction is then a combination of sinh and cosh, or of a straight line when λ = 0. The eigenvalue family is the ${first.eigenvalueFamily}. The same construction is repeated for every other subproblem, with the oscillating direction turned so that it runs parallel to the nonhomogeneous edge.`
      : 'Every edge is already homogeneous after the generation shift, so θ is zero and the temperature is the particular solution alone.',
    math: first
      ? [
          '\\theta(x,y) = X(x)\\, Y(y)',
          '\\dfrac{X\'\'}{X} = -\\dfrac{Y\'\'}{Y} = -\\lambda^{2}',
          'X\'\' + \\lambda^{2} X = 0,\\quad \\quad Y\'\' - \\lambda^{2} Y = 0',
        ]
      : ['\\theta(x,y) = 0'],
  });

  const coeffIndex = problem.eGen !== 0 ? '6' : '5';
  steps.push({
    id: 'fourier',
    index: coeffIndex,
    title: 'Fourier coefficients',
    prose:
      'The eigenfunctions of the homogeneous pair are orthogonal on that edge. The coefficient of each mode is the integral of the nonhomogeneous datum times the eigenfunction, divided by the integral of the eigenfunction squared. When generation has made a temperature or a fluid temperature vary along y = 0 or y = H, that integral uses the shifted function, not a single number. The series drawn here keeps ' +
      `${solution.nTerms} nonzero modes on each subproblem.`,
    math: [
      'c_n = \\dfrac{1}{N_n}\\int f(s)\\, X_n(s)\\, ds,\\quad \\quad N_n = \\int X_n^{2}\\, ds',
      `n = 1,\\ldots,${solution.nTerms}`,
    ],
  });

  const resultIndex = problem.eGen !== 0 ? '7' : '6';
  const resultMath: string[] = [];
  let resultProse = '';
  if (solution.status === 'unique' && solution.field) {
    const field = solution.field;
    const cx = problem.L / 2;
    const cy = H / 2;
    resultMath.push(
      problem.eGen === 0
        ? 'T(x,y) = \\sum_m \\theta_m(x,y)'
        : `T(x,y) = -\\dfrac{${E}}{2k} x^{2} + \\sum_m \\theta_m(x,y)`,
      `T\\!\\left(${formatKatex(cx)}, ${formatKatex(cy)}\\right) = ${formatKatex(field.T(cx, cy))}\\ ^\\circ\\text{C}`,
      `\\dot{q}_x = -k\\dfrac{\\partial T}{\\partial x},\\quad \\quad \\dot{q}_y = -k\\dfrac{\\partial T}{\\partial y}`,
      `\\dot{q}_x\\!\\left(${formatKatex(cx)}, ${formatKatex(cy)}\\right) = ${formatKatex(field.qx(cx, cy))}\\ \\text{W/m}^{2}`,
      `\\dot{q}_y\\!\\left(${formatKatex(cx)}, ${formatKatex(cy)}\\right) = ${formatKatex(field.qy(cx, cy))}\\ \\text{W/m}^{2}`,
    );
    resultProse = `The symbolic sum comes first. The numbers are the same series with L = ${formatPlain(problem.L, 3)} m, H = ${formatPlain(H, 3)} m, and k = ${formatPlain(problem.k, 2)} W/m·°C, evaluated at the center of the plate. Positive q̇_x points in +x and positive q̇_y points in +y. The heat rate through an edge, per unit depth, is the integral of that flux along the edge.`;
  } else {
    resultMath.push('\\text{No steady } T(x,y).');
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
    checkMath.push(solution.balance.tex, `\\text{inset residual} = ${formatKatex(solution.balance.residual)}\\ \\text{W/m}`);
  }
  checkMath.push(
    '\\text{If the top and bottom edges are insulated, } T \\text{ does not depend on } y \\text{ and the field matches the 1-D wall.}',
  );

  const cornerProse =
    solution.cornerNotes.length > 0
      ? solution.cornerNotes.join(' ')
      : 'No pair of adjacent edges imposes two different specified temperatures.';

  steps.push({
    id: 'checks',
    index: checkIndex,
    title: 'Checks',
    prose:
      solution.cornerNotes.length > 0
        ? `Three checks close the solution. The energy balance is evaluated on a contour just inside the edges, because a truncated series cannot represent the singular corner flux. ${cornerProse} Insulating the edges that the 1-D wall does not have recovers the 1-D profile.`
        : `The energy balance is evaluated on a contour just inside the edges. ${cornerProse} If the top and bottom edges are insulated, the field has to collapse to the 1-D wall with the same left and right conditions.`,
    math: checkMath,
  });

  return {
    available: solution.status !== 'invalid',
    reason: solution.message,
    variable: 'x, y',
    steps: solution.status === 'invalid' ? [] : steps,
  };
}

/** Used by the KaTeX audit so every 2-D expression is rendered once. */
export function derivation2DForAudit(problem: Problem): Derivation {
  return buildDerivation2D(problem, solve2D(problem, 8), 40);
}
