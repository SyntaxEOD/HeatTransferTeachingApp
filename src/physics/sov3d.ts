import type { BoundaryCondition, FaceId, Problem } from '../types';
import { isNeumann, specifiedQx, type SolveStatus } from './solve';

/**
 * Steady Cartesian conduction on the block 0 ≤ x ≤ L, 0 ≤ y ≤ H, 0 ≤ z ≤ W:
 *   ∂²T/∂x² + ∂²T/∂y² + ∂²T/∂z² + ė_gen / k = 0
 *
 * Uniform generation is removed by the particular solution
 *   T_p(x) = −(ė_gen / (2k)) x²
 * so θ = T − T_p satisfies Laplace’s equation. Each remaining
 * nonhomogeneous face is one subproblem. In that subproblem the
 * sinh/cosh factor sits in the direction of the nonhomogeneous face,
 * and the other two directions carry the double Fourier series.
 *
 * Sign convention (Çengel): q̇_x = −k ∂T/∂x, and the same on y and z.
 */

export interface Field3D {
  T: (x: number, y: number, z: number) => number;
  dTdx: (x: number, y: number, z: number) => number;
  dTdy: (x: number, y: number, z: number) => number;
  dTdz: (x: number, y: number, z: number) => number;
  qx: (x: number, y: number, z: number) => number;
  qy: (x: number, y: number, z: number) => number;
  qz: (x: number, y: number, z: number) => number;
}

export interface Balance3D {
  tex: string;
  residual: number;
  readout: string;
  note: string;
}

export interface SubproblemInfo3D {
  face: FaceId;
  datum: string;
  hyperbolicAxis: 'x' | 'y' | 'z';
  eigenvalueFamily: string;
}

export interface Solution3D {
  status: SolveStatus;
  message: string;
  nTerms: number;
  field: Field3D | null;
  balance: Balance3D | null;
  particularTex: string | null;
  changedBoundaries: string[];
  subproblems: SubproblemInfo3D[];
  cornerNotes: string[];
  allFlux: boolean;
}

type Homogeneous =
  | { kind: 'dirichlet' }
  | { kind: 'neumann' }
  | { kind: 'robin'; h: number };

type Axis = 'x' | 'y' | 'z';

interface FaceModel {
  face: FaceId;
  bc: BoundaryCondition;
  temperature: (x: number, y: number, z: number) => number;
  axisFlux: number;
  tInf: (x: number, y: number, z: number) => number;
}

interface Mode {
  lambda: number;
  value: (s: number) => number;
  slope: (s: number) => number;
  norm: number;
}

interface Term3D {
  modeA: Mode;
  modeB: Mode;
  coeff: number;
  gamma: number;
  phi: (eta: number) => number;
  dphi: (eta: number) => number;
}

interface BuiltSubproblem {
  face: FaceId;
  axis: Axis;
  terms: Term3D[];
  modesS: Mode[];
  modesT: Mode[];
  span: number;
  activeHigh: boolean;
  far: Homogeneous;
  k: number;
  info: SubproblemInfo3D;
}

const FACES: FaceId[] = ['left', 'right', 'bottom', 'top', 'back', 'front'];

/** Default series modes in each direction. Matches the 2-D default term count. */
export const DEFAULT_MODES_3D = 40;
/** Upper end of the mode slider, so a student can raise the count past the default. */
export const MAX_MODES_3D = 60;

function axisOf(face: FaceId): Axis {
  if (face === 'left' || face === 'right') return 'x';
  if (face === 'bottom' || face === 'top') return 'y';
  return 'z';
}

function homogeneousOf(bc: BoundaryCondition): Homogeneous {
  if (bc.type === 'temperature') return { kind: 'dirichlet' };
  if (bc.type === 'convection') return { kind: 'robin', h: bc.h };
  return { kind: 'neumann' };
}

function formatResidual(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 100000) return value.toExponential(3);
  const digits = abs >= 100 ? 2 : 4;
  const text = value.toFixed(digits);
  return text.includes('.') ? text.replace(/\.?0+$/, '') : text;
}

function signedResidual(value: number): string {
  const text = formatResidual(Math.abs(value));
  if (text === '0') return '+ 0';
  return value < 0 ? `− ${text}` : `+ ${text}`;
}

export function boundary3(problem: Problem, face: FaceId): BoundaryCondition {
  if (face === 'left') return problem.left;
  if (face === 'right') return problem.right;
  if (face === 'bottom') return problem.bottom ?? { type: 'insulated' };
  if (face === 'top') return problem.top ?? { type: 'insulated' };
  if (face === 'back') return problem.back ?? { type: 'insulated' };
  return problem.front ?? { type: 'insulated' };
}

function spanOf(problem: Problem, axis: Axis): number {
  if (axis === 'x') return problem.L;
  if (axis === 'y') return problem.H ?? 0;
  return problem.W ?? 0;
}

function lowFaceOf(axis: Axis): FaceId {
  if (axis === 'x') return 'left';
  if (axis === 'y') return 'bottom';
  return 'back';
}

function highFaceOf(axis: Axis): FaceId {
  if (axis === 'x') return 'right';
  if (axis === 'y') return 'top';
  return 'front';
}

function validate3D(problem: Problem): string | null {
  if (!(problem.L > 0) || !Number.isFinite(problem.L)) return 'Length L has to be a positive length.';
  const H = problem.H ?? 0;
  const W = problem.W ?? 0;
  if (!(H > 0) || !Number.isFinite(H)) return 'Height H has to be a positive length.';
  if (!(W > 0) || !Number.isFinite(W)) return 'Depth W has to be a positive length.';
  if (!(problem.k > 0) || !Number.isFinite(problem.k)) return 'Conductivity k has to be positive.';
  if (!Number.isFinite(problem.eGen)) return 'Volumetric generation has to be a finite number.';
  for (const face of FACES) {
    const bc = boundary3(problem, face);
    if (bc.type === 'convection' && !(bc.h > 0)) {
      return 'A convection coefficient h has to be positive. h = 0 is insulation, not convection.';
    }
    if (bc.type === 'flux' && (!(bc.q >= 0) || !Number.isFinite(bc.q))) {
      return 'Enter the heat-flux magnitude as a positive number. The into-wall / out-of-wall control sets the sign.';
    }
    if (bc.type === 'temperature' && !Number.isFinite(bc.T)) return 'A specified temperature has to be finite.';
    if (bc.type === 'convection' && !Number.isFinite(bc.Tinf)) return 'A fluid temperature has to be finite.';
  }
  return null;
}

/** Particular solution that cancels uniform generation. Independent of y and z. */
export function particularTemperature3(problem: Problem, x: number): number {
  return -(problem.eGen / (2 * problem.k)) * x * x;
}

export function globalBalance3D(problem: Problem): Balance3D | null {
  const H = problem.H ?? 0;
  const W = problem.W ?? 0;
  const qx0 = specifiedQx('left', problem.left);
  const qxL = specifiedQx('right', problem.right);
  const qy0 = specifiedQx('bottom', boundary3(problem, 'bottom'));
  const qyH = specifiedQx('top', boundary3(problem, 'top'));
  const qz0 = specifiedQx('back', boundary3(problem, 'back'));
  const qzW = specifiedQx('front', boundary3(problem, 'front'));
  if (qx0 === null || qxL === null || qy0 === null || qyH === null || qz0 === null || qzW === null) return null;
  const generation = problem.eGen * problem.L * H * W;
  const residual =
    H * W * (qx0 - qxL) + problem.L * W * (qy0 - qyH) + problem.L * H * (qz0 - qzW) + generation;
  const scale = Math.max(1, Math.abs(generation), Math.abs(H * W * qx0), Math.abs(problem.L * W * qy0), Math.abs(problem.L * H * qz0));
  return {
    tex: 'H W\\left[\\dot{q}_x(0)-\\dot{q}_x(L)\\right] + L W\\left[\\dot{q}_y(0)-\\dot{q}_y(H)\\right] + L H\\left[\\dot{q}_z(0)-\\dot{q}_z(W)\\right] + \\dot{e}_{\\text{gen}} L H W',
    residual,
    readout: `${formatResidual(H * W)}[${formatResidual(qx0)} − ${formatResidual(qxL)}] + ${formatResidual(problem.L * W)}[${formatResidual(qy0)} − ${formatResidual(qyH)}] + ${formatResidual(problem.L * H)}[${formatResidual(qz0)} − ${formatResidual(qzW)}] + ${formatResidual(generation)} = ${formatResidual(residual)} W`,
    note:
      Math.abs(residual) <= 1e-7 * scale
        ? 'The residual is the heat rate left over after the face fluxes and generation are added. It is zero, so the imposed fluxes can coexist in steady state.'
        : 'The residual is the heat rate left over after the face fluxes and generation are added. It is not zero, so these flux conditions contradict steady state.',
  };
}

function allFlux(problem: Problem): boolean {
  return FACES.every((face) => isNeumann(boundary3(problem, face)));
}

function simpson(fn: (s: number) => number, length: number, intervals: number): number {
  const n = intervals % 2 === 0 ? intervals : intervals + 1;
  const ds = length / n;
  let sum = fn(0) + fn(length);
  for (let i = 1; i < n; i++) sum += fn(i * ds) * (i % 2 === 0 ? 2 : 4);
  return (sum * ds) / 3;
}

function sinhOverSinh(a: number, b: number): number {
  if (!(b > 0)) return 0;
  if (b < 20 && Math.abs(a) < 20) return Math.sinh(a) / Math.sinh(b);
  const sign = a < 0 ? -1 : 1;
  const aa = Math.abs(a);
  return (sign * Math.exp(aa - b) * (1 - Math.exp(-2 * aa))) / (1 - Math.exp(-2 * b));
}

function coshOverSinh(a: number, b: number): number {
  if (!(b > 0)) return 0;
  if (b < 20 && Math.abs(a) < 20) return Math.cosh(a) / Math.sinh(b);
  const aa = Math.abs(a);
  return (Math.exp(aa - b) * (1 + Math.exp(-2 * aa))) / (1 - Math.exp(-2 * b));
}

function coshOverCosh(a: number, b: number): number {
  if (b < 20 && Math.abs(a) < 20) return Math.cosh(a) / Math.cosh(b);
  const aa = Math.abs(a);
  const bb = Math.abs(b);
  return (Math.exp(aa - bb) * (1 + Math.exp(-2 * aa))) / (1 + Math.exp(-2 * bb));
}

function sinhOverCosh(a: number, b: number): number {
  if (b < 20 && Math.abs(a) < 20) return Math.sinh(a) / Math.cosh(b);
  const sign = a < 0 ? -1 : 1;
  const aa = Math.abs(a);
  return (sign * Math.exp(aa - b) * (1 - Math.exp(-2 * aa))) / (1 + Math.exp(-2 * b));
}

function lowShape(lambda: number, h: number, k: number, s: number): { value: number; slope: number } {
  if (lambda === 0) return { value: 1, slope: 0 };
  const scale = Math.max(1, k * lambda);
  const value = (k * lambda * Math.cos(lambda * s) + h * Math.sin(lambda * s)) / scale;
  const slope = (-k * lambda * lambda * Math.sin(lambda * s) + h * lambda * Math.cos(lambda * s)) / scale;
  return { value, slope };
}

function eigenResidual(lambda: number, length: number, low: Homogeneous, high: Homogeneous, k: number): number {
  let value: number;
  let slope: number;
  if (low.kind === 'dirichlet') {
    value = Math.sin(lambda * length);
    slope = lambda * Math.cos(lambda * length);
  } else if (low.kind === 'neumann') {
    value = Math.cos(lambda * length);
    slope = -lambda * Math.sin(lambda * length);
  } else {
    const shape = lowShape(lambda, low.h, k, length);
    value = shape.value;
    slope = shape.slope;
  }
  if (high.kind === 'dirichlet') return value;
  if (high.kind === 'neumann') return slope;
  return k * slope + high.h * value;
}

function rawEigen(lambda: number, low: Homogeneous, k: number, s: number): { value: number; slope: number } {
  if (low.kind === 'dirichlet') {
    return { value: Math.sin(lambda * s), slope: lambda * Math.cos(lambda * s) };
  }
  if (low.kind === 'neumann') {
    return { value: Math.cos(lambda * s), slope: -lambda * Math.sin(lambda * s) };
  }
  return lowShape(lambda, low.h, k, s);
}

function hasZeroEigenvalue(low: Homogeneous, high: Homogeneous): boolean {
  return low.kind === 'neumann' && high.kind === 'neumann';
}

function findEigenvalues(length: number, low: Homogeneous, high: Homogeneous, count: number, k: number): number[] {
  const roots: number[] = [];
  if (hasZeroEigenvalue(low, high)) roots.push(0);
  const step = 0.35 / length;
  const limit = ((count + 8) * Math.PI) / length + 2 / length;
  let previousLambda = step;
  let previous = eigenResidual(previousLambda, length, low, high, k);
  for (let lambda = previousLambda + step; lambda <= limit && roots.length < count + (roots[0] === 0 ? 1 : 0); lambda += step) {
    const current = eigenResidual(lambda, length, low, high, k);
    if (previous === 0 || previous * current < 0) {
      let lo = previousLambda;
      let hi = lambda;
      let fLo = previous;
      for (let iter = 0; iter < 70; iter++) {
        const mid = 0.5 * (lo + hi);
        const fMid = eigenResidual(mid, length, low, high, k);
        if (fLo * fMid <= 0) hi = mid;
        else {
          lo = mid;
          fLo = fMid;
        }
      }
      const root = 0.5 * (lo + hi);
      if (roots.every((item) => Math.abs(item - root) > 1e-6 / length)) roots.push(root);
    }
    previousLambda = lambda;
    previous = current;
  }
  return roots.slice(0, count + (hasZeroEigenvalue(low, high) ? 1 : 0));
}

function buildModes(length: number, low: Homogeneous, high: Homogeneous, count: number, k: number): Mode[] {
  const lambdas = findEigenvalues(length, low, high, count, k);
  return lambdas.map((lambda) => {
    if (lambda === 0) {
      return { lambda: 0, value: () => 1, slope: () => 0, norm: length };
    }
    const value = (s: number) => rawEigen(lambda, low, k, s).value;
    const slope = (s: number) => rawEigen(lambda, low, k, s).slope;
    const norm = simpson((s) => {
      const sample = value(s);
      return sample * sample;
    }, length, 400);
    return { lambda, value, slope, norm: norm > 0 ? norm : length / 2 };
  });
}

function familyName(low: Homogeneous, high: Homogeneous, span: string): string {
  if (low.kind === 'neumann' && high.kind === 'neumann') {
    return `cosine family on the ${span} span, including λ = 0`;
  }
  if (low.kind === 'dirichlet' && high.kind === 'dirichlet') {
    return `sine family λ_n = nπ/${span}`;
  }
  if ((low.kind === 'dirichlet' && high.kind === 'neumann') || (low.kind === 'neumann' && high.kind === 'dirichlet')) {
    return `quarter-wave family λ_n = (n − 1/2)π/${span}`;
  }
  return `transcendental roots on the ${span} span, from convection at one or both ends`;
}

function transverse(lambda: number, span: number, eta: number, activeHigh: boolean, far: Homogeneous, k: number): { phi: number; dphi: number } {
  if (activeHigh) return transverseHigh(lambda, span, eta, far, k);
  const mirrored = transverseHigh(lambda, span, span - eta, far, k);
  return { phi: mirrored.phi, dphi: -mirrored.dphi };
}

function transverseHigh(lambda: number, span: number, eta: number, far: Homogeneous, k: number): { phi: number; dphi: number } {
  if (lambda === 0) {
    if (far.kind === 'dirichlet') return { phi: eta / span, dphi: 1 / span };
    if (far.kind === 'neumann') return { phi: 1, dphi: 0 };
    const denom = k + far.h * span;
    return { phi: (k + far.h * eta) / denom, dphi: far.h / denom };
  }
  const arg = lambda * span;
  if (far.kind === 'dirichlet') {
    return { phi: sinhOverSinh(lambda * eta, arg), dphi: lambda * coshOverSinh(lambda * eta, arg) };
  }
  if (far.kind === 'neumann') {
    return { phi: coshOverCosh(lambda * eta, arg), dphi: lambda * sinhOverCosh(lambda * eta, arg) };
  }
  const ratio = far.h / (k * lambda);
  if (arg < 20) {
    const den = Math.cosh(arg) + ratio * Math.sinh(arg);
    const c = Math.cosh(lambda * eta);
    const s = Math.sinh(lambda * eta);
    return { phi: (c + ratio * s) / den, dphi: (lambda * (s + ratio * c)) / den };
  }
  const den = 0.5 * (1 + Math.exp(-2 * arg)) + ratio * 0.5 * (1 - Math.exp(-2 * arg));
  const lead = Math.exp(lambda * (eta - span));
  const c = 0.5 * (1 + Math.exp(-2 * lambda * eta));
  const s = 0.5 * (1 - Math.exp(-2 * lambda * eta));
  return { phi: (lead * (c + ratio * s)) / den, dphi: (lead * lambda * (s + ratio * c)) / den };
}

function facePoint(face: FaceId, problem: Problem, s: number, t: number): { x: number; y: number; z: number } {
  const H = problem.H ?? 0;
  const W = problem.W ?? 0;
  if (face === 'left') return { x: 0, y: s, z: t };
  if (face === 'right') return { x: problem.L, y: s, z: t };
  if (face === 'bottom') return { x: s, y: 0, z: t };
  if (face === 'top') return { x: s, y: H, z: t };
  if (face === 'back') return { x: s, y: t, z: 0 };
  return { x: s, y: t, z: W };
}

function faceSpans(face: FaceId, problem: Problem): { s: number; t: number; axisS: Axis; axisT: Axis } {
  if (face === 'left' || face === 'right') return { s: problem.H ?? 0, t: problem.W ?? 0, axisS: 'y', axisT: 'z' };
  if (face === 'bottom' || face === 'top') return { s: problem.L, t: problem.W ?? 0, axisS: 'x', axisT: 'z' };
  return { s: problem.L, t: problem.H ?? 0, axisS: 'x', axisT: 'y' };
}

function transformedFaces(problem: Problem): { faces: Record<FaceId, FaceModel>; changed: string[] } {
  const e = problem.eGen;
  const { k, L } = problem;
  const changed: string[] = [];
  const faces = {} as Record<FaceId, FaceModel>;

  const plain = (face: FaceId, bc: BoundaryCondition): FaceModel => {
    if (bc.type === 'temperature') {
      return { face, bc, temperature: () => bc.T, axisFlux: 0, tInf: () => 0 };
    }
    if (bc.type === 'convection') {
      return { face, bc, temperature: () => 0, axisFlux: 0, tInf: () => bc.Tinf };
    }
    const flux = specifiedQx(face, bc) ?? 0;
    return { face, bc, temperature: () => 0, axisFlux: flux, tInf: () => 0 };
  };

  for (const face of FACES) faces[face] = plain(face, boundary3(problem, face));
  if (e === 0) return { faces, changed };

  changed.push('x = 0: T_p(0) = 0 and dT_p/dx = 0, so the left face condition is unchanged.');

  const right = boundary3(problem, 'right');
  if (right.type === 'temperature') {
    const shifted = right.T - particularTemperature3(problem, L);
    faces.right = { ...faces.right, temperature: () => shifted };
    changed.push(`x = L: T(L, y, z) = T_2 becomes θ(L, y, z) = T_2 − T_p(L) = T_2 + ė_gen L²/(2k) = ${formatResidual(shifted)} °C.`);
  } else if (right.type === 'convection') {
    const shift = e * L / right.h + (e * L * L) / (2 * k);
    faces.right = { ...faces.right, tInf: () => right.Tinf + shift };
    changed.push(`x = L: the convection condition on θ uses the shifted fluid temperature T_∞2 + ė_gen L/h_2 + ė_gen L²/(2k) = ${formatResidual(right.Tinf + shift)} °C.`);
  } else {
    const qx = (specifiedQx('right', right) ?? 0) - e * L;
    faces.right = { ...faces.right, axisFlux: qx };
    changed.push(`x = L: −k ∂θ/∂x = q̇_x(L) − ė_gen L, so the +x flux that θ must carry is ${formatResidual(qx)} W/m².`);
  }

  for (const face of ['bottom', 'top', 'back', 'front'] as FaceId[]) {
    const bc = boundary3(problem, face);
    const station = face === 'bottom' ? 'y = 0' : face === 'top' ? 'y = H' : face === 'back' ? 'z = 0' : 'z = W';
    if (bc.type === 'temperature') {
      faces[face] = {
        ...faces[face],
        temperature: (x) => bc.T - particularTemperature3(problem, x),
      };
      changed.push(`${station}: the specified temperature becomes θ = T_s − T_p(x) = T_s + ė_gen x²/(2k), which varies with x on the face.`);
    } else if (bc.type === 'convection') {
      faces[face] = {
        ...faces[face],
        tInf: (x) => bc.Tinf - particularTemperature3(problem, x),
      };
      changed.push(`${station}: convection on θ uses T_∞ − T_p(x) = T_∞ + ė_gen x²/(2k). The heat-transfer coefficient is unchanged.`);
    } else {
      const normal = face === 'bottom' || face === 'top' ? 'y' : 'z';
      changed.push(`${station}: ∂T_p/∂${normal} = 0, so this flux, insulation, or symmetry condition is unchanged.`);
    }
  }

  return { faces, changed };
}

function nonhomogeneous(face: FaceModel, problem: Problem): boolean {
  const spans = faceSpans(face.face, problem);
  const samples: [number, number][] = [
    [0, 0],
    [0.5 * spans.s, 0.5 * spans.t],
    [spans.s, spans.t],
    [0.25 * spans.s, 0.75 * spans.t],
  ];
  if (face.bc.type === 'temperature') {
    return samples.some(([s, t]) => {
      const p = facePoint(face.face, problem, s, t);
      return Math.abs(face.temperature(p.x, p.y, p.z)) > 1e-10;
    });
  }
  if (face.bc.type === 'convection') {
    return samples.some(([s, t]) => {
      const p = facePoint(face.face, problem, s, t);
      return Math.abs(face.tInf(p.x, p.y, p.z)) > 1e-10;
    });
  }
  return Math.abs(face.axisFlux) > 1e-12;
}

function datumText(face: FaceModel): string {
  if (face.bc.type === 'temperature') return 'specified temperature on this face, with the other five faces homogeneous';
  if (face.bc.type === 'convection') return 'convection to the fluid temperature on this face, with the other five faces homogeneous';
  return 'specified heat flux on this face, with the other five faces homogeneous';
}

interface FaceDatum {
  sample: (s: number, t: number) => number;
  flatS: boolean;
  flatT: boolean;
  separable: boolean;
  base: number;
  refS: number;
  refT: number;
}

function describeDatum(
  face: FaceModel,
  problem: Problem,
  sampler: (x: number, y: number, z: number) => number,
): FaceDatum {
  const spans = faceSpans(face.face, problem);
  const sample = (s: number, t: number) => {
    const p = facePoint(face.face, problem, s, t);
    return sampler(p.x, p.y, p.z);
  };
  const refS = 0.37 * spans.s;
  const refT = 0.41 * spans.t;
  const base = sample(refS, refT);
  let scale = Math.max(1, Math.abs(base));
  let flatS = true;
  let flatT = true;
  const probes = [0.13, 0.29, 0.47, 0.68, 0.86];
  for (const fs of probes) {
    for (const ft of probes) {
      const s = fs * spans.s;
      const t = ft * spans.t;
      const value = sample(s, t);
      scale = Math.max(scale, Math.abs(value));
      if (Math.abs(value - sample(refS, t)) > 1e-8 * scale) flatS = false;
      if (Math.abs(value - sample(s, refT)) > 1e-8 * scale) flatT = false;
    }
  }
  let separable = Math.abs(base) > 1e-10;
  if (separable) {
    for (const fs of probes) {
      for (const ft of probes) {
        const s = fs * spans.s;
        const t = ft * spans.t;
        const product = sample(s, refT) * sample(refS, t);
        if (Math.abs(sample(s, t) * base - product) > 1e-8 * scale * scale) separable = false;
      }
    }
  }
  return { sample, flatS, flatT, separable, base, refS, refT };
}

function projectModes(datum: FaceDatum, spans: { s: number; t: number }, modesS: Mode[], modesT: Mode[]): number[][] {
  const intervals = 240;
  const project = (mode: Mode, length: number, fn: (coord: number) => number) =>
    simpson((coord) => fn(coord) * mode.value(coord), length, intervals) / mode.norm;

  if (datum.flatT || datum.flatS || datum.separable) {
    const alongS = datum.flatS
      ? modesS.map((mode) => project(mode, spans.s, () => 1))
      : modesS.map((mode) => project(mode, spans.s, (s) => datum.sample(s, datum.refT)));
    const alongT = datum.flatT
      ? modesT.map((mode) => project(mode, spans.t, () => 1))
      : modesT.map((mode) => project(mode, spans.t, (t) => datum.sample(datum.refS, t)));
    const amplitude = datum.flatS && datum.flatT ? datum.sample(datum.refS, datum.refT) : 1;
    const scale = datum.flatS || datum.flatT ? 1 : datum.base;
    return alongS.map((sProj) => alongT.map((tProj) => (amplitude * sProj * tProj) / scale));
  }

  const gridIntervals = 96;
  const nS = gridIntervals;
  const nT = gridIntervals;
  const ds = spans.s / nS;
  const dt = spans.t / nT;
  const weight = (index: number, last: number) => (index === 0 || index === last ? 1 : index % 2 === 0 ? 2 : 4);
  const valuesS = modesS.map((mode) => {
    const row = new Float64Array(nS + 1);
    for (let i = 0; i <= nS; i++) row[i] = mode.value(i * ds);
    return row;
  });
  const valuesT = modesT.map((mode) => {
    const row = new Float64Array(nT + 1);
    for (let j = 0; j <= nT; j++) row[j] = mode.value(j * dt);
    return row;
  });
  const data = Array.from({ length: nT + 1 }, (_, j) => {
    const row = new Float64Array(nS + 1);
    for (let i = 0; i <= nS; i++) row[i] = datum.sample(i * ds, j * dt);
    return row;
  });
  return modesS.map((modeS, iS) =>
    modesT.map((modeT, iT) => {
      let sum = 0;
      for (let j = 0; j <= nT; j++) {
        const wt = weight(j, nT) * valuesT[iT][j];
        let inner = 0;
        for (let i = 0; i <= nS; i++) inner += weight(i, nS) * data[j][i] * valuesS[iS][i];
        sum += wt * inner;
      }
      return ((sum * ds * dt) / 9) / (modeS.norm * modeT.norm);
    }),
  );
}

function faceSampler(face: FaceModel, lowFace: boolean): (x: number, y: number, z: number) => number {
  if (face.bc.type === 'temperature') return face.temperature;
  if (face.bc.type === 'convection') {
    const h = face.bc.h;
    const sign = lowFace ? 1 : -1;
    return (x, y, z) => sign * h * face.tInf(x, y, z);
  }
  return () => face.axisFlux;
}

function coefficientFromProjection(
  face: FaceModel,
  projection: number,
  phiActive: number,
  dphiActive: number,
  k: number,
  lowFace: boolean,
): number {
  if (face.bc.type === 'temperature') {
    if (Math.abs(phiActive) < 1e-14) return 0;
    return projection / phiActive;
  }
  if (face.bc.type === 'convection') {
    const h = face.bc.h;
    const operator = lowFace ? -k * dphiActive + h * phiActive : -k * dphiActive - h * phiActive;
    if (Math.abs(operator) < 1e-14) return 0;
    return projection / operator;
  }
  const slopeOperator = -k * dphiActive;
  if (Math.abs(slopeOperator) < 1e-14) return 0;
  return projection / slopeOperator;
}

function buildSubproblem(face: FaceId, faces: Record<FaceId, FaceModel>, problem: Problem, nTerms: number): BuiltSubproblem {
  const axis = axisOf(face);
  const spans = faceSpans(face, problem);
  const lowS = homogeneousOf(faces[lowFaceOf(spans.axisS)].bc);
  const highS = homogeneousOf(faces[highFaceOf(spans.axisS)].bc);
  const lowT = homogeneousOf(faces[lowFaceOf(spans.axisT)].bc);
  const highT = homogeneousOf(faces[highFaceOf(spans.axisT)].bc);
  const modesS = buildModes(spans.s, lowS, highS, nTerms, problem.k);
  const modesT = buildModes(spans.t, lowT, highT, nTerms, problem.k);
  const activeHigh = face === 'right' || face === 'top' || face === 'front';
  const transverseSpan = spanOf(problem, axis);
  const farFace = activeHigh ? lowFaceOf(axis) : highFaceOf(axis);
  const far = homogeneousOf(faces[farFace].bc);
  const activeAt = activeHigh ? transverseSpan : 0;
  const spanLabel = (item: Axis) => (item === 'x' ? 'L' : item === 'y' ? 'H' : 'W');

  const sampler = faceSampler(faces[face], !activeHigh);
  const datum = describeDatum(faces[face], problem, sampler);
  const projections = projectModes(datum, spans, modesS, modesT);
  const terms: Term3D[] = [];
  for (let iA = 0; iA < modesS.length; iA++) {
    const modeA = modesS[iA];
    for (let iB = 0; iB < modesT.length; iB++) {
      const modeB = modesT[iB];
      const gamma = Math.hypot(modeA.lambda, modeB.lambda);
      const end = transverse(gamma, transverseSpan, activeAt, activeHigh, far, problem.k);
      const coeff = coefficientFromProjection(faces[face], projections[iA][iB], end.phi, end.dphi, problem.k, !activeHigh);
      terms.push({
        modeA,
        modeB,
        coeff,
        gamma,
        phi: (eta: number) => transverse(gamma, transverseSpan, eta, activeHigh, far, problem.k).phi,
        dphi: (eta: number) => transverse(gamma, transverseSpan, eta, activeHigh, far, problem.k).dphi,
      });
    }
  }

  return {
    face,
    axis,
    terms,
    modesS,
    modesT,
    span: transverseSpan,
    activeHigh,
    far,
    k: problem.k,
    info: {
      face,
      datum: datumText(faces[face]),
      hyperbolicAxis: axis,
      eigenvalueFamily: `${familyName(lowS, highS, spanLabel(spans.axisS))} in ${spans.axisS}, and ${familyName(lowT, highT, spanLabel(spans.axisT))} in ${spans.axisT}`,
    },
  };
}

function sampleAxes(sub: BuiltSubproblem, x: number, y: number, z: number): { s: number; t: number; eta: number } {
  if (sub.axis === 'x') return { s: y, t: z, eta: x };
  if (sub.axis === 'y') return { s: x, t: z, eta: y };
  return { s: x, t: y, eta: z };
}

function evalSubproblem(sub: BuiltSubproblem, x: number, y: number, z: number): { T: number; dTdx: number; dTdy: number; dTdz: number } {
  let T = 0;
  let dTdx = 0;
  let dTdy = 0;
  let dTdz = 0;
  const at = sampleAxes(sub, x, y, z);
  for (const term of sub.terms) {
    if (Math.abs(term.coeff) < 1e-16) continue;
    const A = term.modeA.value(at.s);
    const dA = term.modeA.slope(at.s);
    const B = term.modeB.value(at.t);
    const dB = term.modeB.slope(at.t);
    const phi = term.phi(at.eta);
    const dphi = term.dphi(at.eta);
    const base = term.coeff * A * B;
    T += base * phi;
    const dS = term.coeff * dA * B * phi;
    const dTcoord = term.coeff * A * dB * phi;
    const dEta = base * dphi;
    if (sub.axis === 'x') {
      dTdx += dEta;
      dTdy += dS;
      dTdz += dTcoord;
    } else if (sub.axis === 'y') {
      dTdx += dS;
      dTdy += dEta;
      dTdz += dTcoord;
    } else {
      dTdx += dS;
      dTdy += dTcoord;
      dTdz += dEta;
    }
  }
  return { T, dTdx, dTdy, dTdz };
}

function neumannField(problem: Problem, reference: number): Field3D {
  const H = problem.H ?? 0;
  const W = problem.W ?? 0;
  const qx0 = specifiedQx('left', problem.left) ?? 0;
  const qxL = specifiedQx('right', problem.right) ?? 0;
  const qy0 = specifiedQx('bottom', boundary3(problem, 'bottom')) ?? 0;
  const qyH = specifiedQx('top', boundary3(problem, 'top')) ?? 0;
  const qz0 = specifiedQx('back', boundary3(problem, 'back')) ?? 0;
  const qzW = specifiedQx('front', boundary3(problem, 'front')) ?? 0;
  const a = (qx0 - qxL) / (2 * problem.k * problem.L);
  const b = (qy0 - qyH) / (2 * problem.k * H);
  const c = (qz0 - qzW) / (2 * problem.k * W);
  const d = -qx0 / problem.k;
  const e = -qy0 / problem.k;
  const f = -qz0 / problem.k;
  const T = (x: number, y: number, z: number) => a * x * x + b * y * y + c * z * z + d * x + e * y + f * z + reference;
  const dTdx = (x: number) => 2 * a * x + d;
  const dTdy = (_x: number, y: number) => 2 * b * y + e;
  const dTdz = (_x: number, _y: number, z: number) => 2 * c * z + f;
  return {
    T,
    dTdx,
    dTdy,
    dTdz,
    qx: (x) => -problem.k * dTdx(x),
    qy: (_x, y) => -problem.k * dTdy(0, y),
    qz: (_x, _y, z) => -problem.k * dTdz(0, 0, z),
  };
}

const ADJACENT: [FaceId, FaceId][] = [
  ['left', 'bottom'],
  ['left', 'top'],
  ['left', 'back'],
  ['left', 'front'],
  ['right', 'bottom'],
  ['right', 'top'],
  ['right', 'back'],
  ['right', 'front'],
  ['bottom', 'back'],
  ['bottom', 'front'],
  ['top', 'back'],
  ['top', 'front'],
];

function cornerNotes(problem: Problem): string[] {
  const notes: string[] = [];
  for (const [a, b] of ADJACENT) {
    const bcA = boundary3(problem, a);
    const bcB = boundary3(problem, b);
    if (bcA.type === 'temperature' && bcB.type === 'temperature' && Math.abs(bcA.T - bcB.T) > 1e-9) {
      const average = 0.5 * (bcA.T + bcB.T);
      notes.push(
        `The ${a} face is held at ${formatResidual(bcA.T)} °C and the ${b} face at ${formatResidual(bcB.T)} °C. Those two specified temperatures disagree along the edge they share. The double Fourier series converges to the average, ${formatResidual(average)} °C, on that edge, away from the corners where a third face meets it.`,
      );
    }
  }
  return notes;
}

function seriesField(problem: Problem, subproblems: BuiltSubproblem[]): Field3D {
  const theta = (x: number, y: number, z: number) => {
    let T = 0;
    let dTdx = 0;
    let dTdy = 0;
    let dTdz = 0;
    for (const sub of subproblems) {
      const sample = evalSubproblem(sub, x, y, z);
      T += sample.T;
      dTdx += sample.dTdx;
      dTdy += sample.dTdy;
      dTdz += sample.dTdz;
    }
    return { T, dTdx, dTdy, dTdz };
  };
  const dTp = (x: number) => -(problem.eGen / problem.k) * x;
  return {
    T: (x, y, z) => theta(x, y, z).T + particularTemperature3(problem, x),
    dTdx: (x, y, z) => theta(x, y, z).dTdx + dTp(x),
    dTdy: (x, y, z) => theta(x, y, z).dTdy,
    dTdz: (x, y, z) => theta(x, y, z).dTdz,
    qx: (x, y, z) => -problem.k * (theta(x, y, z).dTdx + dTp(x)),
    qy: (x, y, z) => -problem.k * theta(x, y, z).dTdy,
    qz: (x, y, z) => -problem.k * theta(x, y, z).dTdz,
  };
}

function zeroField(): Field3D {
  return { T: () => 0, dTdx: () => 0, dTdy: () => 0, dTdz: () => 0, qx: () => 0, qy: () => 0, qz: () => 0 };
}

function liftParticular(problem: Problem): Field3D {
  if (problem.eGen === 0) return zeroField();
  return {
    T: (x) => particularTemperature3(problem, x),
    dTdx: (x) => -(problem.eGen / problem.k) * x,
    dTdy: () => 0,
    dTdz: () => 0,
    qx: (x) => problem.eGen * x,
    qy: () => 0,
    qz: () => 0,
  };
}

interface QuadRule {
  nodes: number[];
  weights: number[];
}

function quadrature(a: number, b: number, intervals: number): QuadRule {
  const n = intervals % 2 === 0 ? intervals : intervals + 1;
  const ds = (b - a) / n;
  const nodes: number[] = [];
  const weights: number[] = [];
  for (let i = 0; i <= n; i++) {
    nodes.push(a + i * ds);
    const simpsonWeight = i === 0 || i === n ? 1 : i % 2 === 0 ? 2 : 4;
    weights.push((simpsonWeight * ds) / 3);
  }
  return { nodes, weights };
}

function integrateRule(grid: Float64Array, u: QuadRule, v: QuadRule): number {
  let sum = 0;
  let index = 0;
  for (let j = 0; j < v.nodes.length; j++) {
    for (let i = 0; i < u.nodes.length; i++) {
      sum += grid[index] * u.weights[i] * v.weights[j];
      index += 1;
    }
  }
  return sum;
}

function pointOnFace(fixedAxis: Axis, fixedValue: number, uAxis: Axis, u: number, vAxis: Axis, v: number): { x: number; y: number; z: number } {
  const point = { x: 0, y: 0, z: 0 };
  point[fixedAxis] = fixedValue;
  point[uAxis] = u;
  point[vAxis] = v;
  return point;
}

type AxisFollow = 'const' | 'u' | 'v' | 'mixed';

function follow(values: Float64Array, nu: number, nv: number): AxisFollow {
  let variesU = false;
  let variesV = false;
  for (let iv = 0; iv < nv; iv++) {
    for (let iu = 0; iu < nu; iu++) {
      if (Math.abs(values[iv * nu + iu] - values[iv * nu]) > 1e-12) variesU = true;
      if (Math.abs(values[iv * nu + iu] - values[iu]) > 1e-12) variesV = true;
    }
  }
  if (!variesU && !variesV) return 'const';
  if (variesU && !variesV) return 'u';
  if (!variesU && variesV) return 'v';
  return 'mixed';
}

function modeRows(modes: Mode[], coords: number[], slope: boolean): Float64Array[] {
  return modes.map((mode) => {
    const row = new Float64Array(coords.length);
    for (let i = 0; i < coords.length; i++) row[i] = slope ? mode.slope(coords[i]) : mode.value(coords[i]);
    return row;
  });
}

function addSubproblemDerivative(
  sub: BuiltSubproblem,
  want: Axis,
  fixedAxis: Axis,
  fixedValue: number,
  uAxis: Axis,
  uNodes: number[],
  vAxis: Axis,
  vNodes: number[],
  grid: Float64Array,
): void {
  const nu = uNodes.length;
  const nv = vNodes.length;
  const sCoord = new Float64Array(nu * nv);
  const tCoord = new Float64Array(nu * nv);
  const etaCoord = new Float64Array(nu * nv);
  for (let iv = 0; iv < nv; iv++) {
    for (let iu = 0; iu < nu; iu++) {
      const point = pointOnFace(fixedAxis, fixedValue, uAxis, uNodes[iu], vAxis, vNodes[iv]);
      const at = sampleAxes(sub, point.x, point.y, point.z);
      const index = iv * nu + iu;
      sCoord[index] = at.s;
      tCoord[index] = at.t;
      etaCoord[index] = at.eta;
    }
  }

  const sFollow = follow(sCoord, nu, nv);
  const tFollow = follow(tCoord, nu, nv);
  const etaFollow = follow(etaCoord, nu, nv);
  const sCoords = sFollow === 'v' ? vNodes.map((_, iv) => sCoord[iv * nu]) : sFollow === 'u' ? uNodes.map((_, iu) => sCoord[iu]) : [sCoord[0]];
  const tCoords = tFollow === 'v' ? vNodes.map((_, iv) => tCoord[iv * nu]) : tFollow === 'u' ? uNodes.map((_, iu) => tCoord[iu]) : [tCoord[0]];
  const etaCoords = etaFollow === 'v' ? vNodes.map((_, iv) => etaCoord[iv * nu]) : etaFollow === 'u' ? uNodes.map((_, iu) => etaCoord[iu]) : [etaCoord[0]];

  const alongHyperbolic = want === sub.axis;
  const alongS = want === (sub.axis === 'x' ? 'y' : 'x');
  const sRows = modeRows(sub.modesS, sCoords, alongS);
  const tRows = modeRows(sub.modesT, tCoords, !alongHyperbolic && !alongS);
  const nA = sub.modesS.length;
  const nB = sub.modesT.length;

  const hyp = (gamma: number, eta: number, slope: boolean) => {
    const sample = transverse(gamma, sub.span, eta, sub.activeHigh, sub.far, sub.k);
    return slope ? sample.dphi : sample.phi;
  };

  const hypRows = sub.terms.map((term) => {
    const row = new Float64Array(etaCoords.length);
    for (let i = 0; i < etaCoords.length; i++) row[i] = hyp(term.gamma, etaCoords[i], alongHyperbolic);
    return row;
  });

  const addFactored = (
    outerFollow: AxisFollow,
    outerRows: Float64Array[],
    innerFollow: AxisFollow,
    innerRows: Float64Array[],
    etaOnInner: boolean,
  ) => {
    const innerCount = innerFollow === 'v' ? nv : nu;
    const inner = Array.from({ length: outerRows.length }, () => new Float64Array(innerCount));
    let termIndex = 0;
    for (let iA = 0; iA < nA; iA++) {
      for (let iB = 0; iB < nB; iB++) {
        const term = sub.terms[termIndex];
        const hypRow = hypRows[termIndex];
        termIndex += 1;
        if (Math.abs(term.coeff) < 1e-16) continue;
        for (let innerIndex = 0; innerIndex < innerCount; innerIndex++) {
          const etaIndex = etaOnInner ? innerIndex : 0;
          inner[iA][innerIndex] += term.coeff * innerRows[iB][innerIndex] * hypRow[etaOnInner ? etaIndex : 0];
        }
      }
    }
    for (let iv = 0; iv < nv; iv++) {
      for (let iu = 0; iu < nu; iu++) {
        const outerIndex = outerFollow === 'v' ? iv : iu;
        const innerIndex = innerFollow === 'v' ? iv : iu;
        let sum = 0;
        for (let iA = 0; iA < nA; iA++) sum += outerRows[iA][outerIndex] * inner[iA][innerIndex];
        grid[iv * nu + iu] += sum;
      }
    }
  };

  if (etaFollow === 'const' && sFollow === 'u' && tFollow === 'v') {
    addFactored('u', sRows, 'v', tRows, false);
    return;
  }
  if (etaFollow === 'u' && sFollow === 'const' && tFollow === 'v') {
    // eta varies with u, so the inner sum has to carry eta. Swap roles: outer is t on v, inner is u.
    const inner = Array.from({ length: nB }, () => new Float64Array(nu));
    let termIndex = 0;
    for (let iA = 0; iA < nA; iA++) {
      const sFactor = sRows[iA][0];
      for (let iB = 0; iB < nB; iB++) {
        const term = sub.terms[termIndex];
        const hypRow = hypRows[termIndex];
        termIndex += 1;
        if (Math.abs(term.coeff) < 1e-16) continue;
        for (let iu = 0; iu < nu; iu++) inner[iB][iu] += term.coeff * sFactor * hypRow[iu];
      }
    }
    for (let iv = 0; iv < nv; iv++) {
      for (let iu = 0; iu < nu; iu++) {
        let sum = 0;
        for (let iB = 0; iB < nB; iB++) sum += tRows[iB][iv] * inner[iB][iu];
        grid[iv * nu + iu] += sum;
      }
    }
    return;
  }
  if (etaFollow === 'v' && sFollow === 'const' && tFollow === 'u') {
    const inner = Array.from({ length: nB }, () => new Float64Array(nv));
    let termIndex = 0;
    for (let iA = 0; iA < nA; iA++) {
      const sFactor = sRows[iA][0];
      for (let iB = 0; iB < nB; iB++) {
        const term = sub.terms[termIndex];
        const hypRow = hypRows[termIndex];
        termIndex += 1;
        if (Math.abs(term.coeff) < 1e-16) continue;
        for (let iv = 0; iv < nv; iv++) inner[iB][iv] += term.coeff * sFactor * hypRow[iv];
      }
    }
    for (let iv = 0; iv < nv; iv++) {
      for (let iu = 0; iu < nu; iu++) {
        let sum = 0;
        for (let iB = 0; iB < nB; iB++) sum += tRows[iB][iu] * inner[iB][iv];
        grid[iv * nu + iu] += sum;
      }
    }
    return;
  }
  if (etaFollow === 'u' && sFollow === 'v' && tFollow === 'const') {
    const inner = Array.from({ length: nA }, () => new Float64Array(nu));
    let termIndex = 0;
    for (let iA = 0; iA < nA; iA++) {
      for (let iB = 0; iB < nB; iB++) {
        const term = sub.terms[termIndex];
        const hypRow = hypRows[termIndex];
        const tFactor = tRows[iB][0];
        termIndex += 1;
        if (Math.abs(term.coeff) < 1e-16) continue;
        for (let iu = 0; iu < nu; iu++) inner[iA][iu] += term.coeff * tFactor * hypRow[iu];
      }
    }
    for (let iv = 0; iv < nv; iv++) {
      for (let iu = 0; iu < nu; iu++) {
        let sum = 0;
        for (let iA = 0; iA < nA; iA++) sum += sRows[iA][iv] * inner[iA][iu];
        grid[iv * nu + iu] += sum;
      }
    }
    return;
  }
  if (etaFollow === 'v' && sFollow === 'u' && tFollow === 'const') {
    const inner = Array.from({ length: nA }, () => new Float64Array(nv));
    let termIndex = 0;
    for (let iA = 0; iA < nA; iA++) {
      for (let iB = 0; iB < nB; iB++) {
        const term = sub.terms[termIndex];
        const hypRow = hypRows[termIndex];
        const tFactor = tRows[iB][0];
        termIndex += 1;
        if (Math.abs(term.coeff) < 1e-16) continue;
        for (let iv = 0; iv < nv; iv++) inner[iA][iv] += term.coeff * tFactor * hypRow[iv];
      }
    }
    for (let iv = 0; iv < nv; iv++) {
      for (let iu = 0; iu < nu; iu++) {
        let sum = 0;
        for (let iA = 0; iA < nA; iA++) sum += sRows[iA][iu] * inner[iA][iv];
        grid[iv * nu + iu] += sum;
      }
    }
    return;
  }

  for (let iv = 0; iv < nv; iv++) {
    for (let iu = 0; iu < nu; iu++) {
      let sum = 0;
      let termIndex = 0;
      const is = sFollow === 'v' ? iv : sFollow === 'u' ? iu : 0;
      const it = tFollow === 'v' ? iv : tFollow === 'u' ? iu : 0;
      const ie = etaFollow === 'v' ? iv : etaFollow === 'u' ? iu : 0;
      for (let iA = 0; iA < nA; iA++) {
        for (let iB = 0; iB < nB; iB++) {
          const term = sub.terms[termIndex];
          const hypValue = hypRows[termIndex][ie];
          termIndex += 1;
          if (Math.abs(term.coeff) < 1e-16) continue;
          sum += term.coeff * sRows[iA][is] * tRows[iB][it] * hypValue;
        }
      }
      grid[iv * nu + iu] += sum;
    }
  }
}

function faceFluxRate(
  problem: Problem,
  subs: BuiltSubproblem[],
  want: Axis,
  fixedAxis: Axis,
  fixedValue: number,
  uAxis: Axis,
  u: QuadRule,
  vAxis: Axis,
  v: QuadRule,
): number {
  const grid = new Float64Array(u.nodes.length * v.nodes.length);
  if (want === 'x' && problem.eGen !== 0) {
    let index = 0;
    for (const vv of v.nodes) {
      for (const uu of u.nodes) {
        const point = pointOnFace(fixedAxis, fixedValue, uAxis, uu, vAxis, vv);
        grid[index] = -(problem.eGen / problem.k) * point.x;
        index += 1;
      }
    }
  }
  for (const sub of subs) addSubproblemDerivative(sub, want, fixedAxis, fixedValue, uAxis, u.nodes, vAxis, v.nodes, grid);
  return -problem.k * integrateRule(grid, u, v);
}

function integratedBalance(problem: Problem, subproblems: BuiltSubproblem[], nTerms: number): Balance3D {
  const H = problem.H ?? 0;
  const W = problem.W ?? 0;
  const insetX = 0.06 * problem.L;
  const insetY = 0.06 * H;
  const insetZ = 0.06 * W;
  const intervals = Math.max(32, 3 * nTerms);
  const y0 = insetY;
  const y1 = H - insetY;
  const z0 = insetZ;
  const z1 = W - insetZ;
  const x0 = insetX;
  const x1 = problem.L - insetX;

  const ys = quadrature(y0, y1, intervals);
  const zs = quadrature(z0, z1, intervals);
  const xs = quadrature(x0, x1, intervals);
  const leftRate = faceFluxRate(problem, subproblems, 'x', 'x', x0, 'y', ys, 'z', zs);
  const rightRate = faceFluxRate(problem, subproblems, 'x', 'x', x1, 'y', ys, 'z', zs);
  const bottomRate = faceFluxRate(problem, subproblems, 'y', 'y', y0, 'x', xs, 'z', zs);
  const topRate = faceFluxRate(problem, subproblems, 'y', 'y', y1, 'x', xs, 'z', zs);
  const backRate = faceFluxRate(problem, subproblems, 'z', 'z', z0, 'x', xs, 'y', ys);
  const frontRate = faceFluxRate(problem, subproblems, 'z', 'z', z1, 'x', xs, 'y', ys);
  const generation = problem.eGen * (x1 - x0) * (y1 - y0) * (z1 - z0);
  const residual = leftRate - rightRate + bottomRate - topRate + backRate - frontRate + generation;
  const scale = Math.max(
    1,
    Math.abs(leftRate),
    Math.abs(rightRate),
    Math.abs(bottomRate),
    Math.abs(topRate),
    Math.abs(backRate),
    Math.abs(frontRate),
    Math.abs(generation),
  );
  const closed = Math.abs(residual) <= 2e-2 * scale;
  return {
    tex: '\\oint_A \\dot{q}_n\\, dA + \\dot{e}_{\\text{gen}} V',
    residual,
    readout: `${signedResidual(leftRate)} ${signedResidual(-rightRate)} ${signedResidual(bottomRate)} ${signedResidual(-topRate)} ${signedResidual(backRate)} ${signedResidual(-frontRate)} ${signedResidual(generation)} = ${formatResidual(residual)} W`,
    note: closed
      ? `The residual is the net heat rate left inside a box inset 6% from the faces, after adding the heat the series carries across that box and the generation inside it. It is ${formatResidual(residual)} W, small beside the heat rates on the box, so this series satisfies the steady energy balance. The box sits inside the block because a truncated series cannot represent the unbounded flux at an edge where two face temperatures disagree. A residual near zero means the interior heat rates close; it is the leftover of the balance, not a second temperature.`
      : `The residual is the net heat rate left inside a box inset 6% from the faces, after adding the heat the series carries across that box and the generation inside it. It is ${formatResidual(residual)} W, which is not small beside the heat rates on the box, so this series has not yet closed the steady energy balance.`,
  };
}

export function solve3D(problem: Problem, nTerms = DEFAULT_MODES_3D, referenceC2 = 0): Solution3D {
  const invalid = validate3D(problem);
  const empty = {
    nTerms,
    field: null,
    balance: null,
    particularTex: null,
    changedBoundaries: [] as string[],
    subproblems: [] as SubproblemInfo3D[],
    cornerNotes: [] as string[],
    allFlux: false,
  };
  if (invalid) return { status: 'invalid', message: invalid, ...empty };

  const balance = globalBalance3D(problem);
  const corners = cornerNotes(problem);
  const fluxOnly = allFlux(problem);

  if (fluxOnly && balance) {
    const H = problem.H ?? 0;
    const W = problem.W ?? 0;
    const scale = Math.max(1, Math.abs(problem.eGen * problem.L * H * W), 1);
    if (Math.abs(balance.residual) > 1e-7 * scale) {
      const closed = FACES.every((face) => {
        const bc = boundary3(problem, face);
        return bc.type === 'insulated' || bc.type === 'symmetry';
      });
      const message =
        closed && problem.eGen !== 0
          ? 'Every face is closed — insulated or a symmetry plane — while heat is still being generated. Energy has nowhere to leave, so no steady temperature field exists. The block would keep heating up.'
          : `Steady state needs the global balance H W[q̇_x(0) − q̇_x(L)] + L W[q̇_y(0) − q̇_y(H)] + L H[q̇_z(0) − q̇_z(W)] + ė_gen L H W = 0. These flux conditions leave ${formatResidual(balance.residual)} W, not zero, so they contradict each other. No steady T(x, y, z) can satisfy every face.`;
      return { status: 'nosolution', message, ...empty, balance, cornerNotes: corners, allFlux: true };
    }
    const message =
      problem.eGen === 0 &&
      FACES.every((face) => {
        const type = boundary3(problem, face).type;
        return type === 'insulated' || type === 'symmetry';
      })
        ? 'Every face is closed and nothing is generated, so every uniform temperature is a steady solution. The boundary conditions never say how hot the block is.'
        : 'Every face prescribes a heat flux, and those fluxes agree with the global balance, so steady solutions exist. They fix the heat flow and not the temperature level. Any constant added to T(x, y, z) is still a solution. A specified temperature or a convection fluid temperature is what would anchor it.';
    return {
      status: 'nonunique',
      message,
      nTerms,
      field: neumannField(problem, referenceC2),
      balance,
      particularTex: null,
      changedBoundaries: [],
      subproblems: [],
      cornerNotes: corners,
      allFlux: true,
    };
  }

  const transformed = transformedFaces(problem);
  const active = FACES.filter((face) => nonhomogeneous(transformed.faces[face], problem));
  const built = active.map((face) => buildSubproblem(face, transformed.faces, problem, nTerms));
  const field = built.length === 0 ? liftParticular(problem) : seriesField(problem, built);
  const particularTex = problem.eGen === 0 ? null : 'T_p(x) = -\\dfrac{\\dot{e}_{\\text{gen}}}{2k} x^{2}';

  return {
    status: 'unique',
    message:
      problem.eGen === 0
        ? 'The face conditions fix a unique steady temperature. Ordinary combinations of the five boundary-condition types separate after the superposition split. In each subproblem the sinh or cosh factor is in the direction of that subproblem’s nonhomogeneous face.'
        : 'Uniform generation is carried by the particular solution T_p(x) = −(ė_gen/(2k)) x². The remaining Laplace problem is unique.',
    nTerms,
    field,
    balance: integratedBalance(problem, built, nTerms),
    particularTex,
    changedBoundaries: transformed.changed,
    subproblems: built.map((item) => item.info),
    cornerNotes: corners,
    allFlux: false,
  };
}

function specifiedTemperature(problem: Problem, face: FaceId): number | null {
  const bc = boundary3(problem, face);
  return bc.type === 'temperature' ? bc.T : null;
}

/**
 * Temperature to draw on the block.
 * A truncated sine series is zero at the ends of a face, so an edge or corner
 * where specified temperatures disagree is replaced by their average.
 */
export function displayTemperature3D(problem: Problem, field: Field3D, x: number, y: number, z: number): number {
  const H = problem.H ?? 0;
  const W = problem.W ?? 0;
  const temps: number[] = [];
  if (Math.abs(x) <= 1e-12) {
    const value = specifiedTemperature(problem, 'left');
    if (value !== null) temps.push(value);
  }
  if (Math.abs(x - problem.L) <= 1e-12) {
    const value = specifiedTemperature(problem, 'right');
    if (value !== null) temps.push(value);
  }
  if (Math.abs(y) <= 1e-12) {
    const value = specifiedTemperature(problem, 'bottom');
    if (value !== null) temps.push(value);
  }
  if (Math.abs(y - H) <= 1e-12) {
    const value = specifiedTemperature(problem, 'top');
    if (value !== null) temps.push(value);
  }
  if (Math.abs(z) <= 1e-12) {
    const value = specifiedTemperature(problem, 'back');
    if (value !== null) temps.push(value);
  }
  if (Math.abs(z - W) <= 1e-12) {
    const value = specifiedTemperature(problem, 'front');
    if (value !== null) temps.push(value);
  }
  if (temps.length >= 2) return temps.reduce((sum, value) => sum + value, 0) / temps.length;
  if (temps.length === 1) return temps[0];
  return field.T(x, y, z);
}

export function blockProblem(
  partial: Partial<Problem> &
    Pick<Problem, 'left' | 'right'> & {
      bottom: BoundaryCondition;
      top: BoundaryCondition;
      back: BoundaryCondition;
      front: BoundaryCondition;
    },
): Problem {
  return {
    L: partial.L ?? 0.2,
    H: partial.H ?? 0.12,
    W: partial.W ?? 0.1,
    k: partial.k ?? 2,
    eGen: partial.eGen ?? 0,
    left: partial.left,
    right: partial.right,
    bottom: partial.bottom,
    top: partial.top,
    back: partial.back,
    front: partial.front,
    coordinate: 'cartesian',
    geometry: 'plane',
  };
}