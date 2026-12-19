import { describe, expect, it } from 'vitest';
import { assumptionsOf, toProblem, type AppState } from '../types';
import { PRESETS, stateFromPreset } from './presets';
import { integrability } from './assumptions';
import { buildDerivation } from './derive';
import { solve } from './solve';
import { erfc, planeWallRoots, cylinderRoots, sphereRoots, planeWallAn, cylinderAn, sphereAn } from './transientMath';
import { solveTransient, type TransientInput } from './transient';

function stateOf(id: string): AppState {
  const preset = PRESETS.find((item) => item.id === id);
  if (!preset) throw new Error(id);
  return stateFromPreset(preset);
}

function longTimeFromChecks(checks: string[]): { center: number; steady: number } {
  const line = checks.find((check) => check.startsWith('At a long time')) ?? '';
  const match = /center temperature is ([0-9.]+) °C\. The matching steady temperature is ([0-9.]+) °C/.exec(line);
  if (!match) throw new Error(line || 'missing long-time check');
  return { center: Number(match[1]), steady: Number(match[2]) };
}

function inputOf(state: AppState, patch: Partial<TransientInput> = {}): TransientInput {
  return {
    Ti: state.Ti,
    rho: state.rho,
    cp: state.cp,
    time: state.time,
    method: state.transientMethod,
    semiInfinite: state.semiInfinite,
    nTerms: 30,
    ...patch,
  };
}

describe('Çengel transient coefficients', () => {
  it('matches the plane-wall, cylinder, and sphere table at Bi = 1', () => {
    const wall = planeWallRoots(1, 1)[0];
    const cyl = cylinderRoots(1, 1)[0];
    const sph = sphereRoots(1, 1)[0];
    expect(wall).toBeCloseTo(0.8603, 3);
    expect(planeWallAn(wall)).toBeCloseTo(1.1191, 3);
    expect(cyl).toBeCloseTo(1.2558, 3);
    expect(cylinderAn(cyl)).toBeCloseTo(1.2071, 3);
    expect(sph).toBeCloseTo(1.5708, 3);
    expect(sphereAn(sph)).toBeCloseTo(1.2732, 3);
  });

  it('matches the complementary error function table at η = 1', () => {
    expect(erfc(1)).toBeCloseTo(0.1573, 4);
  });
});

describe('transient solutions', () => {
  it('justifies lumped analysis when Bi is below 0.1 and follows the exponential', () => {
    const state = { ...stateOf('transient-lumped'), transientMethod: 'lumped' as const, time: 120 };
    const problem = toProblem(state);
    const solution = solveTransient(problem, assumptionsOf(state), inputOf(state));
    expect(solution.status).toBe('unique');
    expect(solution.method).toBe('lumped');
    expect(solution.biotLumped ?? 1).toBeLessThan(0.1);
    expect(solution.lumpedJustified).toBe(true);
    const T = solution.profile[0].T;
    expect(T).toBeGreaterThan(state.right.type === 'convection' ? state.right.Tinf : 0);
    expect(T).toBeLessThan(state.Ti);
    if (solution.seriesCenter !== null) {
      expect(Math.abs(solution.seriesCenter - T)).toBeLessThan(8);
    }
  });

  it('brings the one-term center close to the series once Fo is large', () => {
    const state = { ...stateOf('transient-wall'), transientMethod: 'series' as const, time: 400 };
    const solution = solveTransient(toProblem(state), assumptionsOf(state), inputOf(state, { method: 'series' }));
    expect(solution.status).toBe('unique');
    expect(solution.fourier ?? 0).toBeGreaterThan(0.2);
    expect(solution.oneTermCenter).not.toBeNull();
    expect(solution.seriesCenter).not.toBeNull();
    expect(Math.abs((solution.oneTermCenter ?? 0) - (solution.seriesCenter ?? 0))).toBeLessThan(1.5);
  });

  it('approaches the fluid temperature after a long time', () => {
    const state = { ...stateOf('transient-wall'), transientMethod: 'series' as const, time: 20000 };
    const solution = solveTransient(toProblem(state), assumptionsOf(state), inputOf(state, { method: 'series', time: 20000 }));
    expect(solution.status).toBe('unique');
    expect(solution.seriesCenter ?? 0).toBeCloseTo(25, 0);
  });

  it('uses the complementary error function for a specified surface temperature', () => {
    const state = stateOf('transient-semi');
    const solution = solveTransient(toProblem(state), assumptionsOf(state), inputOf(state));
    expect(solution.status).toBe('unique');
    expect(solution.method).toBe('semi-infinite');
    expect(solution.profile[0].T).toBeCloseTo(80, 5);
    const far = solution.profile[solution.profile.length - 1];
    expect(Math.abs(far.T - state.Ti)).toBeLessThan(1);
  });

  it('solves semi-infinite flux and convection as well', () => {
    const base = stateOf('transient-semi');
    const fluxState = { ...base, left: { type: 'flux' as const, q: 2000, direction: 'into' as const } };
    const flux = solveTransient(toProblem(fluxState), assumptionsOf(fluxState), inputOf(fluxState));
    expect(flux.status).toBe('unique');
    expect(flux.profile[0].T).toBeGreaterThan(fluxState.Ti);

    const convState = { ...base, left: { type: 'convection' as const, h: 40, Tinf: 90 } };
    const conv = solveTransient(toProblem(convState), assumptionsOf(convState), inputOf(convState));
    expect(conv.status).toBe('unique');
    expect(conv.profile[0].T).toBeLessThan(convState.Ti);
    expect(conv.profile[0].T).toBeGreaterThan(90);
  });

  it('brings the cooled-bar product within a fraction of a degree of the steady temperature', () => {
    const state = { ...stateOf('transient-bar'), transientMethod: 'series' as const, time: 40 };
    const solution = solveTransient(toProblem(state), assumptionsOf(state), inputOf(state, { method: 'series' }));
    expect(solution.status).toBe('unique');
    expect(solution.method).toBe('product');
    const long = longTimeFromChecks(solution.checks);
    expect(long.steady).toBeCloseTo(20, 3);
    expect(Math.abs(long.center - long.steady)).toBeLessThan(0.05);
    const late = solveTransient(toProblem(state), assumptionsOf(state), inputOf(state, { method: 'series', time: 20000 }));
    expect(Math.abs((late.seriesCenter ?? 0) - 20)).toBeLessThan(0.05);
  });

  it('brings the plane-wall series within a fraction of a degree of the steady temperature at a long time', () => {
    const state = { ...stateOf('transient-wall'), transientMethod: 'series' as const, time: 80 };
    const solution = solveTransient(toProblem(state), assumptionsOf(state), inputOf(state, { method: 'series' }));
    expect(solution.status).toBe('unique');
    const long = longTimeFromChecks(solution.checks);
    expect(long.steady).toBeCloseTo(25, 3);
    expect(Math.abs(long.center - long.steady)).toBeLessThan(0.05);
  });

  it('reduces a product solution to the plane wall when the other edges are adiabatic', () => {
    const wall = { ...stateOf('transient-wall'), transientMethod: 'series' as const, time: 250 };
    const oneD = solveTransient(toProblem(wall), assumptionsOf(wall), inputOf(wall, { method: 'series' }));
    const bar: AppState = {
      ...wall,
      dimension: '2D',
      directions: ['+x', '+y'],
      H: 0.06,
      bottom: { type: 'insulated' },
      top: { type: 'insulated' },
    };
    const product = solveTransient(toProblem(bar), assumptionsOf(bar), inputOf(bar, { method: 'series' }));
    expect(oneD.status).toBe('unique');
    expect(product.status).toBe('unique');
    expect(product.method).toBe('product');
    expect(product.seriesCenter ?? 0).toBeCloseTo(oneD.seriesCenter ?? 1, 2);
  });

  it('cools a short cylinder by the product of a long cylinder and a plane wall', () => {
    const state: AppState = {
      ...stateOf('transient-wall'),
      coordinate: 'cylindrical',
      geometry: 'solid',
      dimension: '2D',
      radialPlane: 'rz',
      directions: ['+r', '+z'],
      r2: 0.03,
      H: 0.08,
      k: 20,
      left: { type: 'symmetry' },
      right: { type: 'convection', h: 100, Tinf: 25 },
      bottom: { type: 'convection', h: 100, Tinf: 25 },
      top: { type: 'convection', h: 100, Tinf: 25 },
      transientMethod: 'series',
      time: 200,
    };
    const solution = solveTransient(toProblem(state), assumptionsOf(state), inputOf(state, { method: 'series' }));
    expect(solution.status).toBe('unique');
    expect(solution.method).toBe('product');
    expect(solution.field?.length ?? 0).toBeGreaterThan(10);
    expect(solution.seriesCenter ?? 0).toBeLessThan(state.Ti);
  });

  it('explains a case Çengel does not treat', () => {
    const state: AppState = {
      ...stateOf('transient-wall'),
      left: { type: 'temperature', T: 180 },
      right: { type: 'temperature', T: 40 },
      transientMethod: 'series',
    };
    const solution = solveTransient(toProblem(state), assumptionsOf(state), inputOf(state, { method: 'series' }));
    expect(solution.status).toBe('unsupported');
    expect(solution.message.length).toBeGreaterThan(40);
  });

  it('replaces the old transient refusal and still solves the steady wall', () => {
    const transient = assumptionsOf({ ...stateOf('transient-wall') });
    expect(integrability(transient).ok).toBe(true);
    const steady = stateFromPreset(PRESETS[1]);
    expect(solve(toProblem(steady)).status).toBe('unique');
    const derivation = buildDerivation(transient, toProblem(stateOf('transient-wall')), solve(toProblem(stateOf('transient-wall'))), 40, 30, inputOf(stateOf('transient-wall')));
    expect(derivation.available).toBe(true);
    expect(derivation.steps.length).toBeGreaterThan(4);
    expect(derivation.steps[0].struck?.some((term) => term.dropped)).toBe(true);
  });
});
