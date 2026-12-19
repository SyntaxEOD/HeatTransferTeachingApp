/**
 * Transient conduction by the methods Çengel uses:
 * lumped analysis, the one-term and series solutions for a plane wall,
 * cylinder, and sphere, the complementary-error-function solutions for a
 * semi-infinite solid, and product solutions for multidimensional bodies.
 */

import type { Assumptions, BoundaryCondition, FaceId, Problem } from '../types';
import { facesFor } from './faces';
import { besselJ } from './special';
import {
  coefficientFor,
  erfc,
  rootsFor,
  shapeFactor,
  type HeislerGeometry,
} from './transientMath';

export type TransientMethod = 'auto' | 'lumped' | 'series' | 'one-term' | 'semi-infinite';

export interface TransientInput {
  Ti: number;
  rho: number;
  cp: number;
  time: number;
  method: TransientMethod;
  semiInfinite: boolean;
  nTerms: number;
}

export interface TransientSample {
  x: number;
  y?: number;
  T: number;
}

export interface TimeSample {
  t: number;
  center: number;
  surface: number;
}

export interface TransientSolution {
  status: 'unique' | 'unsupported' | 'invalid';
  message: string;
  method: 'lumped' | 'series' | 'one-term' | 'semi-infinite' | 'product' | 'none';
  alpha: number;
  biotLumped: number | null;
  biotSeries: number | null;
  fourier: number | null;
  lumpedJustified: boolean;
  reference: number | null;
  geometryLabel: string;
  profile: TransientSample[];
  history: TimeSample[];
  field: { x: number; y: number; T: number }[] | null;
  fieldSize: { nx: number; ny: number; xMax: number; yMax: number } | null;
  oneTermCenter: number | null;
  seriesCenter: number | null;
  checks: string[];
  notes: string[];
}

const DEFAULT_TERMS = 24;

export function diffusivity(k: number, rho: number, cp: number): number {
  if (!(rho > 0) || !(cp > 0)) return Number.NaN;
  return k / (rho * cp);
}

function bc(problem: Problem, face: FaceId): BoundaryCondition {
  if (face === 'left') return problem.left;
  if (face === 'right') return problem.right;
  if (face === 'bottom') return problem.bottom ?? { type: 'insulated' };
  if (face === 'top') return problem.top ?? { type: 'insulated' };
  if (face === 'back') return problem.back ?? { type: 'insulated' };
  return problem.front ?? { type: 'insulated' };
}

function isAdiabatic(condition: BoundaryCondition): boolean {
  return condition.type === 'insulated' || condition.type === 'symmetry';
}

function sameConvection(a: BoundaryCondition, b: BoundaryCondition): boolean {
  return a.type === 'convection' && b.type === 'convection' && a.h === b.h && a.Tinf === b.Tinf;
}

function sameTemperature(a: BoundaryCondition, b: BoundaryCondition): boolean {
  return a.type === 'temperature' && b.type === 'temperature' && a.T === b.T;
}

/** Çengel treats a specified surface temperature as convection with h → ∞. */
function drivingOf(condition: BoundaryCondition): { biInfinite: boolean; h: number; reference: number } | null {
  if (condition.type === 'convection') return { biInfinite: false, h: condition.h, reference: condition.Tinf };
  if (condition.type === 'temperature') return { biInfinite: true, h: Number.POSITIVE_INFINITY, reference: condition.T };
  return null;
}

interface WallAxis {
  active: boolean;
  half: number;
  length: number;
  origin: 'midplane' | 'low' | 'high';
  bi: number;
  h: number;
  reference: number;
}

function wallAxis(low: BoundaryCondition, high: BoundaryCondition, length: number, k: number): WallAxis | string {
  if (isAdiabatic(low) && isAdiabatic(high)) {
    return { active: false, half: length, length, origin: 'midplane', bi: 0, h: 0, reference: 0 };
  }
  const lowDrive = drivingOf(low);
  const highDrive = drivingOf(high);
  if (isAdiabatic(low) && highDrive) {
    const bi = highDrive.biInfinite ? Number.POSITIVE_INFINITY : (highDrive.h * length) / k;
    return { active: true, half: length, length, origin: 'low', bi, h: highDrive.h, reference: highDrive.reference };
  }
  if (isAdiabatic(high) && lowDrive) {
    const bi = lowDrive.biInfinite ? Number.POSITIVE_INFINITY : (lowDrive.h * length) / k;
    return { active: true, half: length, length, origin: 'high', bi, h: lowDrive.h, reference: lowDrive.reference };
  }
  if (lowDrive && highDrive && (sameConvection(low, high) || sameTemperature(low, high))) {
    const half = length / 2;
    const bi = lowDrive.biInfinite ? Number.POSITIVE_INFINITY : (lowDrive.h * half) / k;
    return { active: true, half, length, origin: 'midplane', bi, h: lowDrive.h, reference: lowDrive.reference };
  }
  if (low.type === 'flux' || high.type === 'flux') {
    return 'A specified heat flux on a finite wall is not one of the plane-wall cases Çengel solves with the convection series. The complementary-error-function flux solution is for a semi-infinite solid.';
  }
  return 'Çengel’s plane-wall series is written for convection, or for a specified surface temperature, with the same fluid temperature on both faces, or with one face adiabatic. These two faces do not match that statement.';
}

function stationOnWall(axis: WallAxis, coordinate: number): number {
  if (!axis.active) return 0;
  if (axis.origin === 'midplane') return Math.abs(coordinate - axis.length / 2) / axis.half;
  if (axis.origin === 'low') return coordinate / axis.half;
  return (axis.length - coordinate) / axis.half;
}

function thetaBody(
  geometry: HeislerGeometry,
  station: number,
  fo: number,
  bi: number,
  nTerms: number,
  oneTerm: boolean,
): number {
  if (fo <= 0) return 1;
  const count = oneTerm ? 1 : nTerms;
  const roots = rootsFor(geometry, bi, count);
  let sum = 0;
  for (const lambda of roots) {
    const decay = Math.exp(-lambda * lambda * fo);
    if (decay < 1e-16 && sum !== 0) break;
    sum += coefficientFor(geometry, lambda) * decay * shapeFactor(geometry, lambda, station);
  }
  return sum;
}

function heatRatio(geometry: HeislerGeometry, theta0: number, lambda1: number): number {
  if (geometry === 'wall') return 1 - theta0 * (Math.sin(lambda1) / lambda1);
  if (geometry === 'cylinder') return 1 - 2 * theta0 * (besselJ(1, lambda1) / lambda1);
  return 1 - 3 * theta0 * ((Math.sin(lambda1) - lambda1 * Math.cos(lambda1)) / lambda1 ** 3);
}

function semiInfiniteTemperature(
  x: number,
  time: number,
  alpha: number,
  k: number,
  Ti: number,
  surface: BoundaryCondition,
): number {
  if (time <= 0) return x <= 0 && surface.type === 'temperature' ? surface.T : Ti;
  const root = Math.sqrt(alpha * time);
  const eta = x / (2 * root);
  if (surface.type === 'temperature') {
    return Ti + (surface.T - Ti) * erfc(eta);
  }
  if (surface.type === 'flux') {
    const qs = surface.direction === 'into' ? surface.q : -surface.q;
    return Ti + (qs / k) * (2 * root / Math.sqrt(Math.PI) * Math.exp(-eta * eta) - x * erfc(eta));
  }
  if (surface.type === 'convection') {
    const h = surface.h;
    const extra = (h * root) / k;
    const expo = (h * x) / k + extra * extra;
    // exp(expo) erfc(eta + extra) overflows if formed separately for large time.
    const rise = erfc(eta) - expTimesErfc(expo, eta + extra);
    return Ti + (surface.Tinf - Ti) * rise;
  }
  return Ti;
}

function expTimesErfc(expo: number, arg: number): number {
  if (arg > 8) {
    // erfc(z) ~ exp(−z²)/(z √π) (1 − 1/(2z²) + …)
    const z = arg;
    const scaled = expo - z * z;
    if (scaled < -80) return 0;
    return (Math.exp(scaled) / (z * Math.sqrt(Math.PI))) * (1 - 1 / (2 * z * z));
  }
  if (expo > 80) return Number.POSITIVE_INFINITY;
  return Math.exp(expo) * erfc(arg);
}

interface LumpedBody {
  volume: number;
  area: number;
  hArea: number;
  reference: number;
  hEff: number;
}

function lumpedBody(problem: Problem, assumptions: Assumptions): LumpedBody | string {
  const faces = facesFor(assumptions.coordinate, assumptions.dimension, {
    geometry: problem.geometry,
    radialPlane: problem.radialPlane,
    phiMax: problem.phiMax,
    thetaMax: problem.thetaMax,
  });
  const drives: { face: FaceId; h: number; reference: number; area: number }[] = [];
  for (const face of faces) {
    const condition = bc(problem, face);
    if (isAdiabatic(condition)) continue;
    const drive = drivingOf(condition);
    if (!drive) {
      return 'Lumped analysis in Çengel is an energy balance between the body and a fluid. A specified heat flux is not that balance. Use convection, or switch the exposed face to convection.';
    }
    if (drive.biInfinite) {
      return 'A specified surface temperature is the limit h → ∞. The Biot number is then infinite, so lumped analysis does not apply. Use the series, with the specified temperature treated as that limit.';
    }
    drives.push({ face, h: drive.h, reference: drive.reference, area: 0 });
  }
  if (drives.length === 0) {
    return 'Every surface is adiabatic, so a lumped body would simply stay at its initial temperature. Çengel’s lumped solution needs convection at the surface.';
  }
  const reference = drives[0].reference;
  if (drives.some((item) => Math.abs(item.reference - reference) > 1e-9)) {
    return 'Çengel’s lumped solution is written for one fluid temperature. The convecting surfaces here do not share one T∞.';
  }
  const areas = faceAreas(problem, assumptions);
  let area = 0;
  let hArea = 0;
  for (const item of drives) {
    const faceArea = areas[item.face] ?? 0;
    area += faceArea;
    hArea += item.h * faceArea;
  }
  const volume = bodyVolume(problem, assumptions);
  if (!(volume > 0) || !(area > 0)) return 'The body volume or the convecting area is not positive.';
  return { volume, area, hArea, reference, hEff: hArea / area };
}

function bodyVolume(problem: Problem, assumptions: Assumptions): number {
  const coordinate = assumptions.coordinate;
  if (coordinate === 'cartesian') {
    if (assumptions.dimension === '1D') return problem.L;
    if (assumptions.dimension === '2D') return problem.L * (problem.H ?? 0);
    return problem.L * (problem.H ?? 0) * (problem.W ?? 0);
  }
  const ro = problem.r2 ?? problem.L;
  const ri = problem.geometry === 'solid' ? 0 : (problem.r1 ?? 0);
  if (coordinate === 'cylindrical') {
    const length = assumptions.dimension === '1D' ? 1 : (problem.H ?? 1);
    return Math.PI * (ro * ro - ri * ri) * length;
  }
  return (4 / 3) * Math.PI * (ro ** 3 - ri ** 3);
}

function faceAreas(problem: Problem, assumptions: Assumptions): Partial<Record<FaceId, number>> {
  const coordinate = assumptions.coordinate;
  if (coordinate === 'cartesian') {
    if (assumptions.dimension === '1D') return { left: 1, right: 1 };
    const H = problem.H ?? 0;
    if (assumptions.dimension === '2D') return { left: H, right: H, bottom: problem.L, top: problem.L };
    const W = problem.W ?? 0;
    return {
      left: H * W,
      right: H * W,
      bottom: problem.L * W,
      top: problem.L * W,
      back: problem.L * H,
      front: problem.L * H,
    };
  }
  const ro = problem.r2 ?? problem.L;
  const ri = problem.geometry === 'solid' ? 0 : (problem.r1 ?? 0);
  if (coordinate === 'cylindrical') {
    const length = assumptions.dimension === '1D' ? 1 : (problem.H ?? 1);
    const areas: Partial<Record<FaceId, number>> = {
      left: problem.geometry === 'solid' ? 0 : 2 * Math.PI * ri * length,
      right: 2 * Math.PI * ro * length,
    };
    if (assumptions.dimension !== '1D') {
      const end = Math.PI * (ro * ro - ri * ri);
      areas.bottom = end;
      areas.top = end;
    }
    return areas;
  }
  return {
    left: problem.geometry === 'solid' ? 0 : 4 * Math.PI * ri * ri,
    right: 4 * Math.PI * ro * ro,
  };
}

function unsupported(message: string, alpha: number): TransientSolution {
  return {
    status: 'unsupported',
    message,
    method: 'none',
    alpha,
    biotLumped: null,
    biotSeries: null,
    fourier: null,
    lumpedJustified: false,
    reference: null,
    geometryLabel: '',
    profile: [],
    history: [],
    field: null,
    fieldSize: null,
    oneTermCenter: null,
    seriesCenter: null,
    checks: [],
    notes: [],
  };
}

function invalid(message: string): TransientSolution {
  return { ...unsupported(message, Number.NaN), status: 'invalid' };
}

export function solveTransient(problem: Problem, assumptions: Assumptions, input: TransientInput): TransientSolution {
  const alpha = diffusivity(problem.k, input.rho, input.cp);
  if (!assumptions.constantK) {
    return unsupported('Variable conductivity is not integrated in closed form. The transient solutions use constant k.', alpha);
  }
  if (problem.eGen !== 0) {
    return unsupported(
      'Çengel’s lumped, series, semi-infinite, and product solutions are written for no heat generation. Turn generation off to use those solutions.',
      alpha,
    );
  }
  if (!(alpha > 0) || !Number.isFinite(input.Ti) || input.time < 0) {
    return invalid('Thermal diffusivity, the initial temperature, and time must be physical values. Time cannot be negative.');
  }
  if ((problem.polarAmp ?? 0) !== 0 || (problem.azimuthAmp ?? 0) !== 0) {
    return unsupported(
      'A sphere whose surface temperature varies with θ or φ is not a case Çengel solves with the radial series or a product solution. Set the polar and azimuth variations to zero.',
      alpha,
    );
  }

  const nTerms = Math.max(1, Math.min(60, Math.round(input.nTerms || DEFAULT_TERMS)));
  const wantSemi = input.semiInfinite || input.method === 'semi-infinite';
  if (wantSemi) return solveSemiInfinite(problem, assumptions, input, alpha);

  const lumped = lumpedBody(problem, assumptions);
  const biotLumped = typeof lumped === 'string' ? null : (lumped.hEff * (lumped.volume / lumped.area)) / problem.k;
  const lumpedJustified = biotLumped !== null && biotLumped < 0.1;

  const distributed = classifyDistributed(problem, assumptions);
  const method = chooseMethod(input.method, lumpedJustified, typeof lumped !== 'string', typeof distributed !== 'string');

  if (method === 'lumped') {
    if (typeof lumped === 'string') return unsupported(lumped, alpha);
    return solveLumped(problem, input, alpha, lumped, biotLumped ?? 0, distributed);
  }
  if (typeof distributed === 'string') {
    if (typeof lumped !== 'string' && biotLumped !== null && biotLumped >= 0.1 && input.method === 'auto') {
      return unsupported(
        `${distributed} Lumped analysis is not justified either, because Bi = ${biotLumped.toPrecision(3)} is not below 0.1.`,
        alpha,
      );
    }
    return unsupported(distributed, alpha);
  }
  return solveDistributed(problem, assumptions, input, alpha, distributed, nTerms, method === 'one-term', biotLumped, lumpedJustified);
}

function chooseMethod(
  requested: TransientMethod,
  lumpedJustified: boolean,
  lumpedOk: boolean,
  seriesOk: boolean,
): 'lumped' | 'series' | 'one-term' {
  if (requested === 'lumped') return 'lumped';
  if (requested === 'one-term') return 'one-term';
  if (requested === 'series') return 'series';
  if (lumpedJustified && lumpedOk) return 'lumped';
  if (seriesOk) return 'series';
  return lumpedOk ? 'lumped' : 'series';
}

type Distributed =
  | { kind: 'wall'; axis: WallAxis; reference: number }
  | { kind: 'cylinder'; ro: number; bi: number; reference: number }
  | { kind: 'sphere'; ro: number; bi: number; reference: number }
  | { kind: 'product'; axes: ProductAxis[]; reference: number; label: string };

type ProductAxis =
  | { geometry: 'wall'; axis: WallAxis; coordinate: 'x' | 'y' | 'z' }
  | { geometry: 'cylinder'; ro: number; bi: number };

function classifyDistributed(problem: Problem, assumptions: Assumptions): Distributed | string {
  const coordinate = assumptions.coordinate;
  const k = problem.k;
  if (coordinate === 'cartesian' && assumptions.dimension === '1D') {
    const axis = wallAxis(problem.left, problem.right, problem.L, k);
    if (typeof axis === 'string') return axis;
    if (!axis.active) return 'Both faces are adiabatic, so the plane wall stays at its initial temperature. There is no transient to solve.';
    return { kind: 'wall', axis, reference: axis.reference };
  }
  if (coordinate !== 'cartesian' && assumptions.dimension === '1D') {
    if (problem.geometry !== 'solid') {
      return 'Çengel’s cylinder and sphere series are written for a solid cylinder and a solid sphere. A hollow cylinder or a hollow sphere is not one of those series. Lumped analysis can still be used when the Biot number is below 0.1.';
    }
    if (!isAdiabatic(problem.left) && problem.left.type !== 'symmetry') {
      return 'The center of a solid cylinder or sphere is a symmetry condition. The transient series uses that condition.';
    }
    const drive = drivingOf(problem.right);
    if (!drive) {
      return problem.right.type === 'flux'
        ? 'A specified heat flux on a solid cylinder or sphere is not the convection series Çengel gives for those bodies.'
        : 'The outer surface needs convection, or a specified temperature, before the cylinder or sphere series can be used.';
    }
    const ro = problem.r2 ?? problem.L;
    const bi = drive.biInfinite ? Number.POSITIVE_INFINITY : (drive.h * ro) / k;
    return coordinate === 'cylindrical'
      ? { kind: 'cylinder', ro, bi, reference: drive.reference }
      : { kind: 'sphere', ro, bi, reference: drive.reference };
  }
  if (coordinate === 'cartesian') return classifyCartesianProduct(problem, assumptions);
  if (coordinate === 'cylindrical') return classifyCylinderProduct(problem, assumptions);
  return 'Çengel’s product solutions cover a plane wall, a long cylinder, a sphere, a rectangular bar, a short cylinder, and a rectangular solid, all exposed to the same convection. A sphere or cylinder whose temperature also depends on θ or φ is not one of those products.';
}

function classifyCartesianProduct(problem: Problem, assumptions: Assumptions): Distributed | string {
  const axes: ProductAxis[] = [];
  const x = wallAxis(problem.left, problem.right, problem.L, problem.k);
  if (typeof x === 'string') return x;
  axes.push({ geometry: 'wall', axis: x, coordinate: 'x' });
  const y = wallAxis(problem.bottom ?? { type: 'insulated' }, problem.top ?? { type: 'insulated' }, problem.H ?? 0, problem.k);
  if (typeof y === 'string') return y;
  axes.push({ geometry: 'wall', axis: y, coordinate: 'y' });
  if (assumptions.dimension === '3D') {
    const z = wallAxis(problem.back ?? { type: 'insulated' }, problem.front ?? { type: 'insulated' }, problem.W ?? 0, problem.k);
    if (typeof z === 'string') return z;
    axes.push({ geometry: 'wall', axis: z, coordinate: 'z' });
  }
  const active = axes.filter((item) => item.geometry === 'wall' && item.axis.active);
  if (active.length === 0) return 'Every face is adiabatic, so the body stays at its initial temperature.';
  const reference = (active[0] as { axis: WallAxis }).axis.reference;
  for (const item of active) {
    if (item.geometry !== 'wall') continue;
    if (Math.abs(item.axis.reference - reference) > 1e-9) {
      return 'Çengel’s product solution requires every exposed surface to see the same fluid temperature, or the same specified surface temperature.';
    }
    const first = (active[0] as { axis: WallAxis }).axis;
    if (Number.isFinite(first.bi) !== Number.isFinite(item.axis.bi)) {
      return 'Çengel’s product solution is stated for the same surface condition on every exposed face. Mixing a specified temperature with convection is outside that statement.';
    }
    if (Number.isFinite(first.h) && Number.isFinite(item.axis.h) && Math.abs(first.h - item.axis.h) > 1e-9) {
      return 'Çengel’s product solution is stated for the same heat transfer coefficient on every exposed surface. The coefficients here are not the same.';
    }
  }
  const label =
    assumptions.dimension === '3D'
      ? 'rectangular solid, product of three plane walls'
      : 'rectangular bar, product of two plane walls';
  return { kind: 'product', axes, reference, label };
}

function classifyCylinderProduct(problem: Problem, assumptions: Assumptions): Distributed | string {
  if (problem.geometry !== 'solid') {
    return 'A hollow finite cylinder is not one of the product geometries Çengel builds from the long-cylinder and plane-wall solutions.';
  }
  const phiMax = problem.phiMax ?? Math.PI * 2;
  if (phiMax < Math.PI * 2 - 1e-6) {
    return 'A cylindrical sector is not a product of the long-cylinder and plane-wall solutions Çengel uses.';
  }
  if (assumptions.dimension === '2D' && (problem.radialPlane ?? 'rz') === 'rphi') {
    return 'Transient conduction that depends on φ is not a Çengel product solution. The long-cylinder solution depends on r only.';
  }
  const drive = drivingOf(problem.right);
  if (!drive) return 'The cylindrical surface needs convection, or a specified temperature, for the long-cylinder factor.';
  const ro = problem.r2 ?? problem.L;
  const bi = drive.biInfinite ? Number.POSITIVE_INFINITY : (drive.h * ro) / problem.k;
  const ends = wallAxis(problem.bottom ?? { type: 'insulated' }, problem.top ?? { type: 'insulated' }, problem.H ?? 0, problem.k);
  if (typeof ends === 'string') return ends;
  if (ends.active) {
    if (Math.abs(ends.reference - drive.reference) > 1e-9) {
      return 'The short-cylinder product needs the same fluid temperature on the ends and on the cylindrical surface.';
    }
    if (Number.isFinite(ends.h) && Number.isFinite(drive.h) && Math.abs(ends.h - drive.h) > 1e-9) {
      return 'The short-cylinder product needs the same heat transfer coefficient on the ends and on the cylindrical surface.';
    }
    if (Number.isFinite(ends.bi) !== Number.isFinite(bi)) {
      return 'The short-cylinder product is stated for the same kind of surface condition on the ends and on the cylindrical surface.';
    }
  }
  if (assumptions.dimension === '3D') {
    // Full cylinder: φ does not appear when the surface condition is uniform.
  }
  const axes: ProductAxis[] = [{ geometry: 'cylinder', ro, bi }];
  axes.push({ geometry: 'wall', axis: ends, coordinate: 'z' });
  return {
    kind: 'product',
    axes,
    reference: drive.reference,
    label: ends.active ? 'short cylinder, product of a long cylinder and a plane wall' : 'long cylinder, ends adiabatic',
  };
}

function solveLumped(
  _problem: Problem,
  input: TransientInput,
  alpha: number,
  body: LumpedBody,
  biot: number,
  distributed: Distributed | string,
): TransientSolution {
  const b = body.hArea / (input.rho * body.volume * input.cp);
  const theta = Math.exp(-b * input.time);
  const T = body.reference + (input.Ti - body.reference) * theta;
  const Lc = body.volume / body.area;
  const history: TimeSample[] = [];
  const tMax = Math.max(input.time * 1.6, 1 / Math.max(b, 1e-9));
  for (let i = 0; i <= 48; i++) {
    const t = (tMax * i) / 48;
    const temp = body.reference + (input.Ti - body.reference) * Math.exp(-b * t);
    history.push({ t, center: temp, surface: temp });
  }
  let seriesCenter: number | null = null;
  if (typeof distributed !== 'string' && biot < 0.1) {
    seriesCenter = centerTemperature(distributed, input, alpha, false, 20);
  }
  const checks = [
    `Bi = h L_c / k = ${biot.toPrecision(4)}, with L_c = V/A_s = ${Lc.toPrecision(4)} m. Çengel’s criterion for lumped analysis is Bi < 0.1.`,
  ];
  if (seriesCenter !== null) {
    checks.push(
      `At this time the series center temperature is ${seriesCenter.toPrecision(5)} °C and the lumped temperature is ${T.toPrecision(5)} °C. A small Biot number keeps those two close.`,
    );
  }
  return {
    status: 'unique',
    message: biot < 0.1
      ? `Lumped analysis is justified: Bi = ${biot.toPrecision(3)} < 0.1. The temperature depends on time only.`
      : `Lumped analysis was selected, but Bi = ${biot.toPrecision(3)} is not below 0.1. The result is a rough estimate, as Çengel notes when the criterion is not satisfied.`,
    method: 'lumped',
    alpha,
    biotLumped: biot,
    biotSeries: null,
    fourier: alpha * input.time / (Lc * Lc),
    lumpedJustified: biot < 0.1,
    reference: body.reference,
    geometryLabel: 'lumped body',
    profile: [
      { x: 0, T },
      { x: _problem.L, T },
    ],
    history,
    field: null,
    fieldSize: null,
    oneTermCenter: null,
    seriesCenter,
    checks,
    notes: [
      `Characteristic length L_c = V/A_s = ${Lc.toPrecision(4)} m.`,
      `Time constant 1/b = ρ V c_p / (h A_s) = ${(1 / b).toPrecision(4)} s.`,
    ],
  };
}

function centerTemperature(distributed: Distributed, input: TransientInput, alpha: number, oneTerm: boolean, nTerms: number): number {
  const T = temperatureAt(distributed, centerPoint(distributed), input.time, alpha, oneTerm, nTerms, input.Ti);
  return T;
}

function centerPoint(distributed: Distributed): { x: number; y: number; z: number; r: number } {
  if (distributed.kind === 'wall') {
    const axis = distributed.axis;
    const x = axis.origin === 'midplane' ? axis.length / 2 : axis.origin === 'low' ? 0 : axis.length;
    return { x, y: 0, z: 0, r: 0 };
  }
  if (distributed.kind === 'cylinder' || distributed.kind === 'sphere') return { x: 0, y: 0, z: 0, r: 0 };
  let x = 0;
  let y = 0;
  let z = 0;
  for (const axis of distributed.axes) {
    if (axis.geometry !== 'wall' || !axis.axis.active) continue;
    const mid = axis.axis.origin === 'midplane' ? axis.axis.length / 2 : axis.axis.origin === 'low' ? 0 : axis.axis.length;
    if (axis.coordinate === 'x') x = mid;
    if (axis.coordinate === 'y') y = mid;
    if (axis.coordinate === 'z') z = mid;
  }
  return { x, y, z, r: 0 };
}

function temperatureAt(
  distributed: Distributed,
  point: { x: number; y: number; z: number; r: number },
  time: number,
  alpha: number,
  oneTerm: boolean,
  nTerms: number,
  Ti: number,
): number {
  const theta = thetaAt(distributed, point, time, alpha, oneTerm, nTerms);
  return distributed.reference + (Ti - distributed.reference) * theta;
}

function thetaAt(
  distributed: Distributed,
  point: { x: number; y: number; z: number; r: number },
  time: number,
  alpha: number,
  oneTerm: boolean,
  nTerms: number,
): number {
  if (distributed.kind === 'wall') {
    const fo = (alpha * time) / distributed.axis.half ** 2;
    return thetaBody('wall', stationOnWall(distributed.axis, point.x), fo, distributed.axis.bi, nTerms, oneTerm);
  }
  if (distributed.kind === 'cylinder' || distributed.kind === 'sphere') {
    const fo = (alpha * time) / distributed.ro ** 2;
    const geometry = distributed.kind === 'cylinder' ? 'cylinder' : 'sphere';
    return thetaBody(geometry, point.r / distributed.ro, fo, distributed.bi, nTerms, oneTerm);
  }
  let product = 1;
  for (const axis of distributed.axes) {
    if (axis.geometry === 'cylinder') {
      const fo = (alpha * time) / axis.ro ** 2;
      product *= thetaBody('cylinder', point.r / axis.ro, fo, axis.bi, nTerms, oneTerm);
    } else if (axis.axis.active) {
      const fo = (alpha * time) / axis.axis.half ** 2;
      const coordinate = axis.coordinate === 'x' ? point.x : axis.coordinate === 'y' ? point.y : point.z;
      product *= thetaBody('wall', stationOnWall(axis.axis, coordinate), fo, axis.axis.bi, nTerms, oneTerm);
    }
  }
  return product;
}

function solveDistributed(
  _problem: Problem,
  assumptions: Assumptions,
  input: TransientInput,
  alpha: number,
  distributed: Distributed,
  nTerms: number,
  oneTerm: boolean,
  biotLumped: number | null,
  lumpedJustified: boolean,
): TransientSolution {
  const lengthScale = lengthScaleOf(distributed);
  const fo = (alpha * input.time) / lengthScale ** 2;
  const profile = buildProfile(distributed, input, alpha, oneTerm, nTerms);
  const history = buildHistory(distributed, input, alpha, oneTerm, nTerms, lengthScale);
  const fieldPack = buildField(distributed, assumptions, input, alpha, oneTerm, nTerms);
  const seriesCenter = centerTemperature(distributed, input, alpha, false, nTerms);
  const oneTermCenter = centerTemperature(distributed, input, alpha, true, 1);
  const longTime = longTimeCenter(distributed, input, alpha, nTerms, lengthScale);
  const checks: string[] = [];
  if (fo > 0.2) {
    checks.push(
      `Fourier number Fo = ${fo.toPrecision(4)} > 0.2. The one-term center temperature is ${oneTermCenter.toPrecision(5)} °C and the series center temperature is ${seriesCenter.toPrecision(5)} °C.`,
    );
  } else {
    checks.push(
      `Fourier number Fo = ${fo.toPrecision(4)}. Çengel recommends the one-term approximation for Fo > 0.2. The full series is the solution shown when the one-term approximation is not selected.`,
    );
  }
  checks.push(
    `At a long time the center temperature is ${longTime.toPrecision(5)} °C. The matching steady temperature is ${distributed.reference.toPrecision(5)} °C, because every exposed surface approaches the fluid temperature, or the specified surface temperature.`,
  );
  if (distributed.kind === 'product') {
    checks.push(
      'Each direction with heat transfer contributes its own one-dimensional factor. A direction whose faces are both adiabatic contributes a factor of 1, so the product reduces to the directions that still vary.',
    );
  }
  const biSeries = seriesBiot(distributed);
  const lambda1 = firstRoot(distributed);
  const theta0 = (seriesCenter - distributed.reference) / (input.Ti - distributed.reference || 1);
  const geometry = distributed.kind === 'wall' ? 'wall' : distributed.kind === 'cylinder' || distributed.kind === 'sphere' ? distributed.kind : null;
  if (geometry && Number.isFinite(lambda1) && Math.abs(input.Ti - distributed.reference) > 1e-9) {
    const ratio = heatRatio(geometry, theta0, lambda1);
    checks.push(`One-term heat-transfer fraction Q/Q_max ≈ ${ratio.toPrecision(4)}.`);
  }
  const method = distributed.kind === 'product' ? 'product' : oneTerm ? 'one-term' : 'series';
  return {
    status: 'unique',
    message:
      distributed.kind === 'product'
        ? `${distributed.label}. Each factor is the one-dimensional ${oneTerm ? 'one-term approximation' : 'series'}.`
        : oneTerm
          ? `One-term approximation${fo > 0.2 ? ', with Fo > 0.2' : '. Fo is not above 0.2, so the omitted terms are not yet negligible'}.`
          : `Full series with ${nTerms} terms. The one-term approximation is available for comparison.`,
    method,
    alpha,
    biotLumped,
    biotSeries: biSeries,
    fourier: fo,
    lumpedJustified,
    reference: distributed.reference,
    geometryLabel: distributed.kind === 'product' ? distributed.label : distributed.kind,
    profile,
    history,
    field: fieldPack?.field ?? null,
    fieldSize: fieldPack?.size ?? null,
    oneTermCenter,
    seriesCenter,
    checks,
    notes: [
      `α = k/(ρ c_p) = ${alpha.toExponential(3)} m²/s.`,
      lumpedJustified
        ? `Bi based on L_c = V/A_s is ${biotLumped?.toPrecision(3)}, below 0.1, so lumped analysis is also justified.`
        : biotLumped !== null
          ? `Bi based on L_c = V/A_s is ${biotLumped.toPrecision(3)}, so lumped analysis is not the recommended method.`
          : 'The series Biot number uses the half-thickness or the outer radius, not V/A_s.',
    ],
  };
}

function seriesBiot(distributed: Distributed): number | null {
  if (distributed.kind === 'wall') return distributed.axis.bi;
  if (distributed.kind === 'cylinder' || distributed.kind === 'sphere') return distributed.bi;
  const first = distributed.axes.find((axis) => (axis.geometry === 'wall' ? axis.axis.active : true));
  if (!first) return null;
  return first.geometry === 'wall' ? first.axis.bi : first.bi;
}

function firstRoot(distributed: Distributed): number {
  if (distributed.kind === 'wall') return rootsFor('wall', distributed.axis.bi, 1)[0];
  if (distributed.kind === 'cylinder') return rootsFor('cylinder', distributed.bi, 1)[0];
  if (distributed.kind === 'sphere') return rootsFor('sphere', distributed.bi, 1)[0];
  return Number.NaN;
}

/** Center temperature once the series has come within a small fraction of a degree of the steady value. */
function longTimeCenter(
  distributed: Distributed,
  input: TransientInput,
  alpha: number,
  nTerms: number,
  lengthScale: number,
): number {
  const tolerance = 0.005;
  let time = Math.max(input.time, (lengthScale * lengthScale) / alpha);
  let temperature = centerTemperature(distributed, { ...input, time }, alpha, false, nTerms);
  for (let step = 0; step < 48 && Math.abs(temperature - distributed.reference) > tolerance; step += 1) {
    time *= 1.5;
    temperature = centerTemperature(distributed, { ...input, time }, alpha, false, nTerms);
  }
  return temperature;
}

function lengthScaleOf(distributed: Distributed): number {
  if (distributed.kind === 'wall') return distributed.axis.half;
  if (distributed.kind === 'cylinder' || distributed.kind === 'sphere') return distributed.ro;
  let scale = 0;
  for (const axis of distributed.axes) {
    const value = axis.geometry === 'cylinder' ? axis.ro : axis.axis.active ? axis.axis.half : 0;
    scale = Math.max(scale, value);
  }
  return scale || 1;
}

function buildProfile(distributed: Distributed, input: TransientInput, alpha: number, oneTerm: boolean, nTerms: number): TransientSample[] {
  const samples: TransientSample[] = [];
  if (distributed.kind === 'wall' || (distributed.kind === 'product' && distributed.axes.every((axis) => axis.geometry === 'wall'))) {
    const length = distributed.kind === 'wall' ? distributed.axis.length : wallLength(distributed, 'x');
    for (let i = 0; i <= 60; i++) {
      const x = (length * i) / 60;
      const point = { ...centerPoint(distributed), x };
      samples.push({ x, T: temperatureAt(distributed, point, input.time, alpha, oneTerm, nTerms, input.Ti) });
    }
    return samples;
  }
  const ro = distributed.kind === 'cylinder' || distributed.kind === 'sphere' ? distributed.ro : cylinderRadius(distributed);
  for (let i = 0; i <= 60; i++) {
    const r = (ro * i) / 60;
    const point = { ...centerPoint(distributed), r, x: r };
    samples.push({ x: r, T: temperatureAt(distributed, point, input.time, alpha, oneTerm, nTerms, input.Ti) });
  }
  return samples;
}

function wallLength(distributed: Distributed, coordinate: 'x' | 'y' | 'z'): number {
  if (distributed.kind !== 'product') return 1;
  const axis = distributed.axes.find((item) => item.geometry === 'wall' && item.coordinate === coordinate);
  return axis && axis.geometry === 'wall' ? axis.axis.length : 1;
}

function cylinderRadius(distributed: Distributed): number {
  if (distributed.kind !== 'product') return 1;
  const axis = distributed.axes.find((item) => item.geometry === 'cylinder');
  return axis && axis.geometry === 'cylinder' ? axis.ro : 1;
}

function buildHistory(
  distributed: Distributed,
  input: TransientInput,
  alpha: number,
  oneTerm: boolean,
  nTerms: number,
  lengthScale: number,
): TimeSample[] {
  const tMax = Math.max(input.time * 1.8, (1.2 * lengthScale ** 2) / alpha);
  const center = centerPoint(distributed);
  const surface = surfacePoint(distributed);
  const history: TimeSample[] = [];
  for (let i = 0; i <= 48; i++) {
    const t = (tMax * i) / 48;
    history.push({
      t,
      center: temperatureAt(distributed, center, t, alpha, oneTerm, nTerms, input.Ti),
      surface: temperatureAt(distributed, surface, t, alpha, oneTerm, nTerms, input.Ti),
    });
  }
  return history;
}

function surfacePoint(distributed: Distributed): { x: number; y: number; z: number; r: number } {
  const center = centerPoint(distributed);
  if (distributed.kind === 'wall') return { ...center, x: distributed.axis.origin === 'high' ? 0 : distributed.axis.length };
  if (distributed.kind === 'cylinder' || distributed.kind === 'sphere') return { ...center, r: distributed.ro, x: distributed.ro };
  const ro = cylinderRadius(distributed);
  if (distributed.axes.some((axis) => axis.geometry === 'cylinder')) return { ...center, r: ro, x: ro };
  return { ...center, x: wallLength(distributed, 'x') };
}

function buildField(
  distributed: Distributed,
  assumptions: Assumptions,
  input: TransientInput,
  alpha: number,
  oneTerm: boolean,
  nTerms: number,
): { field: { x: number; y: number; T: number }[]; size: { nx: number; ny: number; xMax: number; yMax: number } } | null {
  if (assumptions.dimension === '1D' && distributed.kind !== 'product') return null;
  if (distributed.kind !== 'product') return null;
  const nx = 36;
  const ny = 28;
  const radial = distributed.axes.some((axis) => axis.geometry === 'cylinder');
  const xMax = radial ? cylinderRadius(distributed) : wallLength(distributed, 'x');
  const yMax = radial ? wallLength(distributed, 'z') : wallLength(distributed, 'y');
  const field: { x: number; y: number; T: number }[] = [];
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = (xMax * i) / nx;
      const y = (yMax * j) / ny;
      const point = radial
        ? { x, y: 0, z: y, r: x }
        : { x, y, z: assumptions.dimension === '3D' ? wallLength(distributed, 'z') / 2 : 0, r: 0 };
      field.push({ x, y, T: temperatureAt(distributed, point, input.time, alpha, oneTerm, nTerms, input.Ti) });
    }
  }
  return { field, size: { nx: nx + 1, ny: ny + 1, xMax, yMax } };
}

function solveSemiInfinite(problem: Problem, assumptions: Assumptions, input: TransientInput, alpha: number): TransientSolution {
  if (assumptions.coordinate !== 'cartesian' || assumptions.dimension !== '1D') {
    return unsupported(
      'The complementary-error-function solutions are for a semi-infinite solid with one plane surface, and temperature depending on x and t. Use the 1-D Cartesian setup and the semi-infinite body.',
      alpha,
    );
  }
  const surface = problem.left;
  if (surface.type !== 'temperature' && surface.type !== 'flux' && surface.type !== 'convection') {
    return unsupported(
      'A semi-infinite solid needs a specified surface temperature, a specified surface heat flux, or surface convection. An adiabatic surface leaves the solid at its initial temperature, which is the solution, but there is no penetration to plot.',
      alpha,
    );
  }
  const depth = Math.max(4 * Math.sqrt(alpha * Math.max(input.time, 1e-6)), 0.02);
  const profile: TransientSample[] = [];
  for (let i = 0; i <= 72; i++) {
    const x = (depth * i) / 72;
    profile.push({ x, T: semiInfiniteTemperature(x, input.time, alpha, problem.k, input.Ti, surface) });
  }
  const history: TimeSample[] = [];
  const tMax = Math.max(input.time * 1.8, 30);
  const probe = depth / 4;
  for (let i = 0; i <= 48; i++) {
    const t = (tMax * i) / 48;
    history.push({
      t,
      center: semiInfiniteTemperature(probe, t, alpha, problem.k, input.Ti, surface),
      surface: semiInfiniteTemperature(0, Math.max(t, 1e-8), alpha, problem.k, input.Ti, surface),
    });
  }
  const checks: string[] = [];
  if (surface.type === 'temperature' && input.time > 0) {
    const eta = 1;
    const x = 2 * Math.sqrt(alpha * input.time);
    const T = semiInfiniteTemperature(x, input.time, alpha, problem.k, input.Ti, surface);
    const expected = input.Ti + (surface.T - input.Ti) * erfc(eta);
    checks.push(
      `At x = 2√(αt), η = 1 and erfc(1) = 0.1573. The solution gives T = ${T.toPrecision(5)} °C, and the complementary-error-function value is ${expected.toPrecision(5)} °C.`,
    );
  } else {
    checks.push('The surface temperature and the interior temperature are both drawn from the complementary-error-function solution for this surface condition.');
  }
  checks.push('A semi-infinite solid does not approach a finite-body steady profile. Far from the surface the temperature stays at T_i.');
  return {
    status: 'unique',
    message:
      surface.type === 'temperature'
        ? 'Semi-infinite solid with a specified surface temperature. The temperature uses the complementary error function.'
        : surface.type === 'flux'
          ? 'Semi-infinite solid with a specified surface heat flux. The temperature uses the complementary error function.'
          : 'Semi-infinite solid with surface convection. The temperature uses the complementary error function.',
    method: 'semi-infinite',
    alpha,
    biotLumped: null,
    biotSeries: surface.type === 'convection' ? null : null,
    fourier: null,
    lumpedJustified: false,
    reference: surface.type === 'convection' ? surface.Tinf : surface.type === 'temperature' ? surface.T : null,
    geometryLabel: 'semi-infinite solid',
    profile,
    history,
    field: null,
    fieldSize: null,
    oneTermCenter: null,
    seriesCenter: null,
    checks,
    notes: [`Plotted depth is about 4√(αt) = ${depth.toPrecision(3)} m. Beyond that depth the temperature is still close to T_i.`],
  };
}

export function transientTemperature(
  problem: Problem,
  assumptions: Assumptions,
  input: TransientInput,
  point: { x: number; y?: number; z?: number; r?: number },
): number | null {
  const solution = solveTransient(problem, assumptions, input);
  if (solution.status !== 'unique') return null;
  // Recompute from the classifier so a single point does not depend on the sampled grid.
  const alpha = solution.alpha;
  if (solution.method === 'semi-infinite') {
    return semiInfiniteTemperature(point.x, input.time, alpha, problem.k, input.Ti, problem.left);
  }
  if (solution.method === 'lumped') return solution.profile[0]?.T ?? null;
  const distributed = classifyDistributed(problem, assumptions);
  if (typeof distributed === 'string') return null;
  return temperatureAt(
    distributed,
    { x: point.x, y: point.y ?? 0, z: point.z ?? 0, r: point.r ?? point.x },
    input.time,
    alpha,
    input.method === 'one-term',
    input.nTerms,
    input.Ti,
  );
}
