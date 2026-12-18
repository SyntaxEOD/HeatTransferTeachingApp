import type { BoundaryCondition, FaceId, Problem } from '../types';
import { isNeumann, specifiedQx, type SolveStatus } from './solve';

/**
 * Steady Cartesian conduction on the rectangle 0 ≤ x ≤ L, 0 ≤ y ≤ H:
 *   ∂²T/∂x² + ∂²T/∂y² + ė_gen / k = 0
 *
 * Uniform generation is removed by the particular solution
 *   T_p(x) = −(ė_gen / (2k)) x²
 * so θ = T − T_p satisfies Laplace’s equation. Each remaining
 * nonhomogeneous edge is one subproblem; the subproblem solutions add.
 *
 * Sign convention (Çengel): q̇_x = −k ∂T/∂x, q̇_y = −k ∂T/∂y.
 */

export interface Field2D {
  T: (x: number, y: number) => number;
  dTdx: (x: number, y: number) => number;
  dTdy: (x: number, y: number) => number;
  qx: (x: number, y: number) => number;
  qy: (x: number, y: number) => number;
}

export interface Balance2D {
  tex: string;
  residual: number;
  readout: string;
  /** Plain-English meaning of the residual. */
  note: string;
}

export interface SubproblemInfo {
  face: FaceId;
  /** What is left on the active edge after homogenizing the other three. */
  datum: string;
  eigenvalueFamily: string;
}

export interface Solution2D {
  status: SolveStatus;
  message: string;
  nTerms: number;
  field: Field2D | null;
  balance: Balance2D | null;
  particularTex: string | null;
  changedBoundaries: string[];
  subproblems: SubproblemInfo[];
  cornerNotes: string[];
  allFlux: boolean;
}

type Homogeneous =
  | { kind: 'dirichlet' }
  | { kind: 'neumann' }
  | { kind: 'robin'; h: number };

interface EdgeModel {
  face: FaceId;
  bc: BoundaryCondition;
  /** Nonhomogeneous temperature, used when bc is temperature. */
  temperature: (s: number) => number;
  /** Nonhomogeneous axis flux, used when the edge is a flux type. */
  axisFlux: number;
  /** Nonhomogeneous fluid temperature, used when bc is convection. */
  tInf: (s: number) => number;
}

interface Mode {
  lambda: number;
  value: (s: number) => number;
  slope: (s: number) => number;
  norm: number;
}

interface Term {
  mode: Mode;
  coeff: number;
  phi: (eta: number) => number;
  dphi: (eta: number) => number;
}

interface BuiltSubproblem {
  face: FaceId;
  axis: 'x' | 'y';
  terms: Term[];
  info: SubproblemInfo;
}

const FACES: FaceId[] = ['left', 'right', 'bottom', 'top'];

function edgeLength(face: FaceId, L: number, H: number): number {
  return face === 'left' || face === 'right' ? H : L;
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

function validate2D(problem: Problem): string | null {
  if (!(problem.L > 0) || !Number.isFinite(problem.L)) return 'Length L has to be a positive length.';
  const H = problem.H ?? 0;
  if (!(H > 0) || !Number.isFinite(H)) return 'Height H has to be a positive length.';
  if (!(problem.k > 0) || !Number.isFinite(problem.k)) return 'Conductivity k has to be positive.';
  if (!Number.isFinite(problem.eGen)) return 'Volumetric generation has to be a finite number.';
  for (const face of FACES) {
    const bc = boundary(problem, face);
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

function boundary(problem: Problem, face: FaceId): BoundaryCondition {
  if (face === 'left') return problem.left;
  if (face === 'right') return problem.right;
  if (face === 'bottom') return problem.bottom ?? { type: 'insulated' };
  if (face === 'top') return problem.top ?? { type: 'insulated' };
  return { type: 'insulated' };
}

/** Particular solution that cancels uniform generation. Independent of y. */
export function particularTemperature(problem: Problem, x: number): number {
  return -(problem.eGen / (2 * problem.k)) * x * x;
}

export function globalBalance2D(problem: Problem): Balance2D | null {
  const H = problem.H ?? 0;
  const qx0 = specifiedQx('left', problem.left);
  const qxL = specifiedQx('right', problem.right);
  const qy0 = specifiedQx('bottom', boundary(problem, 'bottom'));
  const qyH = specifiedQx('top', boundary(problem, 'top'));
  if (qx0 === null || qxL === null || qy0 === null || qyH === null) return null;
  const generation = problem.eGen * problem.L * H;
  const residual = H * (qx0 - qxL) + problem.L * (qy0 - qyH) + generation;
  return {
    tex: 'H\\left[\\dot{q}_x(0)-\\dot{q}_x(L)\\right] + L\\left[\\dot{q}_y(0)-\\dot{q}_y(H)\\right] + \\dot{e}_{\\text{gen}} L H',
    residual,
    readout: `${formatResidual(H)}[${formatResidual(qx0)} − ${formatResidual(qxL)}] + ${formatResidual(problem.L)}[${formatResidual(qy0)} − ${formatResidual(qyH)}] + ${formatResidual(generation)} = ${formatResidual(residual)} W/m`,
    note:
      Math.abs(residual) <= 1e-7 * Math.max(1, Math.abs(generation), Math.abs(H * qx0), Math.abs(problem.L * qy0))
        ? 'The residual is the heat rate per unit depth left over after the edge fluxes and generation are added. It is zero, so the imposed fluxes can coexist in steady state.'
        : 'The residual is the heat rate per unit depth left over after the edge fluxes and generation are added. It is not zero, so these flux conditions contradict steady state.',
  };
}

function allFlux(problem: Problem): boolean {
  return FACES.every((face) => isNeumann(boundary(problem, face)));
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

function eigenResidual(
  lambda: number,
  length: number,
  low: Homogeneous,
  high: Homogeneous,
  k: number,
): number {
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

function findEigenvalues(
  length: number,
  low: Homogeneous,
  high: Homogeneous,
  count: number,
  k: number,
): number[] {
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
        if (fLo * fMid <= 0) {
          hi = mid;
        } else {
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
      return {
        lambda: 0,
        value: () => 1,
        slope: () => 0,
        norm: length,
      };
    }
    const value = (s: number) => rawEigen(lambda, low, k, s).value;
    const slope = (s: number) => rawEigen(lambda, low, k, s).slope;
    const norm = simpson((s) => {
      const sample = value(s);
      return sample * sample;
    }, length, 800);
    return { lambda, value, slope, norm: norm > 0 ? norm : length / 2 };
  });
}

function familyName(low: Homogeneous, high: Homogeneous, span: 'L' | 'H'): string {
  const label = (bc: Homogeneous) => (bc.kind === 'dirichlet' ? 'T = 0' : bc.kind === 'neumann' ? 'slope 0' : 'convection, T∞ = 0');
  if (low.kind === 'neumann' && high.kind === 'neumann') {
    return `cosine family on the ${span} span, including λ = 0, because both ends of that span are insulated or symmetry planes`;
  }
  if (low.kind === 'dirichlet' && high.kind === 'dirichlet') {
    return `sine family λ_n = nπ/${span}, because both ends of that span are held at the homogeneous temperature`;
  }
  if (
    (low.kind === 'dirichlet' && high.kind === 'neumann') ||
    (low.kind === 'neumann' && high.kind === 'dirichlet')
  ) {
    return `quarter-wave family λ_n = (n − 1/2)π/${span}, from one homogeneous temperature and one insulated or symmetry end`;
  }
  return `roots of the end conditions (${label(low)} and ${label(high)}); convection makes the eigenvalues solve a transcendental equation`;
}

/**
 * Transverse factor. `activeHigh` means the nonhomogeneous edge is the high end.
 * The factor is scaled to 1 on the active end.
 */
function transverse(
  lambda: number,
  span: number,
  eta: number,
  activeHigh: boolean,
  far: Homogeneous,
  k: number,
): { phi: number; dphi: number } {
  if (activeHigh) return transverseHigh(lambda, span, eta, far, k);
  const mirrored = transverseHigh(lambda, span, span - eta, far, k);
  return { phi: mirrored.phi, dphi: -mirrored.dphi };
}

function transverseHigh(
  lambda: number,
  span: number,
  eta: number,
  far: Homogeneous,
  k: number,
): { phi: number; dphi: number } {
  if (lambda === 0) {
    if (far.kind === 'dirichlet') return { phi: eta / span, dphi: 1 / span };
    if (far.kind === 'neumann') return { phi: 1, dphi: 0 };
    const denom = k + far.h * span;
    return { phi: (k + far.h * eta) / denom, dphi: far.h / denom };
  }
  const arg = lambda * span;
  if (far.kind === 'dirichlet') {
    return {
      phi: sinhOverSinh(lambda * eta, arg),
      dphi: lambda * coshOverSinh(lambda * eta, arg),
    };
  }
  if (far.kind === 'neumann') {
    return {
      phi: coshOverCosh(lambda * eta, arg),
      dphi: lambda * sinhOverCosh(lambda * eta, arg),
    };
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
  return {
    phi: (lead * (c + ratio * s)) / den,
    dphi: (lead * lambda * (s + ratio * c)) / den,
  };
}

function transformedEdges(problem: Problem): { edges: Record<FaceId, EdgeModel>; changed: string[] } {
  const e = problem.eGen;
  const { k, L } = problem;
  const changed: string[] = [];
  const edges = {} as Record<FaceId, EdgeModel>;

  const plain = (face: FaceId, bc: BoundaryCondition): EdgeModel => {
    if (bc.type === 'temperature') {
      return { face, bc, temperature: () => bc.T, axisFlux: 0, tInf: () => 0 };
    }
    if (bc.type === 'convection') {
      return { face, bc, temperature: () => 0, axisFlux: 0, tInf: () => bc.Tinf };
    }
    const flux = specifiedQx(face, bc) ?? 0;
    return { face, bc, temperature: () => 0, axisFlux: flux, tInf: () => 0 };
  };

  for (const face of FACES) edges[face] = plain(face, boundary(problem, face));

  if (e === 0) return { edges, changed };

  changed.push('x = 0: T_p(0) = 0 and dT_p/dx = 0, so the left boundary condition is unchanged.');

  const right = boundary(problem, 'right');
  if (right.type === 'temperature') {
    const shifted = right.T - particularTemperature(problem, L);
    edges.right = { ...edges.right, temperature: () => shifted };
    changed.push(
      `x = L: T(L, y) = T_2 becomes θ(L, y) = T_2 − T_p(L) = T_2 + ė_gen L²/(2k) = ${formatResidual(shifted)} °C.`,
    );
  } else if (right.type === 'convection') {
    const shift = e * L / right.h + (e * L * L) / (2 * k);
    edges.right = { ...edges.right, tInf: () => right.Tinf + shift };
    changed.push(
      `x = L: the convection condition on θ uses the shifted fluid temperature T_∞2 + ė_gen L/h_2 + ė_gen L²/(2k) = ${formatResidual(right.Tinf + shift)} °C.`,
    );
  } else {
    const qx = (specifiedQx('right', right) ?? 0) - e * L;
    edges.right = { ...edges.right, axisFlux: qx };
    changed.push(
      `x = L: −k ∂θ/∂x = q̇_x(L) − ė_gen L, so the +x flux that θ must carry is ${formatResidual(qx)} W/m².`,
    );
  }

  for (const face of ['bottom', 'top'] as FaceId[]) {
    const bc = boundary(problem, face);
    const station = face === 'bottom' ? 'y = 0' : 'y = H';
    if (bc.type === 'temperature') {
      edges[face] = {
        ...edges[face],
        temperature: (x: number) => bc.T - particularTemperature(problem, x),
      };
      changed.push(
        `${station}: the specified temperature becomes θ = T_s − T_p(x) = T_s + ė_gen x²/(2k), which varies along the edge.`,
      );
    } else if (bc.type === 'convection') {
      edges[face] = {
        ...edges[face],
        tInf: (x: number) => bc.Tinf - particularTemperature(problem, x),
      };
      changed.push(
        `${station}: convection on θ uses T_∞ − T_p(x) = T_∞ + ė_gen x²/(2k). The heat-transfer coefficient is unchanged.`,
      );
    } else {
      changed.push(`${station}: ∂T_p/∂y = 0, so this flux, insulation, or symmetry condition is unchanged.`);
    }
  }

  return { edges, changed };
}

function nonhomogeneous(edge: EdgeModel, span: number): boolean {
  const samples = [0, 0.25 * span, 0.5 * span, 0.75 * span, span];
  if (edge.bc.type === 'temperature') {
    return samples.some((s) => Math.abs(edge.temperature(s)) > 1e-10);
  }
  if (edge.bc.type === 'convection') {
    return samples.some((s) => Math.abs(edge.tInf(s)) > 1e-10);
  }
  return Math.abs(edge.axisFlux) > 1e-12;
}

function datumText(edge: EdgeModel): string {
  if (edge.bc.type === 'temperature') return 'specified temperature on this edge, with the other three edges homogeneous';
  if (edge.bc.type === 'convection') return 'convection to the fluid temperature on this edge, with the other three edges homogeneous';
  return 'specified heat flux on this edge, with the other three edges homogeneous';
}

function coefficient(
  edge: EdgeModel,
  mode: Mode,
  phiActive: number,
  dphiActive: number,
  k: number,
  lowFace: boolean,
  span: number,
): number {
  const project = (fn: (s: number) => number) =>
    simpson((s) => fn(s) * mode.value(s), span, 800) / mode.norm;

  if (edge.bc.type === 'temperature') {
    if (Math.abs(phiActive) < 1e-14) return 0;
    return project(edge.temperature) / phiActive;
  }
  if (edge.bc.type === 'convection') {
    const h = edge.bc.h;
    // Low face: −k ∂θ/∂n_axis + h θ = h T∞_θ
    // High face: −k ∂θ/∂axis − h θ = −h T∞_θ
    const operator = lowFace ? -k * dphiActive + h * phiActive : -k * dphiActive - h * phiActive;
    const rhs = lowFace ? project((s) => h * edge.tInf(s)) : project((s) => -h * edge.tInf(s));
    if (Math.abs(operator) < 1e-14) return 0;
    return rhs / operator;
  }
  const slopeOperator = -k * dphiActive;
  if (Math.abs(slopeOperator) < 1e-14) return 0;
  return project(() => edge.axisFlux) / slopeOperator;
}

function buildSubproblem(
  face: FaceId,
  edges: Record<FaceId, EdgeModel>,
  problem: Problem,
  nTerms: number,
): BuiltSubproblem {
  const L = problem.L;
  const H = problem.H ?? 0;
  const expandInX = face === 'bottom' || face === 'top';
  const span = expandInX ? L : H;
  const lowFace: FaceId = expandInX ? 'left' : 'bottom';
  const highFace: FaceId = expandInX ? 'right' : 'top';
  const low = homogeneousOf(edges[lowFace].bc);
  const high = homogeneousOf(edges[highFace].bc);
  const modes = buildModes(span, low, high, nTerms, problem.k);
  const activeHigh = face === 'right' || face === 'top';
  const transverseSpan = expandInX ? H : L;
  const farFace: FaceId = face === 'bottom' ? 'top' : face === 'top' ? 'bottom' : face === 'left' ? 'right' : 'left';
  const far = homogeneousOf(edges[farFace].bc);
  const activeLow = face === 'left' || face === 'bottom';
  const activeAt = activeHigh ? transverseSpan : 0;

  const terms: Term[] = modes.map((mode) => {
    const end = transverse(mode.lambda, transverseSpan, activeAt, activeHigh, far, problem.k);
    const coeff = coefficient(edges[face], mode, end.phi, end.dphi, problem.k, activeLow, span);
    return {
      mode,
      coeff,
      phi: (eta: number) => transverse(mode.lambda, transverseSpan, eta, activeHigh, far, problem.k).phi,
      dphi: (eta: number) => transverse(mode.lambda, transverseSpan, eta, activeHigh, far, problem.k).dphi,
    };
  });

  return {
    face,
    axis: expandInX ? 'x' : 'y',
    terms,
    info: {
      face,
      datum: datumText(edges[face]),
      eigenvalueFamily: familyName(low, high, expandInX ? 'L' : 'H'),
    },
  };
}

function evalSubproblem(sub: BuiltSubproblem, x: number, y: number): { T: number; dTdx: number; dTdy: number } {
  let T = 0;
  let dTdx = 0;
  let dTdy = 0;
  for (const term of sub.terms) {
    if (Math.abs(term.coeff) < 1e-16) continue;
    if (sub.axis === 'x') {
      const X = term.mode.value(x);
      const dX = term.mode.slope(x);
      const phi = term.phi(y);
      const dphi = term.dphi(y);
      T += term.coeff * X * phi;
      dTdx += term.coeff * dX * phi;
      dTdy += term.coeff * X * dphi;
    } else {
      const Y = term.mode.value(y);
      const dY = term.mode.slope(y);
      const phi = term.phi(x);
      const dphi = term.dphi(x);
      T += term.coeff * Y * phi;
      dTdx += term.coeff * Y * dphi;
      dTdy += term.coeff * dY * phi;
    }
  }
  return { T, dTdx, dTdy };
}

function neumannField(problem: Problem, reference: number): Field2D {
  const H = problem.H ?? 0;
  const qx0 = specifiedQx('left', problem.left) ?? 0;
  const qxL = specifiedQx('right', problem.right) ?? 0;
  const qy0 = specifiedQx('bottom', boundary(problem, 'bottom')) ?? 0;
  const qyH = specifiedQx('top', boundary(problem, 'top')) ?? 0;
  const a = (qx0 - qxL) / (2 * problem.k * problem.L);
  const b = (qy0 - qyH) / (2 * problem.k * H);
  const c = -qx0 / problem.k;
  const d = -qy0 / problem.k;
  const T = (x: number, y: number) => a * x * x + b * y * y + c * x + d * y + reference;
  const dTdx = (x: number) => 2 * a * x + c;
  const dTdy = (_x: number, y: number) => 2 * b * y + d;
  return {
    T,
    dTdx,
    dTdy,
    qx: (x) => -problem.k * dTdx(x),
    qy: (_x, y) => -problem.k * dTdy(0, y),
  };
}

function cornerNotes(problem: Problem): string[] {
  const notes: string[] = [];
  const pairs: [FaceId, FaceId][] = [
    ['left', 'bottom'],
    ['left', 'top'],
    ['right', 'bottom'],
    ['right', 'top'],
  ];
  for (const [a, b] of pairs) {
    const bcA = boundary(problem, a);
    const bcB = boundary(problem, b);
    if (bcA.type === 'temperature' && bcB.type === 'temperature' && Math.abs(bcA.T - bcB.T) > 1e-9) {
      const average = 0.5 * (bcA.T + bcB.T);
      notes.push(
        `The ${a} edge is held at ${formatResidual(bcA.T)} °C and the ${b} edge at ${formatResidual(bcB.T)} °C. Those two specified temperatures disagree at the corner they share. The Fourier series converges to the average, ${formatResidual(average)} °C, at that corner.`,
      );
    }
  }
  return notes;
}

function seriesField(problem: Problem, subproblems: BuiltSubproblem[]): Field2D {
  const theta = (x: number, y: number) => {
    let T = 0;
    let dTdx = 0;
    let dTdy = 0;
    for (const sub of subproblems) {
      const sample = evalSubproblem(sub, x, y);
      T += sample.T;
      dTdx += sample.dTdx;
      dTdy += sample.dTdy;
    }
    return { T, dTdx, dTdy };
  };
  const dTp = (x: number) => -(problem.eGen / problem.k) * x;
  return {
    T: (x, y) => theta(x, y).T + particularTemperature(problem, x),
    dTdx: (x, y) => theta(x, y).dTdx + dTp(x),
    dTdy: (x, y) => theta(x, y).dTdy,
    qx: (x, y) => -problem.k * (theta(x, y).dTdx + dTp(x)),
    qy: (x, y) => -problem.k * theta(x, y).dTdy,
  };
}

function zeroField(): Field2D {
  return {
    T: () => 0,
    dTdx: () => 0,
    dTdy: () => 0,
    qx: () => 0,
    qy: () => 0,
  };
}

export function solve2D(problem: Problem, nTerms = 40, referenceC2 = 0): Solution2D {
  const invalid = validate2D(problem);
  const empty = {
    nTerms,
    field: null,
    balance: null,
    particularTex: null,
    changedBoundaries: [] as string[],
    subproblems: [] as SubproblemInfo[],
    cornerNotes: [] as string[],
    allFlux: false,
  };
  if (invalid) return { status: 'invalid', message: invalid, ...empty };

  const balance = globalBalance2D(problem);
  const corners = cornerNotes(problem);
  const fluxOnly = allFlux(problem);

  if (fluxOnly && balance) {
    const scale = Math.max(1, Math.abs(problem.eGen * problem.L * (problem.H ?? 0)), 1);
    if (Math.abs(balance.residual) > 1e-7 * scale) {
      const closed = FACES.every((face) => {
        const bc = boundary(problem, face);
        return bc.type === 'insulated' || bc.type === 'symmetry';
      });
      const message =
        closed && problem.eGen !== 0
          ? 'Every edge is closed — insulated or a symmetry plane — while heat is still being generated. Energy has nowhere to leave, so no steady temperature field exists. The plate would keep heating up.'
          : `Steady state needs the global balance H[q̇_x(0) − q̇_x(L)] + L[q̇_y(0) − q̇_y(H)] + ė_gen L H = 0. These flux conditions leave ${formatResidual(balance.residual)} W/m, not zero, so they contradict each other. No steady T(x, y) can satisfy every edge.`;
      return { status: 'nosolution', message, ...empty, balance, cornerNotes: corners, allFlux: true };
    }
    const message =
      problem.eGen === 0 && FACES.every((face) => {
        const type = boundary(problem, face).type;
        return type === 'insulated' || type === 'symmetry';
      })
        ? 'Every edge is closed and nothing is generated, so every uniform temperature is a steady solution. The boundary conditions never say how hot the plate is.'
        : 'Every edge prescribes a heat flux, and those fluxes agree with the global balance, so steady solutions exist. They fix the heat flow and not the temperature level. Any constant added to T(x, y) is still a solution. A specified temperature or a convection fluid temperature is what would anchor it.';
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

  const transformed = transformedEdges(problem);
  const active = FACES.filter((face) => nonhomogeneous(transformed.edges[face], edgeLength(face, problem.L, problem.H ?? 0)));
  const built = active.map((face) => buildSubproblem(face, transformed.edges, problem, nTerms));
  const field = built.length === 0 ? liftParticular(problem) : seriesField(problem, built);
  const particularTex =
    problem.eGen === 0 ? null : 'T_p(x) = -\\dfrac{\\dot{e}_{\\text{gen}}}{2k} x^{2}';

  return {
    status: 'unique',
    message:
      problem.eGen === 0
        ? 'The edge conditions fix a unique steady temperature. Ordinary combinations of the five boundary-condition types separate after the superposition split.'
        : 'Uniform generation is carried by the particular solution T_p(x) = −(ė_gen/(2k)) x². The remaining Laplace problem is unique.',
    nTerms,
    field,
    balance: integratedBalance(problem, field),
    particularTex,
    changedBoundaries: transformed.changed,
    subproblems: built.map((item) => item.info),
    cornerNotes: corners,
    allFlux: false,
  };
}

function liftParticular(problem: Problem): Field2D {
  if (problem.eGen === 0) return zeroField();
  return {
    T: (x) => particularTemperature(problem, x),
    dTdx: (x) => -(problem.eGen / problem.k) * x,
    dTdy: () => 0,
    qx: (x) => problem.eGen * x,
    qy: () => 0,
  };
}

function simpsonIntegral(fn: (s: number) => number, a: number, b: number, intervals: number): number {
  const n = intervals % 2 === 0 ? intervals : intervals + 1;
  const ds = (b - a) / n;
  let sum = fn(a) + fn(b);
  for (let i = 1; i < n; i++) sum += fn(a + i * ds) * (i % 2 === 0 ? 2 : 4);
  return (sum * ds) / 3;
}

/**
 * Heat-rate balance of the solved series, per unit depth.
 * The contour is inset because a truncated series cannot follow the singular
 * corner flux where two specified temperatures disagree. Simpson quadrature
 * is used so the displayed residual is the series remainder, not a coarse
 * sampling error. Each term of the series is harmonic, so a fine integral
 * of the interior flux closes when the edge data are consistent.
 */
function integratedBalance(problem: Problem, field: Field2D): Balance2D {
  const H = problem.H ?? 0;
  const insetX = 0.04 * problem.L;
  const insetY = 0.04 * H;
  const intervals = 256;
  const leftRate = simpsonIntegral((y) => field.qx(insetX, y), insetY, H - insetY, intervals);
  const rightRate = simpsonIntegral((y) => field.qx(problem.L - insetX, y), insetY, H - insetY, intervals);
  const bottomRate = simpsonIntegral((x) => field.qy(x, insetY), insetX, problem.L - insetX, intervals);
  const topRate = simpsonIntegral((x) => field.qy(x, H - insetY), insetX, problem.L - insetX, intervals);
  const width = H - 2 * insetY;
  const length = problem.L - 2 * insetX;
  const generation = problem.eGen * length * width;
  const residual = leftRate - rightRate + bottomRate - topRate + generation;
  const scale = Math.max(1, Math.abs(leftRate), Math.abs(rightRate), Math.abs(bottomRate), Math.abs(topRate), Math.abs(generation));
  const closed = Math.abs(residual) <= 1e-3 * scale;
  return {
    tex: '\\oint \\dot{q}_n\\, ds + \\dot{e}_{\\text{gen}} A',
    residual,
    readout: `${signedResidual(leftRate)} ${signedResidual(-rightRate)} ${signedResidual(bottomRate)} ${signedResidual(-topRate)} ${signedResidual(generation)} = ${formatResidual(residual)} W/m`,
    note: closed
      ? `The residual is the net heat rate per unit depth left inside a contour inset 4% from the edges, after adding the heat the series carries across that contour and the generation inside it. It is ${formatResidual(residual)} W/m, small beside the heat rates on the contour, so this series satisfies the steady energy balance. The contour sits inside the plate because a truncated series cannot represent the unbounded flux at a corner where two edge temperatures disagree. A residual near zero means the interior heat rates close; it is the leftover of the balance, not a second temperature.`
      : `The residual is the net heat rate per unit depth left inside a contour inset 4% from the edges, after adding the heat the series carries across that contour and the generation inside it. It is ${formatResidual(residual)} W/m, which is not small beside the heat rates on the contour, so this series has not yet closed the steady energy balance.`,
  };
}

function specifiedTemperature(problem: Problem, face: FaceId): number | null {
  const bc = boundary(problem, face);
  return bc.type === 'temperature' ? bc.T : null;
}

/**
 * Temperature to draw on the rectangle.
 * A truncated sine series is zero at the endpoints of an edge, so the exact
 * corner of two disagreeing specified temperatures is replaced by their average.
 * Interior points keep the series value.
 */
export function displayTemperature(problem: Problem, field: Field2D, x: number, y: number): number {
  const H = problem.H ?? 0;
  const onLeft = Math.abs(x) <= 1e-12;
  const onRight = Math.abs(x - problem.L) <= 1e-12;
  const onBottom = Math.abs(y) <= 1e-12;
  const onTop = Math.abs(y - H) <= 1e-12;
  const vertical = onLeft ? specifiedTemperature(problem, 'left') : onRight ? specifiedTemperature(problem, 'right') : null;
  const horizontal = onBottom ? specifiedTemperature(problem, 'bottom') : onTop ? specifiedTemperature(problem, 'top') : null;
  if (vertical !== null && horizontal !== null) return 0.5 * (vertical + horizontal);
  if (vertical !== null) return vertical;
  if (horizontal !== null) return horizontal;
  return field.T(x, y);
}

export function rectangleProblem(
  partial: Partial<Problem> & Pick<Problem, 'left' | 'right'> & { bottom: BoundaryCondition; top: BoundaryCondition },
): Problem {
  return {
    L: partial.L ?? 0.2,
    H: partial.H ?? 0.1,
    k: partial.k ?? 2,
    eGen: partial.eGen ?? 0,
    left: partial.left,
    right: partial.right,
    bottom: partial.bottom,
    top: partial.top,
    coordinate: 'cartesian',
    geometry: 'plane',
  };
}
