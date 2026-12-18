import type { FaceId, Problem } from '../types';
import { field, solve } from './solve';
import { assocLegendre, legendreP } from './special';
import {
  bcOf,
  closedFace,
  emptySolution,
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
 * Axisymmetric T(r, θ) uses Legendre polynomials P_n(cos θ).
 * T(r, θ, φ) uses associated Legendre functions and cos(mφ), sin(mφ).
 * Radial factors are r^n and, on a hollow sphere, r^(−n−1).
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

function angularDrive(problem: Problem): boolean {
  return Math.abs(problem.polarAmp ?? 0) > 1e-12 || Math.abs(problem.azimuthAmp ?? 0) > 1e-12;
}

export function outerSphereTemperature(problem: Problem, theta: number, phi: number): number | null {
  if (problem.right.type !== 'temperature') return null;
  return (
    problem.right.T +
    (problem.polarAmp ?? 0) * Math.cos(theta) +
    (problem.azimuthAmp ?? 0) * Math.sin(theta) * Math.cos(phi)
  );
}

function changedSphere(problem: Problem): string[] {
  if (problem.eGen === 0) return [];
  const { r1, r2, solid } = radii(problem);
  const shift = (problem.eGen / (6 * problem.k)) * r2 * r2;
  const lines = [
    'T_p(r) = −(ė_gen/(6k)) r² changes a specified temperature on each spherical surface, because T_p is not zero there.',
    `On the outer surface the remaining temperature is the assigned surface temperature plus ${shift.toPrecision(4)} °C, since T_p(r₂) = −${shift.toPrecision(4)} °C.`,
    'It also changes a specified radial flux, because ∂T_p/∂r is not zero. The center keeps a zero radial slope.',
  ];
  if (!solid) {
    const inner = (problem.eGen / (6 * problem.k)) * r1 * r1;
    lines.push(`On the inner surface the same shift is ${inner.toPrecision(4)} °C.`);
  }
  return lines;
}

function harmonic(n: number, m: number, theta: number, phi: number): number {
  const absM = Math.abs(m);
  const value = assocLegendre(n, absM, Math.cos(theta));
  if (m > 0) return value * Math.cos(m * phi);
  if (m < 0) return value * Math.sin(absM * phi);
  return value;
}

function projectSurface(problem: Problem, n: number, m: number, radius: number, inner: boolean): number {
  const tp = particularSphere(problem, radius);
  const thetaIntervals = 64;
  const phiCount = 48;
  let sum = 0;
  let weight = 0;
  for (let i = 0; i <= thetaIntervals; i++) {
    const theta = (Math.PI * i) / thetaIntervals;
    const muWeight = Math.sin(theta) * (i === 0 || i === thetaIntervals ? 0.5 : 1);
    for (let j = 0; j < phiCount; j++) {
      const phi = (2 * Math.PI * j) / phiCount;
      const assigned = inner
        ? problem.left.type === 'temperature'
          ? problem.left.T
          : 0
        : (outerSphereTemperature(problem, theta, phi) ?? 0);
      const y = harmonic(n, m, theta, phi);
      sum += (assigned - tp) * y * muWeight;
      weight += y * y * muWeight;
    }
  }
  return weight > 0 ? sum / weight : 0;
}

function solveRadialPair(r1: number, r2: number, n: number, inner: number, outer: number): { A: number; B: number } {
  const a11 = r1 ** n;
  const a12 = r1 ** (-n - 1);
  const a21 = r2 ** n;
  const a22 = r2 ** (-n - 1);
  const det = a11 * a22 - a12 * a21;
  return { A: (inner * a22 - a12 * outer) / det, B: (a11 * outer - inner * a21) / det };
}

/** Complete sphere, solid or hollow, with surface temperature expanded in spherical harmonics. */
function fullSphereField(problem: Problem, nTerms: number): FieldSph | null {
  const { r1, r2, solid } = radii(problem);
  if (problem.right.type !== 'temperature') return null;
  if (!solid && problem.left.type !== 'temperature') return null;
  const polarOnly = Math.abs(problem.azimuthAmp ?? 0) < 1e-12;
  const nMax = Math.max(1, Math.min(polarOnly ? nTerms : 8, polarOnly ? 16 : 8));
  const terms: { n: number; m: number; A: number; B: number }[] = [];
  for (let n = 0; n <= nMax; n++) {
    const mMax = polarOnly ? 0 : n;
    for (let m = -mMax; m <= mMax; m++) {
      const outer = projectSurface(problem, n, m, r2, false);
      const inner = solid ? 0 : projectSurface(problem, n, m, r1, true);
      if (n > 0 && Math.abs(outer) < 1e-10 && Math.abs(inner) < 1e-10) continue;
      if (solid) terms.push({ n, m, A: outer / r2 ** n, B: 0 });
      else {
        const pair = solveRadialPair(r1, r2, n, inner, outer);
        terms.push({ n, m, A: pair.A, B: pair.B });
      }
    }
  }
  return {
    T: (r, theta, phi = 0) => {
      const radius = Math.max(r, solid ? 0 : r1);
      let sum = 0;
      for (const term of terms) {
        const radial = radius === 0 && term.n > 0 ? 0 : term.A * radius ** term.n + (radius > 0 ? term.B / radius ** (term.n + 1) : 0);
        sum += radial * harmonic(term.n, term.m, theta, phi);
      }
      return sum + particularSphere(problem, radius);
    },
  };
}

function hemisphereFamily(problem: Problem): 'odd' | 'even' | null {
  if (fullSphere(problem)) return null;
  const base = bcOf(problem, 'top');
  if (base.type === 'insulated' || base.type === 'symmetry') return 'even';
  if (base.type === 'temperature') return 'odd';
  return null;
}

function hemisphereField(problem: Problem, nTerms: number, family: 'odd' | 'even'): FieldSph {
  const { r2 } = radii(problem);
  const curvedT = bcOf(problem, 'right').type === 'temperature' ? (bcOf(problem, 'right') as { type: 'temperature'; T: number }).T : 0;
  const base = bcOf(problem, 'top');
  const baseT = base.type === 'temperature' ? base.T : 0;
  // quad = ė_gen/(6k), so T_p = −quad r².
  const quad = problem.eGen / (6 * problem.k);
  const orders: number[] = [];
  for (let n = family === 'odd' ? 1 : 0; orders.length < nTerms; n += 2) orders.push(n);
  const coeffs = orders.map((n) => {
    const proj = simpson((mu) => {
      const datum =
        family === 'odd'
          ? curvedT + quad * r2 * r2 - (baseT - 2 * quad * r2 * r2 * legendreP(2, mu))
          : curvedT + quad * r2 * r2;
      return datum * legendreP(n, mu);
    }, 0, 1, 2400);
    return { n, c: (2 * n + 1) * proj };
  });
  return {
    T: (r, theta) => {
      const radius = Math.max(r, 0);
      const mu = Math.cos(theta);
      let laplace = family === 'odd' ? baseT - 2 * quad * radius * radius * legendreP(2, mu) : 0;
      for (const term of coeffs) laplace += term.c * (radius / r2) ** term.n * legendreP(term.n, mu);
      return laplace + particularSphere(problem, radius);
    },
  };
}

export function solveSphere(problem: Problem, threeD: boolean, nTerms = 40, referenceC2 = 0): SolutionSph {
  const layout = threeD ? 'rthetaphi' : 'rtheta';
  const eigen = threeD || Math.abs(problem.azimuthAmp ?? 0) > 0 ? EIGEN_3D : EIGEN_2D;
  const blank = emptySolution(layout, nTerms, eigen);
  const invalid = validateRadialMulti(problem, facesOf(problem, threeD));
  if (invalid) return { status: 'invalid', message: invalid, ...blank, layout, field: null };

  const phiClosed = fullTurn(problem) || (closedFace(bcOf(problem, 'back')) && closedFace(bcOf(problem, 'front')));

  if (threeD && !phiClosed) {
    const meridional = [bcOf(problem, 'back'), bcOf(problem, 'front')];
    if (meridional.some((bc) => bc.type === 'flux' || bc.type === 'convection')) {
      return {
        status: 'invalid',
        message:
          'A uniform flux or convection condition on a meridional face does not separate in the spherical harmonics used here. No temperature field is returned.',
        ...blank,
        layout,
        field: null,
      };
    }
    return {
      status: 'invalid',
      message:
        'A spherical sector that is not a full turn is outside the complete-sphere harmonic expansion. Close both meridional faces, or set Φ to 360°. No temperature field is returned.',
      ...blank,
      layout,
      field: null,
    };
  }

  if (fullSphere(problem) && phiClosed && !angularDrive(problem)) {
    const lifted = lift1D(problem, referenceC2);
    const solved = solve(problem);
    return {
      status: solved.status,
      message: `${solved.message} The sphere is complete and the surface conditions do not depend on θ or φ, so the Legendre series keeps only P₀ and the field is the 1-D radial solution.`,
      ...blank,
      layout,
      field: lifted,
      particularTex: problem.eGen === 0 ? null : 'T_p(r) = -\\dfrac{\\dot{e}_{\\text{gen}}}{6k} r^{2}',
      changedBoundaries: changedSphere(problem),
      eigenfunctions: eigen,
    };
  }

  if (fullSphere(problem) && phiClosed) {
    const built = fullSphereField(problem, nTerms);
    if (!built) {
      return {
        status: 'invalid',
        message:
          'A surface temperature that depends on θ or φ is expanded in Legendre polynomials when the spherical surfaces are held at a specified temperature. This setup does not have that specified surface temperature, so no temperature field is returned.',
        ...blank,
        layout,
        field: null,
      };
    }
    const usesPhi = Math.abs(problem.azimuthAmp ?? 0) > 0;
    return {
      status: 'unique',
      message: problem.geometry === 'solid'
        ? usesPhi
          ? 'The complete sphere is a spherical-harmonic series. The surface depends on θ and φ, and each harmonic is multiplied by r^n so the temperature stays finite at the center.'
          : 'The complete sphere is a Legendre series in cos θ. Each polynomial is multiplied by r^n, which stays finite at the center.'
        : usesPhi
          ? 'The hollow sphere is a spherical-harmonic series. Each harmonic keeps both r^n and r^(−n−1), fixed by the inner and outer surface coefficients.'
          : 'The hollow sphere is a Legendre series. Each polynomial keeps both r^n and r^(−n−1), fixed by the inner and outer surface temperatures.',
      ...blank,
      layout,
      field: built,
      particularTex: problem.eGen === 0 ? null : 'T_p(r) = -\\dfrac{\\dot{e}_{\\text{gen}}}{6k} r^{2}',
      changedBoundaries: changedSphere(problem),
      eigenfunctions: usesPhi ? EIGEN_3D : EIGEN_2D,
    };
  }

  if (Math.abs(thetaSpan(problem) - Math.PI / 2) > 1e-6 && !fullSphere(problem)) {
    return {
      status: 'invalid',
      message: 'A polar cap other than a hemisphere needs Legendre functions of non-integer degree, so no temperature field is returned.',
      ...blank,
      layout,
      field: null,
    };
  }

  if (problem.geometry !== 'solid') {
    return {
      status: 'invalid',
      message:
        'A hollow hemisphere is not the complete-sphere Legendre problem. The hollow series is returned when the sphere is complete. No temperature field is returned for the hollow hemisphere.',
      ...blank,
      layout,
      field: null,
    };
  }

  const family = hemisphereFamily(problem);
  if (!family) {
    return {
      status: 'invalid',
      message:
        'Convection or a specified flux on the flat face of a hemisphere does not separate with integer Legendre polynomials, so no temperature field is returned.',
      ...blank,
      layout,
      field: null,
    };
  }

  const curved = bcOf(problem, 'right');
  if (curved.type !== 'temperature') {
    if (problem.eGen === 0 && (curved.type === 'insulated' || curved.type === 'symmetry') && family === 'even') {
      const lifted = lift1D({ ...problem, left: { type: 'symmetry' } }, referenceC2);
      return {
        status: 'unique',
        message: 'The curved surface and the base are closed, so the hemisphere stays radial.',
        ...blank,
        layout,
        field: lifted,
      };
    }
    return {
      status: 'invalid',
      message:
        'The hemisphere series uses a specified temperature on the curved surface. Convection or a specified flux there does not separate with the Legendre modes used for the temperature case, so no temperature field is returned.',
      ...blank,
      layout,
      field: null,
    };
  }

  const built = hemisphereField(problem, nTerms, family);
  return {
    status: 'unique',
    message:
      problem.eGen === 0
        ? 'The solid hemisphere is a Legendre series in cos θ. Odd polynomials are used when the flat face is held at a temperature. Even polynomials are used when the flat face is a symmetry plane.'
        : 'Uniform generation is carried by T_p(r) = −(ė_gen/(6k)) r². After that shift, a specified base temperature becomes T_b + (ė_gen/(6k)) r². The harmonic function T_b + (ė_gen/(3k)) r² P₂(cos θ) matches that base, and the remaining curved-surface residual is a Legendre series.',
    ...blank,
    layout,
    field: built,
    particularTex: problem.eGen === 0 ? null : 'T_p(r) = -\\dfrac{\\dot{e}_{\\text{gen}}}{6k} r^{2}',
    changedBoundaries: changedSphere(problem),
    notes: ['Where the curved surface and the base are held at different temperatures, the series approaches their average at the rim.'],
    eigenfunctions: EIGEN_2D,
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
    polarAmp: partial.polarAmp ?? 0,
    azimuthAmp: partial.azimuthAmp ?? 0,
  };
}
