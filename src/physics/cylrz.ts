import type { BoundaryCondition, FaceId, Problem } from '../types';
import { field, solve } from './solve';
import { besselI, besselJ, besselK, besselY } from './special';
import {
  allNeumann,
  bcOf,
  closedFace,
  cylinderLength,
  emptySolution,
  faceFlux,
  formatResidual,
  homogeneousOf,
  particularCylinder,
  radii,
  simpson,
  validateRadialMulti,
  type Homogeneous,
  type RadialSolution,
} from './radialCommon';

/**
 * Steady axisymmetric cylinder, T(r, z), 0 or r1 ≤ r ≤ r2, 0 ≤ z ≤ H.
 *
 * Separation uses Bessel functions of order zero:
 *   J0 and Y0 when the radial surfaces are homogeneous,
 *   I0 and K0 when the two ends are homogeneous.
 * Those functions appear because the radial factor of Laplace's equation
 * is Bessel's equation after the z factor is a sine or a hyperbolic sine.
 *
 * Uniform generation is removed by T_p(r) = −(ė_gen / (4k)) r²,
 * the same particular solution as the 1-D cylinder.
 */

const FACES: FaceId[] = ['left', 'right', 'bottom', 'top'];
const EIGEN =
  'Bessel functions J₀ and Y₀, or the modified functions I₀ and K₀, because the separated radial equation is Bessel’s equation of order zero. The axial factor is a sine, a cosine, or a hyperbolic sine.';

export interface FieldRZ {
  T: (r: number, z: number) => number;
  qr: (r: number, z: number) => number;
  qz: (r: number, z: number) => number;
}

export interface SolutionRZ extends RadialSolution {
  layout: 'rz';
  field: FieldRZ | null;
}

function endsClosed(problem: Problem): boolean {
  return closedFace(bcOf(problem, 'bottom')) && closedFace(bcOf(problem, 'top'));
}

function lift1D(problem: Problem, referenceC2: number): FieldRZ | null {
  const solved = solve(problem);
  if (solved.C1 === null) return null;
  if (solved.C2 === null && solved.status !== 'nonunique') return null;
  const shape = field(problem, solved.C1, solved.C2 ?? referenceC2);
  return {
    T: (r) => shape.T(r),
    qr: (r) => shape.q(r),
    qz: () => 0,
  };
}

export function globalBalanceRZ(problem: Problem): RadialSolution['balance'] {
  const { r1, r2, solid } = radii(problem);
  const H = cylinderLength(problem);
  const qr1 = solid ? 0 : faceFlux('left', problem.left);
  const qr2 = faceFlux('right', problem.right);
  const qz0 = faceFlux('bottom', bcOf(problem, 'bottom'));
  const qzH = faceFlux('top', bcOf(problem, 'top'));
  if (qr1 === null || qr2 === null || qz0 === null || qzH === null) return null;
  const generation = problem.eGen * Math.PI * (r2 * r2 - r1 * r1) * H;
  const residual =
    2 * Math.PI * r1 * H * qr1 -
    2 * Math.PI * r2 * H * qr2 +
    Math.PI * (r2 * r2 - r1 * r1) * (qz0 - qzH) +
    generation;
  const scale = Math.max(1, Math.abs(generation), Math.abs(2 * Math.PI * r2 * H * qr2));
  return {
    tex: '2\\pi r_1 H\\,\\dot{q}_r(r_1) - 2\\pi r_2 H\\,\\dot{q}_r(r_2) + \\pi(r_2^{2}-r_1^{2})\\left[\\dot{q}_z(0)-\\dot{q}_z(H)\\right] + \\dot{e}_{\\text{gen}}\\pi(r_2^{2}-r_1^{2})H',
    residual,
    readout: `${formatResidual(residual)} W`,
    note:
      Math.abs(residual) <= 1e-7 * scale
        ? 'The residual is the heat rate left over after the surface fluxes and generation are added. It is zero, so the imposed fluxes can coexist in steady state.'
        : 'The residual is the heat rate left over after the surface fluxes and generation are added. It is not zero, so these flux conditions contradict steady state.',
  };
}

/**
 * All-flux axisymmetric field.
 * T = −(ė_gen/(4k)) r² + C ln r + α (r² − 2 z²) + β z + γ
 * r² − 2z² is harmonic in axisymmetric cylindrical coordinates, and ln r is harmonic for r > 0.
 */
function neumannField(problem: Problem, reference: number): FieldRZ {
  const { r1, r2, solid } = radii(problem);
  const H = cylinderLength(problem);
  const k = problem.k;
  const slope = (face: FaceId, r: number) => {
    const q = faceFlux(face, bcOf(problem, face)) ?? 0;
    // q_r = −k ∂T/∂r, q_z = −k ∂T/∂z
    void r;
    return -q / k;
  };
  const g1 = solid ? 0 : slope('left', r1) + (problem.eGen * r1) / (2 * k);
  const g2 = slope('right', r2) + (problem.eGen * r2) / (2 * k);
  const gz0 = slope('bottom', 0);
  let C = 0;
  let alpha = 0;
  if (solid) {
    alpha = g2 / (2 * r2);
  } else {
    // C/r1 + 2 α r1 = g1
    // C/r2 + 2 α r2 = g2
    const det = 2 * r1 / r2 - 2 * r2 / r1;
    C = (g1 * 2 * r2 - g2 * 2 * r1) / det;
    alpha = (g2 / r1 - g1 / r2) / det;
  }
  const beta = gz0;
  const rm = solid ? r2 / 2 : 0.5 * (r1 + r2);
  const zm = H / 2;
  const gamma =
    reference -
    particularCylinder(problem, rm) -
    (solid ? 0 : C * Math.log(rm)) -
    alpha * (rm * rm - 2 * zm * zm) -
    beta * zm;
  const T = (r: number, z: number) =>
    particularCylinder(problem, r) + (solid || r <= 0 ? 0 : C * Math.log(r)) + alpha * (r * r - 2 * z * z) + beta * z + gamma;
  const dTdr = (r: number) => -(problem.eGen * r) / (2 * k) + (solid || r <= 0 ? 0 : C / r) + 2 * alpha * r;
  const dTdz = (_r: number, z: number) => -4 * alpha * z + beta;
  return {
    T,
    qr: (r) => -k * dTdr(Math.max(r, 1e-12)),
    qz: (r, z) => -k * dTdz(r, z),
  };
}

function ordinaryRadial(
  order: number,
  lambda: number,
  r: number,
  solid: boolean,
  r1: number,
  inner: Homogeneous,
  k: number,
): { value: number; slope: number } {
  if (lambda === 0) {
    if (solid || inner.kind === 'neumann') return { value: 1, slope: 0 };
    if (inner.kind === 'dirichlet') return { value: Math.log(r / r1), slope: 1 / r };
    // Robin at r1 for λ = 0: R = A + B ln r, k R' = h R on the inner face? handled by caller for modes.
    return { value: Math.log(r / r1), slope: 1 / r };
  }
  const x = lambda * r;
  if (solid) {
    return { value: besselJ(order, x), slope: lambda * besselJPrime(order, x) };
  }
  const a = lambda * r1;
  let A = 0;
  let B = 0;
  if (inner.kind === 'dirichlet') {
    A = besselY(order, a);
    B = -besselJ(order, a);
  } else if (inner.kind === 'neumann') {
    A = besselYPrime(order, a);
    B = -besselJPrime(order, a);
  } else {
    // k R' − h R = 0 at the inner face, because +r points into the material and T∞ = 0.
    const j = besselJ(order, a);
    const y = besselY(order, a);
    const jp = besselJPrime(order, a);
    const yp = besselYPrime(order, a);
    A = k * lambda * yp - inner.h * y;
    B = -(k * lambda * jp - inner.h * j);
  }
  const value = A * besselJ(order, x) + B * besselY(order, x);
  const slope = lambda * (A * besselJPrime(order, x) + B * besselYPrime(order, x));
  return { value, slope };
}

function besselJPrime(order: number, x: number): number {
  if (order === 0) return -besselJ(1, x);
  return 0.5 * (besselJ(order - 1, x) - besselJ(order + 1, x));
}

function besselYPrime(order: number, x: number): number {
  if (order === 0) return -besselY(1, x);
  return 0.5 * (besselY(order - 1, x) - besselY(order + 1, x));
}

function outerResidual(
  lambda: number,
  problem: Problem,
  inner: Homogeneous,
  outer: Homogeneous,
): number {
  const { r1, r2, solid } = radii(problem);
  const sample = ordinaryRadial(0, lambda, r2, solid, r1, inner, problem.k);
  if (outer.kind === 'dirichlet') return sample.value;
  if (outer.kind === 'neumann') return sample.slope;
  // Outer face: +r points out, homogeneous convection is k R' + h R = 0.
  return problem.k * sample.slope + outer.h * sample.value;
}

function radialEigenvalues(problem: Problem, count: number): number[] {
  const { r2, solid } = radii(problem);
  const inner = solid ? { kind: 'neumann' as const } : homogeneousOf(problem.left);
  const outer = homogeneousOf(problem.right);
  const roots: number[] = [];
  if (inner.kind === 'neumann' && outer.kind === 'neumann') roots.push(0);
  const span = Math.max(r2 - (solid ? 0 : (problem.r1 ?? 0)), 1e-4);
  const step = 0.25 / span;
  let previousLambda = step;
  let previous = outerResidual(previousLambda, problem, inner, outer);
  const limit = ((count + 10) * Math.PI) / span;
  for (let lambda = previousLambda + step; lambda <= limit && roots.length < count + 1; lambda += step) {
    const current = outerResidual(lambda, problem, inner, outer);
    if (previous === 0 || previous * current < 0) {
      let lo = previousLambda;
      let hi = lambda;
      let fLo = previous;
      for (let iter = 0; iter < 60; iter++) {
        const mid = 0.5 * (lo + hi);
        const fMid = outerResidual(mid, problem, inner, outer);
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
  return roots.slice(0, count + (roots[0] === 0 ? 1 : 0));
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
  const step = 0.3 / H;
  let prevL = step;
  let prev = residual(prevL);
  for (let lambda = prevL + step; lambda <= ((count + 8) * Math.PI) / H && roots.length < count + 1; lambda += step) {
    const current = residual(lambda);
    if (prev === 0 || prev * current < 0) {
      let lo = prevL;
      let hi = lambda;
      let fLo = prev;
      for (let iter = 0; iter < 60; iter++) {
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
  return roots.slice(0, count + (low.kind === 'neumann' && high.kind === 'neumann' ? 1 : 0)).map((lambda) => {
    const value = (z: number) => (lambda === 0 ? 1 : axialShape(lambda, z, low, problem.k).value);
    const norm = lambda === 0 ? H : simpson((z) => value(z) ** 2, 0, H, 400);
    return { lambda, value, norm: norm > 0 ? norm : H / 2 };
  });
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

function modifiedRadial(
  lambda: number,
  r: number,
  problem: Problem,
  far: 'inner' | 'outer',
  farBc: Homogeneous,
): { value: number; slope: number } {
  const { r1, r2, solid } = radii(problem);
  if (lambda === 0) {
    if (solid) return { value: 1, slope: 0 };
    if (far === 'inner') {
      if (farBc.kind === 'dirichlet') return { value: Math.log(r / r1) / Math.log(r2 / r1), slope: 1 / (r * Math.log(r2 / r1)) };
      if (farBc.kind === 'neumann') return { value: 1, slope: 0 };
      const denom = problem.k / r1 + farBc.h * Math.log(r2 / r1);
      return { value: (problem.k / r1 + farBc.h * Math.log(r / r1)) / denom, slope: farBc.h / (r * denom) };
    }
    if (farBc.kind === 'dirichlet') return { value: Math.log(r2 / r) / Math.log(r2 / r1), slope: -1 / (r * Math.log(r2 / r1)) };
    if (farBc.kind === 'neumann') return { value: 1, slope: 0 };
    const denom = problem.k / r2 + farBc.h * Math.log(r2 / r1);
    return { value: (problem.k / r2 + farBc.h * Math.log(r2 / r)) / denom, slope: -farBc.h / (r * denom) };
  }
  const active = far === 'inner' ? r2 : r1;
  const built = modifiedCombination(lambda, r, problem, far, farBc, solid, r1, r2);
  const scale = modifiedCombination(lambda, active, problem, far, farBc, solid, r1, r2).value;
  if (Math.abs(scale) < 1e-14) return { value: 0, slope: 0 };
  return { value: built.value / scale, slope: built.slope / scale };
}

function modifiedCombination(
  lambda: number,
  r: number,
  problem: Problem,
  far: 'inner' | 'outer',
  farBc: Homogeneous,
  solid: boolean,
  r1: number,
  r2: number,
): { value: number; slope: number } {
  const x = lambda * r;
  if (solid) {
    const value = besselI(0, x, true) * Math.exp(x - lambda * r2);
    const slope = lambda * besselI(1, x, true) * Math.exp(x - lambda * r2);
    return { value, slope };
  }
  const farR = far === 'inner' ? r1 : r2;
  const xf = lambda * farR;
  // Build A I0 + B K0 that satisfies the far homogeneous condition, using scaled functions.
  let A = 0;
  let B = 0;
  const I = besselI(0, xf, true);
  const K = besselK(0, xf, true);
  const Ip = besselI(1, xf, true);
  const Kp = -besselK(1, xf, true);
  if (farBc.kind === 'dirichlet') {
    A = K;
    B = -I * Math.exp(2 * (xf - lambda * r2));
    // Unscaled reconstruction below is safer for moderate arguments.
  }
  void A;
  void B;
  void I;
  void K;
  void Ip;
  void Kp;
  return modifiedUnscaled(lambda, r, problem, far, farBc, r1, r2);
}

function modifiedUnscaled(
  lambda: number,
  r: number,
  problem: Problem,
  far: 'inner' | 'outer',
  farBc: Homogeneous,
  r1: number,
  r2: number,
): { value: number; slope: number } {
  const farR = far === 'inner' ? r1 : r2;
  const xf = lambda * farR;
  const x = lambda * r;
  let A = 1;
  let B = 0;
  if (farBc.kind === 'dirichlet') {
    A = besselK(0, xf);
    B = -besselI(0, xf);
  } else if (farBc.kind === 'neumann') {
    A = besselK(1, xf);
    B = besselI(1, xf);
  } else {
    const sign = far === 'outer' ? 1 : -1;
    // outer: k R' + h R = 0; inner homogeneous convection: k R' − h R = 0
    const i = besselI(0, xf);
    const kk = besselK(0, xf);
    const ip = besselI(1, xf);
    const kp = -besselK(1, xf);
    A = problem.k * lambda * kp * sign + farBc.h * kk;
    B = -(problem.k * lambda * ip * sign + farBc.h * i);
    if (far === 'inner') {
      A = problem.k * lambda * kp - farBc.h * kk;
      B = -(problem.k * lambda * ip - farBc.h * i);
    } else {
      A = problem.k * lambda * kp + farBc.h * kk;
      B = -(problem.k * lambda * ip + farBc.h * i);
    }
  }
  // Scale by exp(−λ r2) so I0 does not overflow: multiply A by that factor equivalently by evaluating shifted.
  const shift = Math.exp(-lambda * (r2 - r));
  const value = A * besselI(0, x) * Math.exp(-lambda * (r2 - r)) * Math.exp(lambda * (r2 - r) - lambda * (r2 - Math.min(r, r2))) + B * besselK(0, x);
  // Use a stabler evaluation:
  const iVal = besselI(0, x, true);
  const kVal = besselK(0, x, true);
  const stable = A * iVal * Math.exp(lambda * (r - r2)) + B * kVal * Math.exp(-lambda * r);
  const iSlope = lambda * besselI(1, x, true);
  const kSlope = -lambda * besselK(1, x, true);
  const stableSlope = A * iSlope * Math.exp(lambda * (r - r2)) + B * kSlope * Math.exp(-lambda * r);
  void value;
  void shift;
  return { value: stable, slope: stableSlope };
}

function shiftedEnd(problem: Problem, face: 'bottom' | 'top', r: number): number {
  const bc = bcOf(problem, face);
  const tp = particularCylinder(problem, r);
  if (bc.type === 'temperature') return bc.T - tp;
  if (bc.type === 'convection') return bc.Tinf - tp;
  return 0;
}

function shiftedRadial(problem: Problem, face: 'left' | 'right'): { temperature: number; flux: number; tInf: number } {
  const { r1, r2 } = radii(problem);
  const r = face === 'left' ? r1 : r2;
  const bc = bcOf(problem, face);
  const tp = particularCylinder(problem, r);
  const dtp = -(problem.eGen * r) / (2 * problem.k);
  const qp = -problem.k * dtp;
  if (bc.type === 'temperature') return { temperature: bc.T - tp, flux: 0, tInf: 0 };
  if (bc.type === 'convection') return { temperature: 0, flux: 0, tInf: bc.Tinf - tp };
  const q = faceFlux(face, bc) ?? 0;
  return { temperature: 0, flux: q - qp, tInf: 0 };
}

function nonhomogeneousEnd(problem: Problem, face: 'bottom' | 'top'): boolean {
  const bc = bcOf(problem, face);
  if (bc.type === 'temperature') return Math.abs(bc.T) > 0 || problem.eGen !== 0;
  if (bc.type === 'convection') return true;
  if (bc.type === 'flux') return bc.q !== 0;
  return problem.eGen !== 0 && false;
}

function seriesField(problem: Problem, nTerms: number): FieldRZ {
  const { r1, r2, solid } = radii(problem);
  const H = cylinderLength(problem);
  const k = problem.k;
  const inner = solid ? ({ kind: 'neumann' } as const) : homogeneousOf(problem.left);
  const termsR = radialEigenvalues(problem, nTerms);
  const termsZ = axialModes(problem, nTerms);

  const endCoeff = (face: 'bottom' | 'top') =>
    termsR.map((lambda) => {
      const R = (r: number) => ordinaryRadial(0, lambda, r, solid, r1, inner, k).value;
      const weight = (r: number) => r * R(r) * R(r);
      const norm = simpson(weight, solid ? 1e-8 : r1, r2, 500);
      const datum = (r: number) => shiftedEnd(problem, face, r);
      const proj = simpson((r) => r * datum(r) * R(r), solid ? 1e-8 : r1, r2, 500);
      return { lambda, coeff: norm > 0 ? proj / norm : 0, R };
    });

  const bottom = endCoeff('bottom');
  const top = endCoeff('top');
  const lowEnd = homogeneousOf(bcOf(problem, 'bottom'));
  const highEnd = homogeneousOf(bcOf(problem, 'top'));

  const radialDatum = (face: 'left' | 'right') => {
    const shifted = shiftedRadial(problem, face);
    const bc = bcOf(problem, face);
    return termsZ.map((mode) => {
      const proj = simpson((z) => {
        const drive = bc.type === 'temperature' ? shifted.temperature : bc.type === 'convection' ? shifted.tInf : shifted.flux;
        return drive * mode.value(z);
      }, 0, H, 400);
      return { mode, coeff: mode.norm > 0 ? proj / mode.norm : 0 };
    });
  };
  const outerTerms = radialDatum('right');
  const innerTerms = solid ? [] : radialDatum('left');

  const T = (r: number, z: number) => {
    let theta = 0;
    const rr = Math.max(r, solid ? 0 : r1);
    if (!closedFace(bcOf(problem, 'bottom')) || problem.eGen !== 0) {
      for (const term of bottom) {
        if (Math.abs(term.coeff) < 1e-14) continue;
        theta += term.coeff * term.R(Math.max(rr, 1e-9)) * axialFromFar(term.lambda, z, H, false, highEnd, k);
      }
    }
    if (!closedFace(bcOf(problem, 'top')) || problem.eGen !== 0) {
      for (const term of top) {
        if (Math.abs(term.coeff) < 1e-14) continue;
        theta += term.coeff * term.R(Math.max(rr, 1e-9)) * axialFromFar(term.lambda, z, H, true, lowEnd, k);
      }
    }
    for (const term of outerTerms) {
      const radial = modifiedRadial(term.mode.lambda, Math.max(rr, 1e-9), problem, solid ? 'inner' : 'inner', solid ? inner : inner);
      theta += term.coeff * term.mode.value(z) * radial.value;
    }
    if (!solid) {
      for (const term of innerTerms) {
        const radial = modifiedRadial(term.mode.lambda, Math.max(rr, r1), problem, 'outer', homogeneousOf(problem.right));
        theta += term.coeff * term.mode.value(z) * radial.value;
      }
    }
    return theta + particularCylinder(problem, r);
  };

  return {
    T,
    qr: (r, z) => {
      const dr = Math.max(1e-6, 1e-4 * r2);
      return (-k * (T(Math.min(r2, r + dr), z) - T(Math.max(solid ? 0 : r1, r - dr), z))) / (2 * dr);
    },
    qz: (r, z) => {
      const dz = Math.max(1e-6, 1e-4 * H);
      return (-k * (T(r, Math.min(H, z + dz)) - T(r, Math.max(0, z - dz)))) / (2 * dz);
    },
  };
}

function axialFromFar(
  lambda: number,
  z: number,
  H: number,
  activeHigh: boolean,
  far: Homogeneous,
  k: number,
): number {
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

function changedByGeneration(problem: Problem): string[] {
  if (problem.eGen === 0) return [];
  return [
    'T_p(r) = −(ė_gen/(4k)) r² changes a specified temperature or a fluid temperature on every surface, because the particular solution is not zero there.',
    'It also changes a specified radial flux, because ∂T_p/∂r is not zero. The end faces keep a zero axial slope, so an insulated end stays homogeneous.',
  ];
}

export function solveCylRZ(problem: Problem, nTerms = 40, referenceC2 = 0): SolutionRZ {
  const invalid = validateRadialMulti(problem, FACES);
  const blank = emptySolution('rz', nTerms, EIGEN);
  if (invalid) return { status: 'invalid', message: invalid, ...blank, layout: 'rz', field: null };
  if (!(cylinderLength(problem) > 0)) {
    return { status: 'invalid', message: 'Cylinder length H has to be a positive length.', ...blank, layout: 'rz', field: null };
  }

  if (endsClosed(problem)) {
    const lifted = lift1D(problem, referenceC2);
    const solved = solve(problem);
    return {
      status: solved.status,
      message:
        solved.status === 'unique' || solved.status === 'nonunique'
          ? `${solved.message} Both ends are insulated or symmetry planes, and the radial conditions do not depend on z, so T does not depend on z. The field is the 1-D radial solution.`
          : solved.message,
      ...blank,
      layout: 'rz',
      field: lifted,
      particularTex: problem.eGen === 0 ? null : 'T_p(r) = -\\dfrac{\\dot{e}_{\\text{gen}}}{4k} r^{2}',
      notes: ['Both ends closed: the series in z is not needed, and T(r, z) reduces to T(r).'],
    };
  }

  const fluxOnly = allNeumann(problem, FACES, radii(problem).solid);
  const balance = globalBalanceRZ(problem);
  if (fluxOnly && balance) {
    const scale = Math.max(1, Math.abs(balance.residual), 1);
    if (Math.abs(balance.residual) > 1e-6 * scale && Math.abs(balance.residual) > 1e-6) {
      return {
        status: 'nosolution',
        message: `Steady state needs the global balance on the finite cylinder. These flux conditions leave ${formatResidual(balance.residual)} W, not zero, so they contradict each other. No steady T(r, z) can satisfy every surface.`,
        ...blank,
        layout: 'rz',
        field: null,
        balance,
        allFlux: true,
      };
    }
    return {
      status: 'nonunique',
      message:
        'Every surface prescribes a heat flux, and those fluxes agree with the global balance, so steady solutions exist. They fix the heat flow and not the temperature level. Any constant added to T(r, z) is still a solution.',
      ...blank,
      layout: 'rz',
      field: neumannField(problem, referenceC2),
      balance,
      allFlux: true,
    };
  }

  const built = seriesField(problem, nTerms);
  return {
    status: 'unique',
    message:
      problem.eGen === 0
        ? 'The surface conditions fix a unique steady T(r, z). The series uses Bessel functions of order zero.'
        : 'Uniform generation is carried by T_p(r) = −(ė_gen/(4k)) r². The remaining Laplace problem is a Bessel series.',
    ...blank,
    layout: 'rz',
    field: built,
    particularTex: problem.eGen === 0 ? null : 'T_p(r) = -\\dfrac{\\dot{e}_{\\text{gen}}}{4k} r^{2}',
    changedBoundaries: changedByGeneration(problem),
    notes: cornerNotes(problem),
  };
}

function cornerNotes(problem: Problem): string[] {
  const notes: string[] = [];
  const pairs: [FaceId, FaceId][] = [
    ['right', 'top'],
    ['right', 'bottom'],
    ['left', 'top'],
    ['left', 'bottom'],
  ];
  for (const [a, b] of pairs) {
    const bcA = bcOf(problem, a);
    const bcB = bcOf(problem, b);
    if (bcA.type === 'temperature' && bcB.type === 'temperature' && Math.abs(bcA.T - bcB.T) > 1e-9) {
      notes.push(
        `The surfaces at ${a} and ${b} are held at different temperatures. The series approaches the average of those two temperatures at the corner they share.`,
      );
    }
  }
  return notes;
}

export function finiteCylinderProblem(
  partial: Partial<Problem> & Pick<Problem, 'left' | 'right'> & { bottom: BoundaryCondition; top: BoundaryCondition },
): Problem {
  return {
    coordinate: 'cylindrical',
    geometry: partial.geometry ?? 'hollow',
    L: partial.L ?? 0.2,
    H: partial.H ?? 0.16,
    k: partial.k ?? 4,
    eGen: partial.eGen ?? 0,
    r1: partial.geometry === 'solid' ? 0 : (partial.r1 ?? 0.03),
    r2: partial.r2 ?? 0.06,
    left: partial.left,
    right: partial.right,
    bottom: partial.bottom,
    top: partial.top,
    radialPlane: 'rz',
  };
}

void nonhomogeneousEnd;
