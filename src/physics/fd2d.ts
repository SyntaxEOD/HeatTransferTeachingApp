import type { BoundaryCondition, FaceId, Problem } from '../types';
import { specifiedQx } from './solve';

/**
 * Second-order finite-difference check for the rectangle.
 * Used only as an independent comparison with the separation-of-variables field.
 * Boundary derivatives use a one-sided stencil so a convection or flux edge
 * stays consistent with Çengel’s sign convention.
 */

function bcOf(problem: Problem, face: FaceId): BoundaryCondition {
  if (face === 'left') return problem.left;
  if (face === 'right') return problem.right;
  if (face === 'bottom') return problem.bottom ?? { type: 'insulated' };
  return problem.top ?? { type: 'insulated' };
}

function axisFlux(face: FaceId, bc: BoundaryCondition): number | null {
  return specifiedQx(face, bc);
}

export interface FdGrid {
  nx: number;
  ny: number;
  L: number;
  H: number;
  T: number[][];
  x: (i: number) => number;
  y: (j: number) => number;
}

export function finiteDifference2D(problem: Problem, nx = 41, ny = 33, iterations = 8000): FdGrid {
  const L = problem.L;
  const H = problem.H ?? 0;
  const dx = L / (nx - 1);
  const dy = H / (ny - 1);
  const T = Array.from({ length: nx }, () => Array<number>(ny).fill(20));
  const k = problem.k;
  const source = problem.eGen / k;

  const applyFixed = () => {
    for (let j = 0; j < ny; j++) {
      if (bcOf(problem, 'left').type === 'temperature') T[0][j] = (bcOf(problem, 'left') as { T: number }).T;
      if (bcOf(problem, 'right').type === 'temperature') T[nx - 1][j] = (bcOf(problem, 'right') as { T: number }).T;
    }
    for (let i = 0; i < nx; i++) {
      if (bcOf(problem, 'bottom').type === 'temperature') T[i][0] = (bcOf(problem, 'bottom') as { T: number }).T;
      if (bcOf(problem, 'top').type === 'temperature') T[i][ny - 1] = (bcOf(problem, 'top') as { T: number }).T;
    }
  };

  applyFixed();

  const idx = (i: number, j: number) => T[i][j];

  for (let iter = 0; iter < iterations; iter++) {
    for (let i = 1; i < nx - 1; i++) {
      for (let j = 1; j < ny - 1; j++) {
        T[i][j] =
          ((idx(i + 1, j) + idx(i - 1, j)) / (dx * dx) +
            (idx(i, j + 1) + idx(i, j - 1)) / (dy * dy) +
            source) /
          (2 / (dx * dx) + 2 / (dy * dy));
      }
    }

    for (let j = 1; j < ny - 1; j++) {
      T[0][j] = edgeValue('left', problem, T[1][j], dx, k);
      T[nx - 1][j] = edgeValue('right', problem, T[nx - 2][j], dx, k);
    }
    for (let i = 1; i < nx - 1; i++) {
      T[i][0] = edgeValue('bottom', problem, T[i][1], dy, k);
      T[i][ny - 1] = edgeValue('top', problem, T[i][ny - 2], dy, k);
    }

    // Corners: average the two adjacent edge updates when both edges are free.
    T[0][0] = cornerValue(problem, T, 0, 0, 1, 0, 0, 1, dx, dy, k);
    T[nx - 1][0] = cornerValue(problem, T, nx - 1, 0, nx - 2, 0, nx - 1, 1, dx, dy, k);
    T[0][ny - 1] = cornerValue(problem, T, 0, ny - 1, 1, ny - 1, 0, ny - 2, dx, dy, k);
    T[nx - 1][ny - 1] = cornerValue(problem, T, nx - 1, ny - 1, nx - 2, ny - 1, nx - 1, ny - 2, dx, dy, k);
    applyFixed();
  }

  return {
    nx,
    ny,
    L,
    H,
    T,
    x: (i) => (i * L) / (nx - 1),
    y: (j) => (j * H) / (ny - 1),
  };
}

function edgeValue(
  face: FaceId,
  problem: Problem,
  inward: number,
  delta: number,
  k: number,
): number {
  const bc = bcOf(problem, face);
  if (bc.type === 'temperature') return bc.T;
  const low = face === 'left' || face === 'bottom';
  if (bc.type === 'convection') {
    // Low face: −k (T_in − T_s)/Δ_inward? Use the axis derivative.
    // One-sided: low face ∂T/∂axis ≈ (T_in − T_s)/δ, and q_axis = −k ∂T/∂axis.
    // Low convection: q_axis = h (T∞ − T_s) ⇒ −k (T_in − T_s)/δ = h (T∞ − T_s)
    // High convection: q_axis = h (T_s − T∞) ⇒ −k (T_s − T_in)/δ = h (T_s − T∞)
    if (low) {
      // −k (Tin − Ts)/δ = h (Tinf − Ts)
      // −k Tin + k Ts = h δ Tinf − h δ Ts
      // Ts (k + h δ) = k Tin + h δ Tinf
      return (k * inward + bc.h * delta * bc.Tinf) / (k + bc.h * delta);
    }
    // −k (Ts − Tin)/δ = h (Ts − Tinf)
    // −k Ts + k Tin = h δ Ts − h δ Tinf
    // Ts (k + h δ) = k Tin + h δ Tinf
    return (k * inward + bc.h * delta * bc.Tinf) / (k + bc.h * delta);
  }
  const flux = axisFlux(face, bc) ?? 0;
  // q_axis = −k ∂T/∂axis = flux
  // low: −k (Tin − Ts)/δ = flux ⇒ Ts = Tin + flux δ / k
  // high: −k (Ts − Tin)/δ = flux ⇒ −Ts + Tin = flux δ / k ⇒ Ts = Tin − flux δ / k
  if (low) return inward + (flux * delta) / k;
  return inward - (flux * delta) / k;
}

function cornerValue(
  problem: Problem,
  T: number[][],
  i: number,
  j: number,
  iIn: number,
  jIn: number,
  iIn2: number,
  jIn2: number,
  dx: number,
  dy: number,
  k: number,
): number {
  const faces: FaceId[] = [];
  if (i === 0) faces.push('left');
  if (i === T.length - 1) faces.push('right');
  if (j === 0) faces.push('bottom');
  if (j === T[0].length - 1) faces.push('top');
  const temps = faces
    .map((face) => bcOf(problem, face))
    .filter((bc): bc is { type: 'temperature'; T: number } => bc.type === 'temperature');
  if (temps.length === 2 && Math.abs(temps[0].T - temps[1].T) > 1e-12) {
    return 0.5 * (temps[0].T + temps[1].T);
  }
  if (temps.length >= 1) return temps[0].T;
  const a = edgeValue(faces[0], problem, T[iIn][jIn], faces[0] === 'left' || faces[0] === 'right' ? dx : dy, k);
  const b = edgeValue(faces[1], problem, T[iIn2][jIn2], faces[1] === 'left' || faces[1] === 'right' ? dx : dy, k);
  return 0.5 * (a + b);
}
