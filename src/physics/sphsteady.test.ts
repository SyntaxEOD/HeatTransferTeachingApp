import { describe, expect, it } from 'vitest';
import { field, solve } from './solve';
import { solveSphere, sphereProblem } from './sphsteady';
import { solveCylRPhi } from './cylrphi';
import type { Problem } from '../types';

describe('spherical steady fields', () => {
  it('reduces a complete sphere with uniform surfaces to the 1-D radial solution', () => {
    const problem = sphereProblem({
      geometry: 'solid',
      r2: 0.05,
      k: 6,
      right: { type: 'temperature', T: 40 },
      thetaMax: Math.PI,
    });
    const one = solve(problem);
    const two = solveSphere(problem, false, 20);
    expect(two.status).toBe('unique');
    expect(two.field!.T(0.02, 0.7)).toBeCloseTo(field(problem, one.C1!, one.C2!).T(0.02), 6);
  });

  it('makes a hemisphere hotter near a hot curved surface than near a cold base', () => {
    const problem = sphereProblem({
      r2: 0.06,
      k: 5,
      right: { type: 'temperature', T: 100 },
      top: { type: 'temperature', T: 20 },
      thetaMax: Math.PI / 2,
    });
    const solved = solveSphere(problem, false, 24);
    expect(solved.status).toBe('unique');
    const nearCurve = solved.field!.T(0.055, 0.4);
    const nearBase = solved.field!.T(0.03, 1.4);
    expect(nearCurve).toBeGreaterThan(nearBase);
    expect(solved.field!.T(0.05, 0.2)).toBeGreaterThan(40);
    expect(Math.abs(solved.field!.T(0.058, 0.25) - 100)).toBeLessThan(3);
  });
});

describe('cylindrical T(r, phi)', () => {
  it('reduces a full ring to the 1-D cylinder', () => {
    const problem: Problem = {
      coordinate: 'cylindrical',
      geometry: 'hollow',
      L: 0.1,
      k: 3,
      eGen: 0,
      r1: 0.03,
      r2: 0.06,
      left: { type: 'temperature', T: 90 },
      right: { type: 'temperature', T: 30 },
      phiMax: Math.PI * 2,
      radialPlane: 'rphi',
    };
    const one = solve(problem);
    const two = solveCylRPhi(problem, 20);
    expect(two.status).toBe('unique');
    expect(two.field!.T(0.045, 1)).toBeCloseTo(field(problem, one.C1!, one.C2!).T(0.045), 5);
  });
});
