import { describe, expect, it } from 'vitest';
import { finiteDifference2D } from './fd2d';
import { field, solve } from './solve';
import { buildDerivation2D } from './derive2d';
import { displayTemperature, rectangleProblem, solve2D } from './sov2d';
import type { Problem } from '../types';

/** Classical separated solution: three edges at 0, top at Ttop. Odd sine series. */
function classicRectangle(x: number, y: number, L: number, H: number, Ttop: number, terms: number): number {
  let sum = 0;
  let used = 0;
  for (let n = 1; used < terms; n += 2) {
    const lambda = (n * Math.PI) / L;
    sum += (4 / (n * Math.PI)) * (Math.sinh(lambda * y) / Math.sinh(lambda * H)) * Math.sin(lambda * x);
    used += 1;
  }
  return Ttop * sum;
}

function interiorError(problem: Problem, nTerms: number): number {
  const series = solve2D(problem, nTerms);
  const grid = finiteDifference2D(problem, 37, 29, 9000);
  let max = 0;
  for (let i = 2; i < grid.nx - 2; i++) {
    for (let j = 2; j < grid.ny - 2; j++) {
      const err = Math.abs(series.field!.T(grid.x(i), grid.y(j)) - grid.T[i][j]);
      if (err > max) max = err;
    }
  }
  return max;
}

describe('Cartesian 2-D separation of variables', () => {
  const classic = rectangleProblem({
    L: 0.2,
    H: 0.2,
    k: 5,
    eGen: 0,
    left: { type: 'temperature', T: 0 },
    right: { type: 'temperature', T: 0 },
    bottom: { type: 'temperature', T: 0 },
    top: { type: 'temperature', T: 100 },
  });

  it('matches the classical rectangle series at interior points', () => {
    const solved = solve2D(classic, 40);
    expect(solved.status).toBe('unique');
    expect(solved.field).not.toBeNull();
    const points: [number, number][] = [
      [0.1, 0.1],
      [0.05, 0.15],
      [0.1, 0.05],
      [0.14, 0.16],
    ];
    for (const [x, y] of points) {
      const expected = classicRectangle(x, y, 0.2, 0.2, 100, 60);
      expect(Math.abs(solved.field!.T(x, y) - expected)).toBeLessThan(0.05);
    }
    expect(solved.field!.T(0.1, 0.1)).toBeCloseTo(25, 2);
  });

  it('converges toward the classical series as the term count grows', () => {
    const target = classicRectangle(0.1, 0.16, 0.2, 0.2, 100, 80);
    const coarse = Math.abs(solve2D(classic, 2).field!.T(0.1, 0.16) - target);
    const fine = Math.abs(solve2D(classic, 24).field!.T(0.1, 0.16) - target);
    expect(fine).toBeLessThan(coarse);
    expect(fine).toBeLessThan(0.05);
  });

  it('approaches the average of two disagreeing corner temperatures', () => {
    const problem = rectangleProblem({
      L: 0.2,
      H: 0.12,
      k: 4,
      eGen: 0,
      left: { type: 'temperature', T: 100 },
      right: { type: 'temperature', T: 0 },
      bottom: { type: 'temperature', T: 0 },
      top: { type: 'temperature', T: 0 },
    });
    const solved = solve2D(problem, 50);
    expect(solved.cornerNotes.some((note) => note.includes('average'))).toBe(true);
    const near = solved.field!.T(0.002, 0.002);
    expect(Math.abs(near - 50)).toBeLessThan(3);
    expect(displayTemperature(problem, solved.field!, 0, 0)).toBeCloseTo(50, 6);
    expect(displayTemperature(problem, solved.field!, 0, 0.06)).toBeCloseTo(100, 6);
  });

  it('reduces to the existing 1-D solver when the y edges are insulated', () => {
    const problem = rectangleProblem({
      L: 0.25,
      H: 0.1,
      k: 4,
      eGen: 32,
      left: { type: 'temperature', T: 80 },
      right: { type: 'convection', h: 16, Tinf: 10 },
      bottom: { type: 'insulated' },
      top: { type: 'symmetry' },
    });
    const one = solve({ L: problem.L, k: problem.k, eGen: problem.eGen, left: problem.left, right: problem.right });
    expect(one.status).toBe('unique');
    const profile = field(
      { L: problem.L, k: problem.k, eGen: problem.eGen, left: problem.left, right: problem.right },
      one.C1!,
      one.C2!,
    );
    const plate = solve2D(problem, 36);
    expect(plate.status).toBe('unique');
    for (const x of [0, 0.05, 0.125, 0.2, 0.25]) {
      expect(plate.field!.T(x, 0.04)).toBeCloseTo(profile.T(x), 3);
      expect(plate.field!.T(x, 0.08)).toBeCloseTo(profile.T(x), 3);
    }
  });

  it('is symmetric when the left and right temperatures match', () => {
    const problem = rectangleProblem({
      L: 0.2,
      H: 0.16,
      k: 3,
      eGen: 0,
      left: { type: 'temperature', T: 90 },
      right: { type: 'temperature', T: 90 },
      bottom: { type: 'temperature', T: 20 },
      top: { type: 'convection', h: 12, Tinf: 25 },
    });
    const solved = solve2D(problem, 36);
    for (const y of [0.03, 0.08, 0.13]) {
      expect(solved.field!.T(0.04, y)).toBeCloseTo(solved.field!.T(0.16, y), 4);
    }
  });

  it('agrees with a finite-difference solution on a mixed rectangle', () => {
    const problem = rectangleProblem({
      L: 0.2,
      H: 0.12,
      k: 4,
      eGen: 1500,
      left: { type: 'temperature', T: 70 },
      right: { type: 'convection', h: 25, Tinf: 18 },
      bottom: { type: 'insulated' },
      top: { type: 'flux', q: 300, direction: 'out' },
    });
    expect(interiorError(problem, 40)).toBeLessThan(0.6);
  });

  it('states generation particular solution and the edges it changes', () => {
    const problem = rectangleProblem({
      L: 0.2,
      H: 0.1,
      k: 4,
      eGen: 4000,
      left: { type: 'temperature', T: 50 },
      right: { type: 'temperature', T: 50 },
      bottom: { type: 'temperature', T: 50 },
      top: { type: 'insulated' },
    });
    const solved = solve2D(problem, 30);
    expect(solved.particularTex).toContain('\\dot{e}_{\\text{gen}}');
    expect(solved.changedBoundaries.some((line) => line.includes('x = L'))).toBe(true);
    expect(solved.changedBoundaries.some((line) => line.includes('y = 0'))).toBe(true);
    expect(solved.message).toContain('particular solution');
  });

  it('treats a closed flux balance as non-unique and an open balance as no solution', () => {
    const closed = rectangleProblem({
      L: 0.2,
      H: 0.1,
      k: 4,
      eGen: 0,
      left: { type: 'flux', q: 80, direction: 'into' },
      right: { type: 'flux', q: 80, direction: 'out' },
      bottom: { type: 'insulated' },
      top: { type: 'insulated' },
    });
    const ok = solve2D(closed, 20, 15);
    expect(ok.status).toBe('nonunique');
    expect(ok.field!.T(0, 0)).toBeCloseTo(15, 6);
    expect(ok.field!.qx(0.1, 0.05)).toBeCloseTo(80, 6);
    expect(ok.message.toLowerCase()).toContain('constant');

    const open = solve2D({ ...closed, eGen: 40 }, 20, 15);
    expect(open.status).toBe('nosolution');
    expect(open.message).toContain('global balance');
    expect(open.field).toBeNull();
  });

  it('closes the inset energy balance of the hot-top series at 40 terms', () => {
    const problem = rectangleProblem({
      L: 0.2,
      H: 0.12,
      k: 15,
      eGen: 0,
      left: { type: 'temperature', T: 20 },
      right: { type: 'temperature', T: 20 },
      bottom: { type: 'temperature', T: 20 },
      top: { type: 'temperature', T: 120 },
    });
    const solved = solve2D(problem, 40);
    expect(solved.balance).not.toBeNull();
    expect(Math.abs(solved.balance!.residual)).toBeLessThan(0.05);
    expect(solved.balance!.note.toLowerCase()).toContain('residual');
    expect(solved.balance!.tex).toContain('\\oint');
  });

  it('writes each 2-D edge as a function of the face coordinate', () => {
    const problem = rectangleProblem({
      L: 0.2,
      H: 0.12,
      k: 15,
      eGen: 0,
      left: { type: 'temperature', T: 20 },
      right: { type: 'temperature', T: 20 },
      bottom: { type: 'temperature', T: 20 },
      top: { type: 'temperature', T: 120 },
    });
    const derivation = buildDerivation2D(
      {
        coordinate: 'cartesian',
        dimension: '2D',
        steady: true,
        constantK: true,
        generation: false,
        directions: ['+x', '+y'],
      },
      problem,
      solve2D(problem, 8),
      40,
    );
    const equation = derivation.steps[0];
    expect(equation.struck?.some((term) => term.dropped && term.tex.includes('z'))).toBe(true);
    expect(equation.struck?.some((term) => term.dropped && term.tex.includes('\\partial t'))).toBe(true);
    expect(equation.struck?.some((term) => !term.dropped && term.tex.includes('x'))).toBe(true);
    const bcs = derivation.steps[1].math.join('\n');
    expect(bcs).toContain('T\\!\\left(0, y\\right) = T_1');
    expect(bcs).toContain('T\\!\\left(L, y\\right) = T_2');
    expect(bcs).toContain('T\\!\\left(x, 0\\right) = T_3');
    expect(bcs).toContain('T\\!\\left(x, H\\right) = T_4');
    expect(bcs).toContain('-k');
  });

  it('keeps an all-insulated plate with generation from inventing a steady field', () => {
    const solved = solve2D(
      rectangleProblem({
        left: { type: 'insulated' },
        right: { type: 'insulated' },
        bottom: { type: 'insulated' },
        top: { type: 'insulated' },
        eGen: 1000,
      }),
    );
    expect(solved.status).toBe('nosolution');
    expect(solved.message.toLowerCase()).toContain('steady');
  });
});
