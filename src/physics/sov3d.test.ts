import { describe, expect, it } from 'vitest';
import { finiteDifference3D } from './fd3d';
import { field, solve } from './solve';
import { buildDerivation3D } from './derive3d';
import { rectangleProblem, solve2D } from './sov2d';
import { blockProblem, DEFAULT_MODES_3D, displayTemperature3D, solve3D } from './sov3d';
import type { Problem } from '../types';

/** Five faces at 0, top at Ttop. Double sine series, odd modes. */
function classicBlock(x: number, y: number, z: number, L: number, H: number, _W: number, Ttop: number, terms: number): number {
  let sum = 0;
  for (let m = 1; m <= 2 * terms; m += 2) {
    for (let n = 1; n <= 2 * terms; n += 2) {
      const lambda = (m * Math.PI) / L;
      const mu = (n * Math.PI) / H;
      const gamma = Math.hypot(lambda, mu);
      sum +=
        (16 / (m * n * Math.PI * Math.PI)) *
        (Math.sinh(gamma * y) / Math.sinh(gamma * H)) *
        Math.sin(lambda * x) *
        Math.sin(mu * z);
    }
  }
  return Ttop * sum;
}

function interiorError(problem: Problem, nTerms: number): number {
  const series = solve3D(problem, nTerms);
  const grid = finiteDifference3D(problem, 13, 11, 9, 1800);
  let max = 0;
  for (let i = 2; i < grid.nx - 2; i++) {
    for (let j = 2; j < grid.ny - 2; j++) {
      for (let k = 2; k < grid.nz - 2; k++) {
        const err = Math.abs(series.field!.T(grid.x(i), grid.y(j), grid.z(k)) - grid.T[i][j][k]);
        if (err > max) max = err;
      }
    }
  }
  return max;
}

describe('Cartesian 3-D double Fourier series', () => {
  const classic = blockProblem({
    L: 0.2,
    H: 0.2,
    W: 0.2,
    k: 5,
    eGen: 0,
    left: { type: 'temperature', T: 0 },
    right: { type: 'temperature', T: 0 },
    bottom: { type: 'temperature', T: 0 },
    top: { type: 'temperature', T: 100 },
    back: { type: 'temperature', T: 0 },
    front: { type: 'temperature', T: 0 },
  });

  it('matches the classical cube series at interior points', () => {
    const solved = solve3D(classic, 10);
    expect(solved.status).toBe('unique');
    expect(solved.field).not.toBeNull();
    const points: [number, number, number][] = [
      [0.1, 0.1, 0.1],
      [0.05, 0.15, 0.1],
      [0.1, 0.05, 0.08],
    ];
    for (const [x, y, z] of points) {
      const expected = classicBlock(x, y, z, 0.2, 0.2, 0.2, 100, 24);
      expect(Math.abs(solved.field!.T(x, y, z) - expected)).toBeLessThan(0.4);
    }
  });

  it('converges toward the classical series as the mode count grows', () => {
    const target = classicBlock(0.1, 0.16, 0.1, 0.2, 0.2, 0.2, 100, 30);
    const coarse = Math.abs(solve3D(classic, 2).field!.T(0.1, 0.16, 0.1) - target);
    const fine = Math.abs(solve3D(classic, 8).field!.T(0.1, 0.16, 0.1) - target);
    expect(fine).toBeLessThan(coarse);
    expect(fine).toBeLessThan(0.5);
  });

  it('approaches the average of two disagreeing edge temperatures', () => {
    const problem = blockProblem({
      L: 0.2,
      H: 0.12,
      W: 0.1,
      k: 4,
      eGen: 0,
      left: { type: 'temperature', T: 100 },
      right: { type: 'temperature', T: 0 },
      bottom: { type: 'temperature', T: 0 },
      top: { type: 'temperature', T: 0 },
      back: { type: 'temperature', T: 0 },
      front: { type: 'temperature', T: 0 },
    });
    const coarse = solve3D(problem, 6);
    const solved = solve3D(problem, 16);
    expect(solved.cornerNotes.some((note) => note.includes('average'))).toBe(true);
    const coarseNear = coarse.field!.T(0.001, 0.001, 0.05);
    const near = solved.field!.T(0.001, 0.001, 0.05);
    expect(near).toBeGreaterThan(coarseNear);
    expect(near).toBeGreaterThan(15);
    expect(near).toBeLessThan(50);
    expect(displayTemperature3D(problem, solved.field!, 0, 0, 0.05)).toBeCloseTo(50, 6);
    expect(displayTemperature3D(problem, solved.field!, 0, 0.06, 0.05)).toBeCloseTo(100, 6);
  });

  it('reduces to the 2-D rectangle when the z faces are insulated', () => {
    const problem = blockProblem({
      L: 0.2,
      H: 0.12,
      W: 0.1,
      k: 15,
      eGen: 0,
      left: { type: 'temperature', T: 20 },
      right: { type: 'temperature', T: 20 },
      bottom: { type: 'temperature', T: 20 },
      top: { type: 'temperature', T: 120 },
      back: { type: 'insulated' },
      front: { type: 'insulated' },
    });
    const plate = solve2D(
      rectangleProblem({
        L: problem.L,
        H: problem.H,
        k: problem.k,
        eGen: 0,
        left: problem.left,
        right: problem.right,
        bottom: problem.bottom!,
        top: problem.top!,
      }),
      36,
    );
    const block = solve3D(problem, 10);
    expect(block.status).toBe('unique');
    for (const [x, y] of [
      [0.1, 0.06],
      [0.05, 0.09],
      [0.14, 0.03],
    ] as [number, number][]) {
      expect(block.field!.T(x, y, 0.05)).toBeCloseTo(plate.field!.T(x, y), 1);
      expect(block.field!.T(x, y, 0.02)).toBeCloseTo(block.field!.T(x, y, 0.08), 2);
    }
  });

  it('reduces to the existing 1-D solver when the y and z faces are insulated', () => {
    const problem = blockProblem({
      L: 0.25,
      H: 0.1,
      W: 0.08,
      k: 4,
      eGen: 32,
      left: { type: 'temperature', T: 80 },
      right: { type: 'convection', h: 16, Tinf: 10 },
      bottom: { type: 'insulated' },
      top: { type: 'symmetry' },
      back: { type: 'insulated' },
      front: { type: 'insulated' },
    });
    const one = solve({ L: problem.L, k: problem.k, eGen: problem.eGen, left: problem.left, right: problem.right });
    expect(one.status).toBe('unique');
    const profile = field(
      { L: problem.L, k: problem.k, eGen: problem.eGen, left: problem.left, right: problem.right },
      one.C1!,
      one.C2!,
    );
    const block = solve3D(problem, 8);
    expect(block.status).toBe('unique');
    for (const x of [0, 0.05, 0.125, 0.2, 0.25]) {
      expect(block.field!.T(x, 0.04, 0.04)).toBeCloseTo(profile.T(x), 2);
      expect(block.field!.T(x, 0.08, 0.02)).toBeCloseTo(profile.T(x), 2);
    }
  });

  it('is symmetric when the left and right temperatures match', () => {
    const problem = blockProblem({
      L: 0.2,
      H: 0.16,
      W: 0.12,
      k: 3,
      eGen: 0,
      left: { type: 'temperature', T: 90 },
      right: { type: 'temperature', T: 90 },
      bottom: { type: 'temperature', T: 20 },
      top: { type: 'convection', h: 12, Tinf: 25 },
      back: { type: 'insulated' },
      front: { type: 'insulated' },
    });
    const solved = solve3D(problem, 8);
    for (const y of [0.03, 0.08, 0.13]) {
      expect(solved.field!.T(0.04, y, 0.06)).toBeCloseTo(solved.field!.T(0.16, y, 0.06), 3);
    }
  });

  it('agrees with a finite-difference solution on a mixed block', () => {
    const problem = blockProblem({
      L: 0.2,
      H: 0.12,
      W: 0.1,
      k: 4,
      eGen: 1500,
      left: { type: 'temperature', T: 70 },
      right: { type: 'convection', h: 25, Tinf: 18 },
      bottom: { type: 'insulated' },
      top: { type: 'flux', q: 300, direction: 'out' },
      back: { type: 'insulated' },
      front: { type: 'insulated' },
    });
    expect(interiorError(problem, 8)).toBeLessThan(1.2);
  });

  it('states the generation particular solution and the faces it changes', () => {
    const problem = blockProblem({
      L: 0.2,
      H: 0.1,
      W: 0.08,
      k: 4,
      eGen: 4000,
      left: { type: 'temperature', T: 50 },
      right: { type: 'temperature', T: 50 },
      bottom: { type: 'temperature', T: 50 },
      top: { type: 'insulated' },
      back: { type: 'temperature', T: 50 },
      front: { type: 'insulated' },
    });
    const solved = solve3D(problem, 6);
    expect(solved.particularTex).toContain('\\dot{e}_{\\text{gen}}');
    expect(solved.changedBoundaries.some((line) => line.includes('x = L'))).toBe(true);
    expect(solved.changedBoundaries.some((line) => line.includes('y = 0'))).toBe(true);
    expect(solved.changedBoundaries.some((line) => line.includes('z = 0'))).toBe(true);
    expect(solved.message).toContain('particular solution');
    expect(solved.field!.T(0.1, 0.05, 0.04)).toBeGreaterThan(50);
  });

  it('treats a closed flux balance as non-unique and an open balance as no solution', () => {
    const closed = blockProblem({
      L: 0.2,
      H: 0.1,
      W: 0.08,
      k: 4,
      eGen: 0,
      left: { type: 'flux', q: 80, direction: 'into' },
      right: { type: 'flux', q: 80, direction: 'out' },
      bottom: { type: 'insulated' },
      top: { type: 'insulated' },
      back: { type: 'insulated' },
      front: { type: 'insulated' },
    });
    const ok = solve3D(closed, 6, 15);
    expect(ok.status).toBe('nonunique');
    expect(ok.field!.T(0, 0, 0)).toBeCloseTo(15, 6);
    expect(ok.field!.qx(0.1, 0.05, 0.04)).toBeCloseTo(80, 6);
    expect(ok.message.toLowerCase()).toContain('constant');

    const open = solve3D({ ...closed, eGen: 40 }, 6, 15);
    expect(open.status).toBe('nosolution');
    expect(open.message).toContain('global balance');
    expect(open.field).toBeNull();
  });

  it('closes the inset energy balance of the hot-top series', () => {
    const problem = blockProblem({
      L: 0.2,
      H: 0.12,
      W: 0.1,
      k: 15,
      eGen: 0,
      left: { type: 'temperature', T: 20 },
      right: { type: 'temperature', T: 20 },
      bottom: { type: 'temperature', T: 20 },
      top: { type: 'temperature', T: 120 },
      back: { type: 'temperature', T: 20 },
      front: { type: 'temperature', T: 20 },
    });
    const solved = solve3D(problem, 8);
    expect(solved.balance).not.toBeNull();
    expect(Math.abs(solved.balance!.residual)).toBeLessThan(2);
    expect(solved.balance!.note.toLowerCase()).toContain('residual');
    expect(solved.balance!.tex).toContain('\\oint');
  });

  it('puts the hyperbolic factor in the direction of each nonhomogeneous face', () => {
    const solved = solve3D(classic, 4);
    const top = solved.subproblems.find((item) => item.face === 'top');
    expect(top?.hyperbolicAxis).toBe('y');
    expect(solved.subproblems.every((item) => item.hyperbolicAxis === (item.face === 'left' || item.face === 'right' ? 'x' : item.face === 'bottom' || item.face === 'top' ? 'y' : 'z'))).toBe(true);
  });

  it('writes each 3-D face as a function of the face coordinates', () => {
    const derivation = buildDerivation3D(
      {
        coordinate: 'cartesian',
        dimension: '3D',
        steady: true,
        constantK: true,
        generation: false,
        directions: ['+x', '+y', '+z'],
      },
      classic,
      solve3D(classic, 4),
      40,
    );
    const equation = derivation.steps[0];
    expect(equation.struck?.some((term) => term.dropped && term.tex.includes('\\partial t'))).toBe(true);
    expect(equation.struck?.some((term) => !term.dropped && term.tex.includes('z'))).toBe(true);
    const bcs = derivation.steps[1].math.join('\n');
    expect(bcs).toContain('T\\!\\left(0, y, z\\right) = T_1');
    expect(bcs).toContain('T\\!\\left(L, y, z\\right) = T_2');
    expect(bcs).toContain('T\\!\\left(x, 0, z\\right) = T_3');
    expect(bcs).toContain('T\\!\\left(x, H, z\\right) = T_4');
    expect(bcs).toContain('T\\!\\left(x, y, 0\\right) = T_5');
    expect(bcs).toContain('T\\!\\left(x, y, W\\right) = T_6');
    expect(bcs).toContain('-k');
    expect(derivation.steps.some((step) => step.prose.includes('sinh or cosh'))).toBe(true);
    expect(derivation.steps[1].prose).toContain('z = 0 is T(x, y, 0)');
    expect(derivation.steps[1].prose).toContain('z = W is T(x, y, W)');
  });

  it('keeps the default hot-top slice within a small fraction of a degree of the cold faces', () => {
    const problem = blockProblem({
      L: 0.2,
      H: 0.12,
      W: 0.1,
      k: 15,
      eGen: 0,
      left: { type: 'temperature', T: 20 },
      right: { type: 'temperature', T: 20 },
      bottom: { type: 'temperature', T: 20 },
      top: { type: 'temperature', T: 120 },
      back: { type: 'temperature', T: 20 },
      front: { type: 'temperature', T: 20 },
    });
    const short = solve3D(problem, 12);
    const solved = solve3D(problem, DEFAULT_MODES_3D);
    const sliceMin = (field: NonNullable<typeof solved.field>) => {
      let lo = Infinity;
      for (let j = 0; j <= 28; j++) {
        for (let i = 0; i <= 36; i++) {
          const T = displayTemperature3D(problem, field, (i / 36) * 0.2, (j / 28) * 0.12, 0.05);
          if (T < lo) lo = T;
        }
      }
      return lo;
    };
    expect(sliceMin(short.field!)).toBeLessThan(19);
    expect(sliceMin(solved.field!)).toBeGreaterThan(19.95);
  });

  it('keeps an all-insulated block with generation from inventing a steady field', () => {
    const solved = solve3D(
      blockProblem({
        left: { type: 'insulated' },
        right: { type: 'insulated' },
        bottom: { type: 'insulated' },
        top: { type: 'insulated' },
        back: { type: 'insulated' },
        front: { type: 'insulated' },
        eGen: 1000,
      }),
    );
    expect(solved.status).toBe('nosolution');
    expect(solved.message.toLowerCase()).toContain('steady');
  });
});
