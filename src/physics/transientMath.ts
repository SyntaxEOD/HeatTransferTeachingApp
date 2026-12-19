/**
 * Complementary error function, plane-wall, cylinder, and sphere
 * eigenvalues, and the one-term coefficients Çengel uses for
 * transient conduction.
 */

import { besselJ } from './special';

/** erfc(η) = 1 − erf(η). Accurate enough for the semi-infinite solutions. */
export function erfc(eta: number): number {
  if (!Number.isFinite(eta)) return eta > 0 ? 0 : 2;
  const sign = eta < 0 ? -1 : 1;
  const x = Math.abs(eta);
  // Numerical Recipes erfcc. Fractional error below 1.2e-7.
  const t = 1 / (1 + 0.5 * x);
  const tau =
    t *
    Math.exp(
      -x * x -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))),
    );
  const positive = tau;
  return sign >= 0 ? positive : 2 - positive;
}

export function erf(eta: number): number {
  return 1 - erfc(eta);
}

function bisect(fn: (x: number) => number, lo: number, hi: number): number {
  let a = lo;
  let b = hi;
  let fa = fn(a);
  for (let i = 0; i < 80; i++) {
    const mid = 0.5 * (a + b);
    const fm = fn(mid);
    if (!Number.isFinite(fm)) {
      b = mid;
      continue;
    }
    if (fa === 0) return a;
    if (fa * fm <= 0) {
      b = mid;
    } else {
      a = mid;
      fa = fm;
    }
    if (b - a < 1e-12) break;
  }
  return 0.5 * (a + b);
}

/** Roots of λ tan λ = Bi on a plane wall. Bi = ∞ gives λ_n = (2n − 1)π/2. */
export function planeWallRoots(bi: number, count: number): number[] {
  const roots: number[] = [];
  if (!Number.isFinite(bi) || bi > 1e8) {
    for (let n = 1; n <= count; n++) roots.push(((2 * n - 1) * Math.PI) / 2);
    return roots;
  }
  if (bi <= 0) {
    for (let n = 1; n <= count; n++) roots.push((n - 1) * Math.PI);
    return roots;
  }
  for (let n = 1; n <= count; n++) {
    const lo = (n - 1) * Math.PI + 1e-10;
    const hi = (n - 0.5) * Math.PI - 1e-8;
    roots.push(bisect((lambda) => lambda * Math.tan(lambda) - bi, lo, hi));
  }
  return roots;
}

/** Roots of λ J_1(λ) − Bi J_0(λ) = 0. Bi = ∞ gives the zeros of J_0. */
export function cylinderRoots(bi: number, count: number): number[] {
  const roots: number[] = [];
  const infinite = !Number.isFinite(bi) || bi > 1e8;
  let cursor = 1e-6;
  for (let n = 1; n <= count; n++) {
    const fn = infinite
      ? (lambda: number) => besselJ(0, lambda)
      : (lambda: number) => lambda * besselJ(1, lambda) - bi * besselJ(0, lambda);
    let lo = cursor;
    let hi = cursor + 0.05;
    let guard = 0;
    while (fn(lo) * fn(hi) > 0 && guard < 400) {
      lo = hi;
      hi += 0.05;
      guard += 1;
    }
    const root = bisect(fn, lo, hi);
    roots.push(root);
    cursor = root + 0.05;
  }
  return roots;
}

/**
 * Roots of 1 − λ cot λ = Bi, written as λ cos λ − (1 − Bi) sin λ = 0.
 * Bi = ∞ gives λ_n = nπ.
 */
export function sphereRoots(bi: number, count: number): number[] {
  const roots: number[] = [];
  if (!Number.isFinite(bi) || bi > 1e8) {
    for (let n = 1; n <= count; n++) roots.push(n * Math.PI);
    return roots;
  }
  for (let n = 1; n <= count; n++) {
    const lo = (n - 1) * Math.PI + 1e-8;
    const hi = n * Math.PI - 1e-8;
    roots.push(
      bisect((lambda) => lambda * Math.cos(lambda) - (1 - bi) * Math.sin(lambda), lo, hi),
    );
  }
  return roots;
}

export function planeWallAn(lambda: number): number {
  const denom = 2 * lambda + Math.sin(2 * lambda);
  if (Math.abs(denom) < 1e-14) return 0;
  return (4 * Math.sin(lambda)) / denom;
}

export function cylinderAn(lambda: number): number {
  const j0 = besselJ(0, lambda);
  const j1 = besselJ(1, lambda);
  const denom = lambda * (j0 * j0 + j1 * j1);
  if (Math.abs(denom) < 1e-14) return 0;
  return (2 * j1) / denom;
}

export function sphereAn(lambda: number): number {
  const denom = 2 * lambda - Math.sin(2 * lambda);
  if (Math.abs(denom) < 1e-14) return 0;
  return (4 * (Math.sin(lambda) - lambda * Math.cos(lambda))) / denom;
}

export type HeislerGeometry = 'wall' | 'cylinder' | 'sphere';

export function rootsFor(geometry: HeislerGeometry, bi: number, count: number): number[] {
  if (geometry === 'wall') return planeWallRoots(bi, count);
  if (geometry === 'cylinder') return cylinderRoots(bi, count);
  return sphereRoots(bi, count);
}

export function coefficientFor(geometry: HeislerGeometry, lambda: number): number {
  if (geometry === 'wall') return planeWallAn(lambda);
  if (geometry === 'cylinder') return cylinderAn(lambda);
  return sphereAn(lambda);
}

/** Spatial factor at dimensionless station X = x/L or r/r_o. */
export function shapeFactor(geometry: HeislerGeometry, lambda: number, station: number): number {
  if (geometry === 'wall') return Math.cos(lambda * station);
  if (geometry === 'cylinder') return besselJ(0, lambda * station);
  const arg = lambda * station;
  if (Math.abs(arg) < 1e-8) return 1;
  return Math.sin(arg) / arg;
}
