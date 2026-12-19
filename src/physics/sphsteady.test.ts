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

  it('uses a Legendre series when the complete-sphere surface depends on θ', () => {
    const problem = sphereProblem({
      geometry: 'solid',
      r2: 0.06,
      k: 6,
      right: { type: 'temperature', T: 40 },
      thetaMax: Math.PI,
      polarAmp: 30,
    });
    const solved = solveSphere(problem, false, 12);
    expect(solved.status).toBe('unique');
    expect(solved.field!.T(0.06, 0)).toBeGreaterThan(solved.field!.T(0.06, Math.PI) + 40);
    expect(Math.abs(solved.field!.T(0, 1) - 40)).toBeLessThan(0.2);
    expect(solved.eigenfunctions).toMatch(/Legendre/);
  });

  it('uses both radial powers on a hollow sphere with polar surface data', () => {
    const problem = sphereProblem({
      geometry: 'hollow',
      r1: 0.04,
      r2: 0.08,
      k: 4,
      left: { type: 'temperature', T: 80 },
      right: { type: 'temperature', T: 20 },
      thetaMax: Math.PI,
      polarAmp: 15,
    });
    const solved = solveSphere(problem, false, 12);
    expect(solved.status).toBe('unique');
    expect(Math.abs(solved.field!.T(0.04, 0.8) - 80)).toBeLessThan(0.3);
    expect(solved.field!.T(0.08, 0)).toBeGreaterThan(solved.field!.T(0.08, Math.PI) + 20);
  });

  it('uses spherical harmonics when the surface also depends on φ', () => {
    const problem = sphereProblem({
      geometry: 'solid',
      r2: 0.05,
      k: 6,
      right: { type: 'temperature', T: 40 },
      thetaMax: Math.PI,
      azimuthAmp: 12,
    });
    const solved = solveSphere(problem, true, 8);
    expect(solved.status).toBe('unique');
    expect(solved.field!.T(0.05, Math.PI / 2, 0)).toBeGreaterThan(solved.field!.T(0.05, Math.PI / 2, Math.PI) + 15);
    expect(solved.eigenfunctions).toMatch(/spherical harmonics/i);
  });

  it('adds generation on a hemisphere and keeps the specified base temperature', () => {
    const problem = sphereProblem({
      r2: 0.06,
      k: 5,
      eGen: 120000,
      right: { type: 'temperature', T: 100 },
      top: { type: 'temperature', T: 20 },
      thetaMax: Math.PI / 2,
    });
    const solved = solveSphere(problem, false, 28);
    expect(solved.status).toBe('unique');
    expect(solved.particularTex).toMatch(/6k/);
    expect(solved.changedBoundaries.join(' ')).toMatch(/specified temperature/);
    expect(Math.abs(solved.field!.T(0.03, Math.PI / 2) - 20)).toBeLessThan(0.2);
    expect(solved.field!.T(0.04, 0.6)).toBeGreaterThan(40);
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

  it('returns a bounded solid-sector field when the meridional faces are held at temperatures', () => {
    const problem: Problem = {
      coordinate: 'cylindrical',
      geometry: 'solid',
      L: 0.1,
      k: 5,
      eGen: 0,
      r1: 0,
      r2: 0.07,
      left: { type: 'symmetry' },
      right: { type: 'temperature', T: 40 },
      back: { type: 'temperature', T: 110 },
      front: { type: 'temperature', T: 20 },
      phiMax: Math.PI / 2,
      radialPlane: 'rphi',
    };
    const solved = solveCylRPhi(problem, 28);
    expect(solved.status).toBe('unique');
    expect(solved.field!.T(0.03, 0.25)).toBeGreaterThan(solved.field!.T(0.03, 1.3));
    expect(Number.isFinite(solved.field!.T(0, 0.7))).toBe(true);
    expect(Math.abs(solved.field!.T(0.069, Math.PI / 4) - 40)).toBeLessThan(2);
  });

  it('still solves a hollow sector with a cold meridional face', () => {
    const problem: Problem = {
      coordinate: 'cylindrical',
      geometry: 'hollow',
      L: 0.1,
      k: 5,
      eGen: 0,
      r1: 0.03,
      r2: 0.07,
      left: { type: 'temperature', T: 30 },
      right: { type: 'temperature', T: 110 },
      back: { type: 'insulated' },
      front: { type: 'temperature', T: 20 },
      phiMax: Math.PI / 2,
      radialPlane: 'rphi',
    };
    const solved = solveCylRPhi(problem, 24);
    expect(solved.status).toBe('unique');
    expect(solved.field!.T(0.05, 0.4)).toBeGreaterThan(solved.field!.T(0.05, 1.4));
  });

  it('refuses a uniform flux on a meridional face in plain English', () => {
    const problem: Problem = {
      coordinate: 'cylindrical',
      geometry: 'solid',
      L: 0.1,
      k: 5,
      eGen: 0,
      r2: 0.07,
      left: { type: 'symmetry' },
      right: { type: 'temperature', T: 40 },
      back: { type: 'flux', q: 200, direction: 'into' },
      front: { type: 'insulated' },
      phiMax: Math.PI / 2,
      radialPlane: 'rphi',
    };
    const solved = solveCylRPhi(problem, 8);
    expect(solved.status).toBe('invalid');
    expect(solved.field).toBeNull();
    expect(solved.message).toMatch(/uniform flux or convection condition on a meridional face does not separate/);
  });
});

describe('finite cylinder T(r, phi, z)', () => {
  it('keeps all three coordinates when a sector has open meridional temperatures', async () => {
    const { solveCyl3 } = await import('./cyl3d');
    const problem: Problem = {
      coordinate: 'cylindrical',
      geometry: 'solid',
      L: 0.1,
      H: 0.12,
      k: 5,
      eGen: 0,
      r2: 0.07,
      left: { type: 'symmetry' },
      right: { type: 'temperature', T: 40 },
      back: { type: 'temperature', T: 110 },
      front: { type: 'temperature', T: 20 },
      bottom: { type: 'temperature', T: 25 },
      top: { type: 'temperature', T: 80 },
      phiMax: Math.PI / 2,
    };
    const solved = solveCyl3(problem, 12);
    expect(solved.status).toBe('unique');
    expect(solved.field!.T(0.03, 0.25, 0.06)).toBeGreaterThan(solved.field!.T(0.03, 1.3, 0.06));
    expect(solved.field!.T(0.04, 0.6, 0.1)).toBeGreaterThan(solved.field!.T(0.04, 0.6, 0.02));
    expect(Math.abs(solved.field!.T(0.069, Math.PI / 4, 0.06) - 40)).toBeLessThan(3);
  });

  it('matches the two-dimensional sector when both ends are insulated', async () => {
    const { solveCyl3 } = await import('./cyl3d');
    const problem: Problem = {
      coordinate: 'cylindrical',
      geometry: 'solid',
      L: 0.1,
      H: 0.12,
      k: 5,
      eGen: 0,
      r2: 0.07,
      left: { type: 'symmetry' },
      right: { type: 'temperature', T: 40 },
      back: { type: 'temperature', T: 110 },
      front: { type: 'temperature', T: 20 },
      bottom: { type: 'insulated' },
      top: { type: 'insulated' },
      phiMax: Math.PI / 2,
      radialPlane: 'rphi',
    };
    const two = solveCylRPhi(problem, 20);
    const three = solveCyl3(problem, 12);
    expect(three.field!.T(0.04, 0.3, 0.05)).toBeCloseTo(two.field!.T(0.04, 0.3), 5);
  });
});
