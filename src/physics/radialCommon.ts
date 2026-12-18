import type { BoundaryCondition, FaceId, Problem } from '../types';
import { isNeumann, specifiedQx, type SolveStatus } from './solve';

export type Homogeneous =
  | { kind: 'dirichlet' }
  | { kind: 'neumann' }
  | { kind: 'robin'; h: number };

export interface RadialBalance {
  tex: string;
  residual: number;
  readout: string;
  note: string;
}

export interface RadialSolution {
  status: SolveStatus;
  message: string;
  nTerms: number;
  layout: 'rz' | 'rphi' | 'rphiz' | 'rtheta' | 'rthetaphi';
  field: {
    T: (...coords: number[]) => number;
  } | null;
  balance: RadialBalance | null;
  particularTex: string | null;
  changedBoundaries: string[];
  notes: string[];
  allFlux: boolean;
  eigenfunctions: string;
}

export function homogeneousOf(bc: BoundaryCondition): Homogeneous {
  if (bc.type === 'temperature') return { kind: 'dirichlet' };
  if (bc.type === 'convection') return { kind: 'robin', h: bc.h };
  return { kind: 'neumann' };
}

export function bcOf(problem: Problem, face: FaceId): BoundaryCondition {
  if (face === 'left') return problem.left;
  if (face === 'right') return problem.right;
  if (face === 'bottom') return problem.bottom ?? { type: 'insulated' };
  if (face === 'top') return problem.top ?? { type: 'insulated' };
  if (face === 'back') return problem.back ?? { type: 'insulated' };
  return problem.front ?? { type: 'insulated' };
}

export function closedFace(bc: BoundaryCondition): boolean {
  return bc.type === 'insulated' || bc.type === 'symmetry';
}

export function formatResidual(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 100000) return value.toExponential(3);
  const digits = abs >= 100 ? 2 : 4;
  const text = value.toFixed(digits);
  return text.includes('.') ? text.replace(/\.?0+$/, '') : text;
}

export function simpson(fn: (s: number) => number, a: number, b: number, intervals: number): number {
  const n = intervals % 2 === 0 ? intervals : intervals + 1;
  const ds = (b - a) / n;
  let sum = fn(a) + fn(b);
  for (let i = 1; i < n; i++) sum += fn(a + i * ds) * (i % 2 === 0 ? 2 : 4);
  return (sum * ds) / 3;
}

export function radii(problem: Problem): { r1: number; r2: number; solid: boolean } {
  const solid = problem.geometry === 'solid';
  const r2 = problem.r2 ?? problem.L;
  const r1 = solid ? 0 : (problem.r1 ?? r2 / 2);
  return { r1, r2, solid };
}

export function cylinderLength(problem: Problem): number {
  return problem.H ?? 0.2;
}

export function phiSpan(problem: Problem): number {
  return problem.phiMax ?? Math.PI * 2;
}

export function thetaSpan(problem: Problem): number {
  return problem.thetaMax ?? Math.PI;
}

export function fullTurn(problem: Problem): boolean {
  return phiSpan(problem) >= Math.PI * 2 - 1e-9;
}

export function fullSphere(problem: Problem): boolean {
  return thetaSpan(problem) >= Math.PI - 1e-9;
}

/** Axis flux with Çengel's sign: low face, heat into the material is a positive axis flux. */
export function faceFlux(face: FaceId, bc: BoundaryCondition): number | null {
  return specifiedQx(face, bc);
}

export function validateRadialMulti(problem: Problem, faces: FaceId[]): string | null {
  const { r1, r2, solid } = radii(problem);
  if (!(problem.k > 0) || !Number.isFinite(problem.k)) return 'Conductivity k has to be positive.';
  if (!Number.isFinite(problem.eGen)) return 'Volumetric generation has to be a finite number.';
  if (!(r2 > r1) || !Number.isFinite(r2)) {
    return solid ? 'The outer radius has to be positive.' : 'The outer radius has to be greater than the inner radius.';
  }
  if (!solid && !(r1 > 0)) return 'A hollow body needs an inner radius greater than zero.';
  for (const face of faces) {
    if (solid && face === 'left') continue;
    const bc = bcOf(problem, face);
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

export function allNeumann(problem: Problem, faces: FaceId[], solid: boolean): boolean {
  return faces.every((face) => (solid && face === 'left') || isNeumann(bcOf(problem, face)));
}

export function particularCylinder(problem: Problem, r: number): number {
  return -(problem.eGen / (4 * problem.k)) * r * r;
}

export function particularSphere(problem: Problem, r: number): number {
  return -(problem.eGen / (6 * problem.k)) * r * r;
}

export function emptySolution(
  layout: RadialSolution['layout'],
  nTerms: number,
  eigenfunctions: string,
): Omit<RadialSolution, 'status' | 'message'> {
  return {
    nTerms,
    layout,
    field: null,
    balance: null,
    particularTex: null,
    changedBoundaries: [],
    notes: [],
    allFlux: false,
    eigenfunctions,
  };
}
