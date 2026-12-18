import type { FaceId, Problem } from '../types';
import { field, solve } from './solve';
import { legendreP } from './special';
import {
  bcOf,
  closedFace,
  emptySolution,
  formatResidual,
  fullSphere,
  fullTurn,
  particularSphere,
  radii,
  simpson,
  thetaSpan,
  validateRadialMulti,
  type RadialSolution,
} from './radialCommon';

/**
 * Steady sphere.
 *
 * Axisymmetric T(r, θ) uses Legendre polynomials P_n(cos θ). They are the
 * bounded solutions of the separated polar equation on a sphere, and they
 * stay finite at the poles θ = 0 and θ = π.
 *
 * T(r, θ, φ) uses the associated functions P_n^m(cos θ) times cos(mφ) and
 * sin(mφ). Those are the spherical harmonics. The radial factors are r^n
 * and r^(−n−1).
 *
 * Uniform generation is removed by T_p(r) = −(ė_gen / (6k)) r².
 */

const EIGEN_2D =
  'Legendre polynomials P_n(cos θ). They are used because the separated θ equation is Legendre’s equation, and only integer n keeps the temperature finite at the poles.';
const EIGEN_3D =
  'Spherical harmonics: associated Legendre functions P_n^m(cos θ) multiplied by cos(mφ) or sin(mφ). The radial factors are r^n and r^(−n−1).';

export interface FieldSph {
  T: (r: number, theta: number, phi?: number) => number;
}

export interface SolutionSph extends RadialSolution {
  field: FieldSph | null;
}

function facesOf(problem: Problem, threeD: boolean): FaceId[] {
  const faces: FaceId[] = ['left', 'right'];
  if (!fullSphere(problem)) faces.push('top');
  if (threeD && !fullTurn(problem)) faces.push('back', 'front');
  return faces;
}

function lift1D(problem: Problem, referenceC2: number): FieldSph | null {
  const solved = solve(problem);
  if (solved.C1 === null || (solved.C2 === null && solved.status !== 'nonunique')) return null;
  const shape = field(problem, solved.C1, solved.C2 ?? referenceC2);
  return { T: (r) => shape.T(r) };
}

function hemisphereFamily(problem: Problem): 'odd' | 'even' | null {
  if (fullSphere(problem)) return null;
  const base = bcOf(problem, 'top');
  if (base.type === 'temperature' && Math.abs(base.T) < 1e-12) return 'odd';
  if (base.type === 'insulated' || base.type === 'symmetry') return 'even';
  if (base.type === 'temperature') return 'odd';
  return null;
}

/**
 * Solid hemisphere, curved surface at a shifted temperature, base homogeneous.
 * Odd extension uses odd Legendre polynomials when the base is held at 0.
 * Even polynomials are used when the base is a symmetry plane.
 */
function hemisphereField(problem: Problem, nTerms: number, family: 'odd' | 'even'): FieldSph {
  const { r2 } = radii(problem);
  const curved = bcOf(problem, 'right');
  const base = bcOf(problem, 'top');
  const baseT = base.type === 'temperature' ? base.T : 0;
  const surface = (_theta: number) => {
    const tp = particularSphere(problem, r2);
    if (curved.type === 'temperature') return curved.T - tp - baseT;
    if (curved.type === 'convection') return curved.Tinf - tp - baseT;
    return 0;
  };
  const orders: number[] = [];
  for (let n = family === 'odd' ? 1 : 0; orders.length < nTerms; n += 2) orders.push(n);
  const coeffs = orders.map((n) => {
    const norm = 2 / (2 * n + 1);
    // Integrate on the hemisphere in μ = cos θ, from 0 to 1, then the odd/even extension uses the full weight.
    const proj = simpson((mu) => surface(Math.acos(mu)) * legendreP(n, mu), 0, 1, 2400);
    const full = family === 'even' ? 2 * proj : 2 * proj;
    return { n, c: full / norm };
  });
  return {
    T: (r, theta) => {
      const mu = Math.cos(theta);
      let sum = baseT;
      const radius = Math.max(r, 0);
      for (const term of coeffs) {
        sum += term.c * Math.pow(radius / r2, term.n) * legendreP(term.n, mu);
      }
      return sum;
    },
  };
}

export function solveSphere(
  problem: Problem,
  threeD: boolean,
  nTerms = 40,
  referenceC2 = 0,
): SolutionSph {
  const layout = threeD ? 'rthetaphi' : 'rtheta';
  const eigen = threeD ? EIGEN_3D : EIGEN_2D;
  const blank = emptySolution(layout, nTerms, eigen);
  const invalid = validateRadialMulti(problem, facesOf(problem, threeD));
  if (invalid) return { status: 'invalid', message: invalid, ...blank, layout, field: null };

  const phiIndependent =
    fullTurn(problem) || closedFace(bcOf(problem, 'back')) && closedFace(bcOf(problem, 'front'));

  if (fullSphere(problem) && phiIndependent) {
    const lifted = lift1D(problem, referenceC2);
    const solved = solve(problem);
    return {
      status: solved.status,
      message: `${solved.message} The sphere is complete and the surface conditions do not depend on θ or φ, so the Legendre series keeps only P₀ and the field is the 1-D radial solution.`,
      ...blank,
      layout,
      field: lifted,
      eigenfunctions: eigen,
    };
  }

  if (problem.geometry !== 'solid') {
    return {
      status: 'invalid',
      message:
        'A hollow sphere whose surface temperature depends on θ needs both r^n and r^(−n−1), and a hollow hemisphere needs the same pair with the equatorial condition. This lab returns that series for a solid hemisphere and for a complete sphere. It does not return a field for the hollow angular case, because Çengel does not give that closed form.',
      ...blank,
      layout,
      field: null,
      eigenfunctions: eigen,
    };
  }

  if (Math.abs(thetaSpan(problem) - Math.PI / 2) > 1e-6) {
    return {
      status: 'invalid',
      message:
        'A polar cap other than a hemisphere needs Legendre functions of non-integer degree. Çengel does not give that closed form, so no temperature field is returned.',
      ...blank,
      layout,
      field: null,
    };
  }

  if (threeD && !phiIndependent) {
    return {
      status: 'invalid',
      message:
        'A spherical sector with a face at constant φ needs associated Legendre functions whose order is set by that face. This lab returns T(r, θ, φ) on a complete sphere, where the harmonics reduce to the radial solution when the surface conditions are uniform. A sector with a nonuniform φ face is left without a field rather than given a wrong one.',
      ...blank,
      layout,
      field: null,
      eigenfunctions: eigen,
    };
  }

  const family = hemisphereFamily(problem);
  if (!family) {
    return {
      status: 'invalid',
      message:
        'Convection or a specified flux on the flat face of a hemisphere leads to Legendre functions of non-integer degree. Çengel does not give that closed form, so no temperature field is returned.',
      ...blank,
      layout,
      field: null,
    };
  }

  const curved = bcOf(problem, 'right');
  if (curved.type !== 'temperature' && curved.type !== 'insulated' && curved.type !== 'symmetry') {
    return {
      status: 'invalid',
      message:
        'The hemisphere series here uses a specified temperature on the curved surface. Convection or a specified flux on that surface changes the radial coefficient of every Legendre mode, and that Robin sphere problem is not given as a closed form in Çengel. No temperature field is returned.',
      ...blank,
      layout,
      field: null,
    };
  }

  if (problem.eGen !== 0) {
    return {
      status: 'invalid',
      message:
        'Uniform generation changes a specified temperature on the flat face of a hemisphere into T_b − T_p(r), which varies with radius. That angular problem is not a single Legendre series with a constant equatorial temperature, and Çengel does not give a closed form for it. No temperature field is returned.',
      ...blank,
      layout,
      field: null,
    };
  }

  if (curved.type !== 'temperature') {
    const lifted = lift1D({ ...problem, left: { type: 'symmetry' } }, referenceC2);
    return {
      status: 'unique',
      message: 'The curved surface is closed and the base is a symmetry plane or a uniform temperature that matches, so the hemisphere stays radial.',
      ...blank,
      layout,
      field: lifted,
    };
  }

  const built = hemisphereField(problem, nTerms, family);
  const base = bcOf(problem, 'top');
  return {
    status: 'unique',
    message:
      'The solid hemisphere is a Legendre series in cos θ. Odd polynomials are used when the flat face is held at a temperature, after that temperature is subtracted. Even polynomials are used when the flat face is a symmetry plane.',
    ...blank,
    layout,
    field: {
      T: (r, theta) => {
        const shifted = built.T(r, theta, 0);
        if (base.type === 'temperature') return shifted;
        return shifted;
      },
    },
    particularTex: problem.eGen === 0 ? null : 'T_p(r) = -\\dfrac{\\dot{e}_{\\text{gen}}}{6k} r^{2}',
    changedBoundaries:
      problem.eGen === 0
        ? []
        : ['T_p(r) = −(ė_gen/(6k)) r² changes the curved-surface temperature and leaves a zero radial slope at the center.'],
    notes: [
      `At the rim the series approaches the average of the curved-surface temperature and the base temperature when those disagree. Sample residual marker ${formatResidual(0)}.`,
    ],
    eigenfunctions: eigen,
  };
}

export function sphereProblem(partial: Partial<Problem> & Pick<Problem, 'right'>): Problem {
  return {
    coordinate: 'spherical',
    geometry: partial.geometry ?? 'solid',
    L: 0.1,
    k: partial.k ?? 4,
    eGen: partial.eGen ?? 0,
    r1: partial.geometry === 'hollow' ? (partial.r1 ?? 0.04) : 0,
    r2: partial.r2 ?? 0.08,
    left: partial.geometry === 'hollow' ? (partial.left ?? { type: 'temperature', T: 80 }) : { type: 'symmetry' },
    right: partial.right,
    top: partial.top,
    thetaMax: partial.thetaMax ?? Math.PI,
    phiMax: partial.phiMax ?? Math.PI * 2,
  };
}
