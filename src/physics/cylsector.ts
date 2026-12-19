import type { BoundaryCondition, Problem } from '../types';
import { besselInu, besselJnu, besselKnu, besselYnu } from './special';
import { sectorBasis } from './cylrphi';
import {
  bcOf,
  cylinderLength,
  faceFlux,
  homogeneousOf,
  radii,
  simpson,
  type Homogeneous,
} from './radialCommon';

/**
 * Finite cylindrical sector T(r, φ, z).
 * The meridional faces fix the angular order ν.
 * Each angular mode is then an axisymmetric-style Bessel problem of that order.
 */

export interface FieldSector {
  T: (r: number, phi: number, z: number) => number;
}

function jPrime(order: number, x: number): number {
  if (x === 0) return order === 1 ? 0.5 : 0;
  return 0.5 * (besselJnu(order - 1, x) - besselJnu(order + 1, x));
}

function yPrime(order: number, x: number): number {
  return 0.5 * (besselYnu(order - 1, x) - besselYnu(order + 1, x));
}

function iPrime(order: number, x: number): number {
  if (x === 0) return order === 1 ? 0.5 : 0;
  return 0.5 * (besselInu(order - 1, x) + besselInu(order + 1, x));
}

function kPrime(order: number, x: number): number {
  return -0.5 * (besselKnu(order - 1, x) + besselKnu(order + 1, x));
}

function ordinary(
  order: number,
  lambda: number,
  r: number,
  problem: Problem,
  inner: Homogeneous,
): { value: number; slope: number } {
  const { r1, solid } = radii(problem);
  const radius = Math.max(r, solid ? 0 : r1);
  if (lambda === 0) {
    if (order === 0) {
      if (solid || inner.kind === 'neumann') return { value: 1, slope: 0 };
      return { value: Math.log(radius / r1), slope: 1 / radius };
    }
    if (solid) return { value: radius ** order, slope: order * radius ** (order - 1) };
    return { value: radius ** order, slope: order * radius ** (order - 1) };
  }
  const x = lambda * Math.max(radius, 1e-12);
  if (solid) return { value: besselJnu(order, x), slope: lambda * jPrime(order, x) };
  const a = lambda * r1;
  let A = 0;
  let B = 0;
  if (inner.kind === 'dirichlet') {
    A = besselYnu(order, a);
    B = -besselJnu(order, a);
  } else if (inner.kind === 'neumann') {
    A = yPrime(order, a);
    B = -jPrime(order, a);
  } else {
    const j = besselJnu(order, a);
    const y = besselYnu(order, a);
    A = problem.k * lambda * yPrime(order, a) - inner.h * y;
    B = -(problem.k * lambda * jPrime(order, a) - inner.h * j);
  }
  return {
    value: A * besselJnu(order, x) + B * besselYnu(order, x),
    slope: lambda * (A * jPrime(order, x) + B * yPrime(order, x)),
  };
}

function outerResidual(order: number, lambda: number, problem: Problem, inner: Homogeneous, outer: Homogeneous): number {
  const { r2 } = radii(problem);
  const sample = ordinary(order, lambda, r2, problem, inner);
  if (outer.kind === 'dirichlet') return sample.value;
  if (outer.kind === 'neumann') return sample.slope;
  return problem.k * sample.slope + outer.h * sample.value;
}

function radialRoots(order: number, problem: Problem, count: number): number[] {
  const { r1, r2, solid } = radii(problem);
  const inner = solid ? ({ kind: 'neumann' } as const) : homogeneousOf(problem.left);
  const outer = homogeneousOf(problem.right);
  const roots: number[] = [];
  if (order === 0 && inner.kind === 'neumann' && outer.kind === 'neumann') roots.push(0);
  const span = Math.max(r2 - (solid ? 0 : r1), 1e-4);
  const step = 0.2 / span;
  let previousLambda = step;
  let previous = outerResidual(order, previousLambda, problem, inner, outer);
  const limit = ((count + 12) * Math.PI) / span + order / span;
  for (let lambda = previousLambda + step; lambda <= limit && roots.length < count + 1; lambda += step) {
    const current = outerResidual(order, lambda, problem, inner, outer);
    if (Number.isFinite(previous) && Number.isFinite(current) && (previous === 0 || previous * current < 0)) {
      let lo = previousLambda;
      let hi = lambda;
      let fLo = previous;
      for (let iter = 0; iter < 50; iter++) {
        const mid = 0.5 * (lo + hi);
        const fMid = outerResidual(order, mid, problem, inner, outer);
        if (fLo * fMid <= 0) hi = mid;
        else {
          lo = mid;
          fLo = fMid;
        }
      }
      const root = 0.5 * (lo + hi);
      if (root > 1e-8 && roots.every((item) => Math.abs(item - root) > 1e-6)) roots.push(root);
    }
    previousLambda = lambda;
    previous = current;
  }
  return roots.slice(0, count);
}

function axialShape(lambda: number, z: number, low: Homogeneous, k: number): { value: number; slope: number } {
  if (low.kind === 'dirichlet') return { value: Math.sin(lambda * z), slope: lambda * Math.cos(lambda * z) };
  if (low.kind === 'neumann') return { value: Math.cos(lambda * z), slope: -lambda * Math.sin(lambda * z) };
  const scale = Math.max(1, k * lambda);
  return {
    value: (k * lambda * Math.cos(lambda * z) + low.h * Math.sin(lambda * z)) / scale,
    slope: (-k * lambda * lambda * Math.sin(lambda * z) + low.h * lambda * Math.cos(lambda * z)) / scale,
  };
}

function axialModes(problem: Problem, count: number): { lambda: number; value: (z: number) => number; norm: number }[] {
  const H = cylinderLength(problem);
  const low = homogeneousOf(bcOf(problem, 'bottom'));
  const high = homogeneousOf(bcOf(problem, 'top'));
  const roots: number[] = [];
  if (low.kind === 'neumann' && high.kind === 'neumann') roots.push(0);
  const residual = (lambda: number) => {
    const shape = axialShape(lambda, H, low, problem.k);
    if (high.kind === 'dirichlet') return shape.value;
    if (high.kind === 'neumann') return shape.slope;
    return problem.k * shape.slope + high.h * shape.value;
  };
  const step = 0.25 / H;
  let prevL = step;
  let prev = residual(prevL);
  for (let lambda = prevL + step; lambda <= ((count + 8) * Math.PI) / H && roots.length < count + 1; lambda += step) {
    const current = residual(lambda);
    if (prev === 0 || prev * current < 0) {
      let lo = prevL;
      let hi = lambda;
      let fLo = prev;
      for (let iter = 0; iter < 50; iter++) {
        const mid = 0.5 * (lo + hi);
        const fMid = residual(mid);
        if (fLo * fMid <= 0) hi = mid;
        else {
          lo = mid;
          fLo = fMid;
        }
      }
      const root = 0.5 * (lo + hi);
      if (roots.every((item) => Math.abs(item - root) > 1e-7)) roots.push(root);
    }
    prevL = lambda;
    prev = current;
  }
  return roots.slice(0, count).map((lambda) => {
    const value = (z: number) => (lambda === 0 ? 1 : axialShape(lambda, z, low, problem.k).value);
    const norm = lambda === 0 ? H : simpson((z) => value(z) ** 2, 0, H, 240);
    return { lambda, value, norm: norm > 0 ? norm : H / 2 };
  });
}

function axialFromFar(lambda: number, z: number, H: number, activeHigh: boolean, far: Homogeneous, k: number): number {
  const eta = activeHigh ? z : H - z;
  if (lambda === 0) {
    if (far.kind === 'dirichlet') return eta / H;
    if (far.kind === 'neumann') return 1;
    return (k + far.h * eta) / (k + far.h * H);
  }
  const arg = lambda * H;
  if (far.kind === 'dirichlet') return Math.sinh(lambda * eta) / Math.sinh(arg);
  if (far.kind === 'neumann') return Math.cosh(lambda * eta) / Math.cosh(arg);
  const denom = k * lambda * Math.sinh(arg) + far.h * Math.cosh(arg);
  return (k * lambda * Math.cosh(lambda * eta) + far.h * Math.sinh(lambda * eta)) / denom;
}

function modifiedRadial(order: number, lambda: number, r: number, problem: Problem, far: 'inner' | 'outer', farBc: Homogeneous): number {
  const { r1, r2, solid } = radii(problem);
  const radius = Math.max(r, solid ? 1e-12 : r1);
  if (lambda === 0) {
    if (order === 0) return 1;
    if (solid) return (radius / r2) ** order;
    return (radius / (far === 'inner' ? r2 : r1)) ** order;
  }
  if (solid) {
    const scale = besselInu(order, lambda * r2, true);
    if (Math.abs(scale) < 1e-18) return 0;
    return (besselInu(order, lambda * radius, true) * Math.exp(lambda * (radius - r2))) / scale;
  }
  const farR = far === 'inner' ? r1 : r2;
  const active = far === 'inner' ? r2 : r1;
  const built = modifiedValue(order, lambda, radius, problem, far, farBc, farR);
  const scale = modifiedValue(order, lambda, active, problem, far, farBc, farR);
  if (Math.abs(scale) < 1e-14) return 0;
  return built / scale;
}

function modifiedValue(
  order: number,
  lambda: number,
  r: number,
  problem: Problem,
  far: 'inner' | 'outer',
  farBc: Homogeneous,
  farR: number,
): number {
  const xf = lambda * farR;
  const x = lambda * r;
  let A = 0;
  let B = 0;
  if (farBc.kind === 'dirichlet') {
    A = besselKnu(order, xf);
    B = -besselInu(order, xf);
  } else if (farBc.kind === 'neumann') {
    A = -kPrime(order, xf);
    B = -iPrime(order, xf);
    // I' K combination for zero slope: A I' + B K' = 0. Use A = K', B = −I'.
    A = kPrime(order, xf);
    B = -iPrime(order, xf);
  } else {
    const sign = far === 'outer' ? 1 : -1;
    const i = besselInu(order, xf);
    const kk = besselKnu(order, xf);
    const ip = iPrime(order, xf);
    const kp = kPrime(order, xf);
    A = problem.k * lambda * kp * sign + farBc.h * kk;
    B = -(problem.k * lambda * ip * sign + farBc.h * i);
  }
  // A I_ν + B K_ν, multiplied by exp(−λ r2) so the modified functions stay finite.
  const r2 = radii(problem).r2;
  return (
    A * besselInu(order, x, true) * Math.exp(lambda * (r - r2)) +
    B * besselKnu(order, x, true) * Math.exp(-lambda * (r + r2))
  );
}

function endDatum(bc: BoundaryCondition, particular: (phi: number) => number, phi: number): number {
  if (bc.type === 'temperature') return bc.T - particular(phi);
  if (bc.type === 'convection') return bc.Tinf - particular(phi);
  return 0;
}

function radialDatum(face: 'left' | 'right', bc: BoundaryCondition, particular: (phi: number) => number, phi: number): number {
  if (bc.type === 'temperature') return bc.T - particular(phi);
  if (bc.type === 'convection') return bc.Tinf - particular(phi);
  const flux = faceFlux(face, bc) ?? 0;
  return flux;
}

export function sectorField3(problem: Problem, nTerms: number): FieldSector | null {
  const angularCount = Math.max(4, Math.min(nTerms, 18));
  const basis = sectorBasis(problem, angularCount);
  if (!basis) return null;
  const { r1, r2, solid } = radii(problem);
  const H = cylinderLength(problem);
  const k = problem.k;
  const inner = solid ? ({ kind: 'neumann' } as const) : homogeneousOf(problem.left);
  const lowEnd = homogeneousOf(bcOf(problem, 'bottom'));
  const highEnd = homogeneousOf(bcOf(problem, 'top'));
  const radialCount = Math.max(4, Math.min(nTerms, 16));

  const modes = basis.modes.map((mode) => {
    const project = (datum: (phi: number) => number) => {
      const span = problem.phiMax ?? Math.PI * 2;
      return simpson((phi) => datum(phi) * mode.value(phi), 0, span, 160) / mode.norm;
    };
    const roots = radialRoots(mode.nu, problem, radialCount);
    const endSeries = (face: 'bottom' | 'top') => {
      const bc = bcOf(problem, face);
      const coeffPhi = (r: number) => project((phi) => endDatum(bc, basis.particular, phi) + (r - r));
      void coeffPhi;
      return roots.map((lambda) => {
        const R = (r: number) => ordinary(mode.nu, lambda, r, problem, inner).value;
        const norm = simpson((r) => r * R(r) * R(r), solid ? 1e-8 : r1, r2, 280);
        const proj = simpson((r) => {
          const amp = project((phi) => endDatum(bc, basis.particular, phi));
          return r * amp * R(r);
        }, solid ? 1e-8 : r1, r2, 280);
        return { lambda, coeff: norm > 0 ? proj / norm : 0, R };
      });
    };
    const axial = axialModes(problem, radialCount);
    const surfaceSeries = (face: 'left' | 'right') => {
      const bc = bcOf(problem, face);
      return axial.map((item) => {
        const amp = project((phi) => radialDatum(face, bc, basis.particular, phi));
        const drive = bc.type === 'flux' ? amp : amp;
        const proj = simpson((z) => drive * item.value(z), 0, H, 240);
        return { mode: item, coeff: item.norm > 0 ? proj / item.norm : 0 };
      });
    };
    return {
      mode,
      bottom: endSeries('bottom'),
      top: endSeries('top'),
      outer: surfaceSeries('right'),
      inner: solid ? [] : surfaceSeries('left'),
    };
  });

  return {
    T: (r, phi, z) => {
      const rr = Math.max(r, solid ? 0 : r1);
      let sum = basis.particular(phi);
      for (const item of modes) {
        let modeT = 0;
        if (bcOf(problem, 'bottom').type !== 'insulated' && bcOf(problem, 'bottom').type !== 'symmetry') {
          for (const term of item.bottom) {
            modeT += term.coeff * term.R(Math.max(rr, 1e-9)) * axialFromFar(term.lambda, z, H, false, highEnd, k);
          }
        }
        if (bcOf(problem, 'top').type !== 'insulated' && bcOf(problem, 'top').type !== 'symmetry') {
          for (const term of item.top) {
            modeT += term.coeff * term.R(Math.max(rr, 1e-9)) * axialFromFar(term.lambda, z, H, true, lowEnd, k);
          }
        }
        for (const term of item.outer) {
          modeT += term.coeff * term.mode.value(z) * modifiedRadial(modeOrder(item.mode.nu), term.mode.lambda, Math.max(rr, 1e-9), problem, 'inner', inner);
        }
        if (!solid) {
          for (const term of item.inner) {
            modeT +=
              term.coeff *
              term.mode.value(z) *
              modifiedRadial(item.mode.nu, term.mode.lambda, Math.max(rr, r1), problem, 'outer', homogeneousOf(problem.right));
          }
        }
        sum += modeT * item.mode.value(phi);
      }
      return sum;
    },
  };
}

function modeOrder(nu: number): number {
  return nu;
}
