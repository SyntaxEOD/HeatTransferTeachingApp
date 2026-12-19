import { describe, expect, it } from 'vitest';
import { field, solve } from './solve';
import { finiteCylinderProblem, solveCylRZ } from './cylrz';

describe('cylindrical T(r, z)', () => {
  it('reduces to the 1-D cylinder when both ends are insulated', () => {
    const problem = finiteCylinderProblem({
      geometry: 'hollow',
      r1: 0.03,
      r2: 0.06,
      H: 0.16,
      k: 4,
      eGen: 0,
      left: { type: 'temperature', T: 120 },
      right: { type: 'convection', h: 20, Tinf: 25 },
      bottom: { type: 'insulated' },
      top: { type: 'insulated' },
    });
    const one = solve(problem);
    const two = solveCylRZ(problem, 24);
    expect(two.status).toBe('unique');
    const shape = field(problem, one.C1!, one.C2!);
    expect(two.field!.T(0.045, 0.08)).toBeCloseTo(shape.T(0.045), 5);
  });

  it('stays between the cold outer surface and a hotter end on a solid cylinder', () => {
    const problem = finiteCylinderProblem({
      geometry: 'solid',
      r2: 0.05,
      H: 0.12,
      k: 8,
      left: { type: 'symmetry' },
      right: { type: 'temperature', T: 20 },
      bottom: { type: 'temperature', T: 20 },
      top: { type: 'temperature', T: 120 },
    });
    const solved = solveCylRZ(problem, 30);
    expect(solved.status).toBe('unique');
    const mid = solved.field!.T(0.02, 0.06);
    expect(mid).toBeGreaterThan(20);
    expect(mid).toBeLessThan(120);
    const nearTop = solved.field!.T(0.02, 0.11);
    const nearBottom = solved.field!.T(0.02, 0.01);
    expect(nearTop).toBeGreaterThan(nearBottom);
    // Temporary print so the series can be checked against a later finite-difference field.
    expect(solved.field!.T(0.0495, 0.06)).toBeLessThan(28);
    expect(solved.field!.T(0.02, 0.118)).toBeGreaterThan(90);
  });

  it('raises the interior of a finite cylinder with generation above the cold surfaces', () => {
    const problem = finiteCylinderProblem({
      geometry: 'solid',
      r2: 0.05,
      H: 0.12,
      k: 8,
      eGen: 180000,
      left: { type: 'symmetry' },
      right: { type: 'temperature', T: 20 },
      bottom: { type: 'temperature', T: 20 },
      top: { type: 'temperature', T: 20 },
    });
    const solved = solveCylRZ(problem, 24);
    expect(solved.status).toBe('unique');
    expect(solved.particularTex).toMatch(/4k/);
    expect(solved.changedBoundaries.length).toBeGreaterThan(0);
    expect(solved.field!.T(0.01, 0.06)).toBeGreaterThan(24);
    expect(solved.field!.T(0.049, 0.06)).toBeLessThan(24);
  });

  it('matches the 1-D cylinder with generation when the ends are insulated', () => {
    const problem = finiteCylinderProblem({
      geometry: 'solid',
      r2: 0.05,
      H: 0.1,
      k: 10,
      eGen: 200000,
      left: { type: 'symmetry' },
      right: { type: 'convection', h: 40, Tinf: 30 },
      bottom: { type: 'insulated' },
      top: { type: 'symmetry' },
    });
    const one = solve(problem);
    const two = solveCylRZ(problem, 20);
    expect(two.field!.T(0.02, 0.04)).toBeCloseTo(field(problem, one.C1!, one.C2!).T(0.02), 5);
  });

  it('converges as the Bessel term count grows', () => {
    const problem = finiteCylinderProblem({
      geometry: 'solid',
      r2: 0.05,
      H: 0.12,
      k: 8,
      left: { type: 'symmetry' },
      right: { type: 'temperature', T: 20 },
      bottom: { type: 'temperature', T: 20 },
      top: { type: 'temperature', T: 120 },
    });
    const coarse = solveCylRZ(problem, 4).field!.T(0.02, 0.06);
    const fine = solveCylRZ(problem, 28).field!.T(0.02, 0.06);
    const finer = solveCylRZ(problem, 40).field!.T(0.02, 0.06);
    expect(Math.abs(finer - fine)).toBeLessThan(Math.abs(fine - coarse) + 1e-6);
  });

  it('is symmetric about mid-length when both ends share a temperature', () => {
    const problem = finiteCylinderProblem({
      geometry: 'solid',
      r2: 0.05,
      H: 0.12,
      k: 8,
      left: { type: 'symmetry' },
      right: { type: 'temperature', T: 80 },
      bottom: { type: 'temperature', T: 20 },
      top: { type: 'temperature', T: 20 },
    });
    const solved = solveCylRZ(problem, 30);
    expect(solved.field!.T(0.02, 0.03)).toBeCloseTo(solved.field!.T(0.02, 0.09), 2);
  });

  it('refuses an open all-flux balance and frees the constant when the balance closes', () => {
    const open = finiteCylinderProblem({
      geometry: 'hollow',
      r1: 0.03,
      r2: 0.06,
      H: 0.1,
      k: 2,
      left: { type: 'flux', q: 1000, direction: 'into' },
      right: { type: 'insulated' },
      bottom: { type: 'insulated' },
      top: { type: 'insulated' },
    });
    expect(solveCylRZ(open, 12).status).toBe('nosolution');

    const closed = finiteCylinderProblem({
      geometry: 'solid',
      r2: 0.05,
      H: 0.1,
      k: 4,
      eGen: 0,
      left: { type: 'symmetry' },
      right: { type: 'flux', q: 500, direction: 'out' },
      bottom: { type: 'flux', q: 2000, direction: 'into' },
      top: { type: 'insulated' },
    });
    const solved = solveCylRZ(closed, 12, 40);
    expect(solved.status).toBe('nonunique');
    const again = solveCylRZ(closed, 12, 55);
    expect(again.field!.T(0.02, 0.05) - solved.field!.T(0.02, 0.05)).toBeCloseTo(15, 4);
  });

  it('agrees with an axisymmetric finite-difference field inside a hot-top cylinder', () => {
    const problem = finiteCylinderProblem({
      geometry: 'solid',
      r2: 0.05,
      H: 0.12,
      k: 8,
      left: { type: 'symmetry' },
      right: { type: 'temperature', T: 20 },
      bottom: { type: 'temperature', T: 20 },
      top: { type: 'temperature', T: 120 },
    });
    const series = solveCylRZ(problem, 36);
    const fd = axisymmetricFd(problem, 25, 29);
    let max = 0;
    for (let i = 2; i < fd.nr - 2; i++) {
      for (let j = 2; j < fd.nz - 2; j++) {
        const err = Math.abs(series.field!.T(fd.r(i), fd.z(j)) - fd.T[i][j]);
        if (err > max) max = err;
      }
    }
    expect(max).toBeLessThan(2.5);
  });
});

function axisymmetricFd(problem: ReturnType<typeof finiteCylinderProblem>, nr: number, nz: number) {
  const r2 = problem.r2 ?? 0.05;
  const H = problem.H ?? 0.12;
  const dr = r2 / (nr - 1);
  const dz = H / (nz - 1);
  const T = Array.from({ length: nr }, () => Array<number>(nz).fill(40));
  for (let iter = 0; iter < 4000; iter++) {
    for (let j = 0; j < nz; j++) {
      T[0][j] = T[1][j];
      T[nr - 1][j] = 20;
    }
    for (let i = 0; i < nr; i++) {
      T[i][0] = 20;
      T[i][nz - 1] = 120;
    }
    for (let i = 1; i < nr - 1; i++) {
      const r = i * dr;
      for (let j = 1; j < nz - 1; j++) {
        const rr = (T[i + 1][j] - 2 * T[i][j] + T[i - 1][j]) / (dr * dr);
        const radial = (T[i + 1][j] - T[i - 1][j]) / (2 * dr * r);
        const zz = (T[i][j + 1] - 2 * T[i][j] + T[i][j - 1]) / (dz * dz);
        T[i][j] += 0.15 * (rr + radial + zz) * (dr * dr);
      }
    }
  }
  return {
    nr,
    nz,
    T,
    r: (i: number) => i * dr,
    z: (j: number) => j * dz,
  };
}
