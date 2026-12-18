import type { BoundaryCondition, FaceId, Problem } from '../types';
import { specifiedQx } from './solve';
import { boundary3 } from './sov3d';

/**
 * Second-order finite-difference check for the Cartesian block.
 * Used only as an independent comparison with the double Fourier series.
 * Boundary derivatives use a one-sided stencil so a convection or flux face
 * stays consistent with Çengel’s sign convention.
 */

export interface FdGrid3D {
  nx: number;
  ny: number;
  nz: number;
  T: number[][][];
  x: (i: number) => number;
  y: (j: number) => number;
  z: (k: number) => number;
}

function axisFlux(face: FaceId, bc: BoundaryCondition): number | null {
  return specifiedQx(face, bc);
}

function faceValue(face: FaceId, problem: Problem, inward: number, delta: number, k: number): number {
  const bc = boundary3(problem, face);
  if (bc.type === 'temperature') return bc.T;
  const low = face === 'left' || face === 'bottom' || face === 'back';
  if (bc.type === 'convection') {
    return (k * inward + bc.h * delta * bc.Tinf) / (k + bc.h * delta);
  }
  const flux = axisFlux(face, bc) ?? 0;
  if (low) return inward + (flux * delta) / k;
  return inward - (flux * delta) / k;
}

export function finiteDifference3D(problem: Problem, nx = 15, ny = 13, nz = 11, iterations = 2500): FdGrid3D {
  const L = problem.L;
  const H = problem.H ?? 0;
  const W = problem.W ?? 0;
  const dx = L / (nx - 1);
  const dy = H / (ny - 1);
  const dz = W / (nz - 1);
  const T = Array.from({ length: nx }, () => Array.from({ length: ny }, () => Array<number>(nz).fill(20)));
  const k = problem.k;
  const source = problem.eGen / k;
  const ix = 1 / (dx * dx);
  const iy = 1 / (dy * dy);
  const iz = 1 / (dz * dz);
  const denom = 2 * (ix + iy + iz);

  const applyFixed = () => {
    for (let j = 0; j < ny; j++) {
      for (let m = 0; m < nz; m++) {
        if (boundary3(problem, 'left').type === 'temperature') T[0][j][m] = (boundary3(problem, 'left') as { T: number }).T;
        if (boundary3(problem, 'right').type === 'temperature') T[nx - 1][j][m] = (boundary3(problem, 'right') as { T: number }).T;
      }
    }
    for (let i = 0; i < nx; i++) {
      for (let m = 0; m < nz; m++) {
        if (boundary3(problem, 'bottom').type === 'temperature') T[i][0][m] = (boundary3(problem, 'bottom') as { T: number }).T;
        if (boundary3(problem, 'top').type === 'temperature') T[i][ny - 1][m] = (boundary3(problem, 'top') as { T: number }).T;
      }
    }
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < ny; j++) {
        if (boundary3(problem, 'back').type === 'temperature') T[i][j][0] = (boundary3(problem, 'back') as { T: number }).T;
        if (boundary3(problem, 'front').type === 'temperature') T[i][j][nz - 1] = (boundary3(problem, 'front') as { T: number }).T;
      }
    }
  };

  applyFixed();

  for (let iter = 0; iter < iterations; iter++) {
    for (let i = 1; i < nx - 1; i++) {
      for (let j = 1; j < ny - 1; j++) {
        for (let m = 1; m < nz - 1; m++) {
          T[i][j][m] =
            ((T[i + 1][j][m] + T[i - 1][j][m]) * ix +
              (T[i][j + 1][m] + T[i][j - 1][m]) * iy +
              (T[i][j][m + 1] + T[i][j][m - 1]) * iz +
              source) /
            denom;
        }
      }
    }

    for (let j = 1; j < ny - 1; j++) {
      for (let m = 1; m < nz - 1; m++) {
        T[0][j][m] = faceValue('left', problem, T[1][j][m], dx, k);
        T[nx - 1][j][m] = faceValue('right', problem, T[nx - 2][j][m], dx, k);
      }
    }
    for (let i = 1; i < nx - 1; i++) {
      for (let m = 1; m < nz - 1; m++) {
        T[i][0][m] = faceValue('bottom', problem, T[i][1][m], dy, k);
        T[i][ny - 1][m] = faceValue('top', problem, T[i][ny - 2][m], dy, k);
      }
    }
    for (let i = 1; i < nx - 1; i++) {
      for (let j = 1; j < ny - 1; j++) {
        T[i][j][0] = faceValue('back', problem, T[i][j][1], dz, k);
        T[i][j][nz - 1] = faceValue('front', problem, T[i][j][nz - 2], dz, k);
      }
    }

    // Edges and corners: average the free-face updates, or use a specified temperature.
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < ny; j++) {
        for (let m = 0; m < nz; m++) {
          const onX = i === 0 || i === nx - 1;
          const onY = j === 0 || j === ny - 1;
          const onZ = m === 0 || m === nz - 1;
          const hits = Number(onX) + Number(onY) + Number(onZ);
          if (hits < 2) continue;
          const faces: FaceId[] = [];
          if (i === 0) faces.push('left');
          if (i === nx - 1) faces.push('right');
          if (j === 0) faces.push('bottom');
          if (j === ny - 1) faces.push('top');
          if (m === 0) faces.push('back');
          if (m === nz - 1) faces.push('front');
          const temps = faces
            .map((face) => boundary3(problem, face))
            .filter((bc): bc is { type: 'temperature'; T: number } => bc.type === 'temperature');
          if (temps.length >= 2 && temps.some((bc) => Math.abs(bc.T - temps[0].T) > 1e-12)) {
            T[i][j][m] = temps.reduce((sum, bc) => sum + bc.T, 0) / temps.length;
            continue;
          }
          if (temps.length >= 1) {
            T[i][j][m] = temps[0].T;
            continue;
          }
          const updates = faces.map((face) => {
            const inwardI = face === 'left' ? 1 : face === 'right' ? nx - 2 : i;
            const inwardJ = face === 'bottom' ? 1 : face === 'top' ? ny - 2 : j;
            const inwardM = face === 'back' ? 1 : face === 'front' ? nz - 2 : m;
            const delta = face === 'left' || face === 'right' ? dx : face === 'bottom' || face === 'top' ? dy : dz;
            return faceValue(face, problem, T[inwardI][inwardJ][inwardM], delta, k);
          });
          T[i][j][m] = updates.reduce((sum, value) => sum + value, 0) / updates.length;
        }
      }
    }
    applyFixed();
  }

  return {
    nx,
    ny,
    nz,
    T,
    x: (i) => (i * L) / (nx - 1),
    y: (j) => (j * H) / (ny - 1),
    z: (m) => (m * W) / (nz - 1),
  };
}
