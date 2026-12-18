import { describe, expect, it } from 'vitest';
import { differentialTerms, reducedTex } from './equation';
import { PRESETS } from './presets';
import { domainOf, field, solve, type Solution } from './solve';
import { assumptionsOf, toProblem, type BoundaryCondition, type Problem } from '../types';

const k = 4;

function hollow(kind: 'cylinder' | 'sphere', eGen: number, left: BoundaryCondition, right: BoundaryCondition): Problem {
  return {
    coordinate: kind === 'cylinder' ? 'cylindrical' : 'spherical',
    geometry: 'hollow',
    L: 1,
    r1: 0.5,
    r2: 1,
    k,
    eGen,
    left,
    right,
  };
}

function solid(kind: 'cylinder' | 'sphere', eGen: number, right: BoundaryCondition): Problem {
  return {
    coordinate: kind === 'cylinder' ? 'cylindrical' : 'spherical',
    geometry: 'solid',
    L: 1,
    r1: 0,
    r2: 1,
    k,
    eGen,
    left: { type: 'symmetry' },
    right,
  };
}

function neumannQ(face: 'left' | 'right', bc: BoundaryCondition): number | null {
  if (bc.type === 'insulated' || bc.type === 'symmetry') return 0;
  if (bc.type === 'flux') {
    if (face === 'left') return bc.direction === 'into' ? bc.q : -bc.q;
    return bc.direction === 'out' ? bc.q : -bc.q;
  }
  return null;
}

function solveLinear(rows: number[][]): number[] {
  const matrix = rows.map((row) => [...row]);
  const n = matrix.length;
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < n; row += 1) {
      if (Math.abs(matrix[row][col]) > Math.abs(matrix[pivot][col])) pivot = row;
    }
    [matrix[col], matrix[pivot]] = [matrix[pivot], matrix[col]];
    const scale = matrix[col][col];
    for (let row = col + 1; row < n; row += 1) {
      const factor = matrix[row][col] / scale;
      for (let index = col; index <= n; index += 1) matrix[row][index] -= factor * matrix[col][index];
    }
  }
  const value = Array(n).fill(0);
  for (let row = n - 1; row >= 0; row -= 1) {
    let sum = matrix[row][n];
    for (let col = row + 1; col < n; col += 1) sum -= matrix[row][col] * value[col];
    value[row] = sum / matrix[row][row];
  }
  return value;
}

function assertOperator(spec: Problem, T: (r: number) => number) {
  const domain = domainOf(spec);
  const sample = domain.solid ? [domain.s1 * 0.35, domain.s1 * 0.7, domain.s1] : [domain.s0, (domain.s0 + domain.s1) / 2, domain.s1];
  if (domain.kind === 'cylinder' && !domain.solid) {
    const rows = sample.map((r) => [r * r, Math.log(r), 1, T(r)]);
    const [A, c1] = solveLinear(rows);
    expect(Math.abs(4 * A * spec.k + spec.eGen)).toBeLessThan(1e-9);
    const slope = (r: number) => 2 * A * r + c1 / r;
    expectBoundary(spec, T, slope);
    return;
  }
  if (domain.kind === 'sphere' && !domain.solid) {
    const rows = sample.map((r) => [r * r, 1 / r, 1, T(r)]);
    const [A, c1] = solveLinear(rows);
    expect(Math.abs(6 * A * spec.k + spec.eGen)).toBeLessThan(1e-9);
    const slope = (r: number) => 2 * A * r - c1 / (r * r);
    expectBoundary(spec, T, slope);
    return;
  }
  const coeff = domain.kind === 'cylinder' ? 4 : 6;
  for (const r of [domain.s1 * 0.4, domain.s1]) {
    const A = (T(r) - T(0)) / (r * r);
    expect(Math.abs(coeff * A * spec.k + spec.eGen)).toBeLessThan(1e-8);
  }
  const A = (T(domain.s1) - T(0)) / (domain.s1 * domain.s1);
  const slope = (r: number) => 2 * A * r;
  expectBoundary(spec, T, slope);
}

function expectBoundary(spec: Problem, T: (r: number) => number, slope: (r: number) => number) {
  const domain = domainOf(spec);
  const check = (face: 'left' | 'right', bc: BoundaryCondition, r: number) => {
    if (domain.solid && face === 'left') {
      expect(Math.abs(slope(0))).toBeLessThan(1e-9);
      return;
    }
    const q = -spec.k * slope(r);
    if (bc.type === 'temperature') {
      expect(Math.abs(T(r) - bc.T)).toBeLessThan(1e-9);
      return;
    }
    if (bc.type === 'insulated' || bc.type === 'symmetry') {
      expect(Math.abs(slope(r))).toBeLessThan(1e-9);
      return;
    }
    if (bc.type === 'flux') {
      expect(Math.abs(q - (neumannQ(face, bc) ?? NaN))).toBeLessThan(1e-9);
      return;
    }
    const expected = face === 'left' ? bc.h * (bc.Tinf - T(r)) : bc.h * (T(r) - bc.Tinf);
    expect(Math.abs(q - expected)).toBeLessThan(1e-9);
  };
  check('left', spec.left, domain.s0);
  check('right', spec.right, domain.s1);
}

function expectUnique(solved: Solution, spec: Problem) {
  expect(solved.status).toBe('unique');
  const shape = field(spec, solved.C1!, solved.C2!);
  assertOperator(spec, shape.T);
  const domain = domainOf(spec);
  expectBoundary(spec, shape.T, (r) => shape.dTdx(r));
  const mid = domain.solid ? domain.s1 / 2 : (domain.s0 + domain.s1) / 2;
  const laplacian =
    domain.kind === 'cylinder'
      ? shape.d2Tdx2(mid) + shape.dTdx(mid) / mid
      : shape.d2Tdx2(mid) + (2 * shape.dTdx(mid)) / mid;
  expect(Math.abs(-spec.k * laplacian - spec.eGen)).toBeLessThan(1e-9);
}

type Kind = BoundaryCondition['type'];
const kinds: Kind[] = ['temperature', 'flux', 'insulated', 'symmetry', 'convection'];

function variants(kind: Kind, face: 'left' | 'right'): BoundaryCondition[] {
  switch (kind) {
    case 'temperature':
      return [{ type: 'temperature', T: face === 'left' ? 80 : 20 }];
    case 'flux':
      return [
        { type: 'flux', q: 6, direction: 'into' },
        { type: 'flux', q: 6, direction: 'out' },
      ];
    case 'insulated':
      return [{ type: 'insulated' }];
    case 'symmetry':
      return [{ type: 'symmetry' }];
    case 'convection':
      return [{ type: 'convection', h: face === 'left' ? 8 : 16, Tinf: face === 'left' ? 40 : 10 }];
  }
}

function consistent(kind: 'cylinder' | 'sphere', eGen: number, left: BoundaryCondition, right: BoundaryCondition): boolean {
  const q0 = neumannQ('left', left);
  const q1 = neumannQ('right', right);
  if (q0 === null || q1 === null) return false;
  const r1 = 0.5;
  const r2 = 1;
  const residual =
    kind === 'cylinder'
      ? 2 * r1 * q0 - 2 * r2 * q1 + eGen * (r2 * r2 - r1 * r1)
      : r1 * r1 * q0 - r2 * r2 * q1 + (eGen / 3) * (r2 ** 3 - r1 ** 3);
  const scale = Math.max(1, Math.abs(q0), Math.abs(q1), Math.abs(eGen));
  return Math.abs(residual) <= 1e-8 * scale;
}

describe.each(['cylinder', 'sphere'] as const)('%s hollow boundary pairs', (kind) => {
  for (const leftKind of kinds) {
    for (const rightKind of kinds) {
      for (const eGen of [0, 32]) {
        for (const left of variants(leftKind, 'left')) {
          for (const right of variants(rightKind, 'right')) {
            const spec = hollow(kind, eGen, left, right);
            it(`${leftKind}/${left.type === 'flux' ? left.direction : left.type} + ${rightKind}/${right.type === 'flux' ? right.direction : right.type} e=${eGen}`, () => {
              const solved = solve(spec);
              const q0 = neumannQ('left', left);
              const q1 = neumannQ('right', right);
              if (q0 !== null && q1 !== null) {
                if (consistent(kind, eGen, left, right)) {
                  expect(solved.status).toBe('nonunique');
                  expect(solved.C1).not.toBeNull();
                  const shape = field(spec, solved.C1!, 25);
                  assertOperator(spec, shape.T);
                } else {
                  expect(solved.status).toBe('nosolution');
                }
              } else {
                expectUnique(solved, spec);
              }
            });
          }
        }
      }
    }
  }
});

describe('solid radial bodies', () => {
  it('solid cylinder convection matches the fuel-rod formula', () => {
    const spec = solid('cylinder', 200000, { type: 'convection', h: 40, Tinf: 30 });
    spec.k = 10;
    spec.r2 = 0.05;
    const solved = solve(spec);
    expectUnique(solved, spec);
    const shape = field(spec, solved.C1!, solved.C2!);
    expect(shape.T(0)).toBeCloseTo(167.5, 9);
    expect(shape.T(0.05)).toBeCloseTo(155, 9);
    expect(shape.q(0.05)).toBeCloseTo(5000, 9);
    expect(shape.dTdx(0)).toBeCloseTo(0, 12);
  });

  it('solid sphere convection matches the uniform-generation formula', () => {
    const spec = solid('sphere', 300000, { type: 'convection', h: 50, Tinf: 25 });
    spec.k = 8;
    spec.r2 = 0.04;
    const solved = solve(spec);
    expectUnique(solved, spec);
    const shape = field(spec, solved.C1!, solved.C2!);
    expect(shape.T(0)).toBeCloseTo(115, 9);
    expect(shape.T(0.04)).toBeCloseTo(105, 9);
    expect(shape.q(0.04)).toBeCloseTo(4000, 9);
  });

  it('a closed solid cylinder with generation has no steady solution', () => {
    const solved = solve(solid('cylinder', 32, { type: 'insulated' }));
    expect(solved.status).toBe('nosolution');
  });

  it('a closed solid sphere without generation is any uniform temperature', () => {
    const solved = solve(solid('sphere', 0, { type: 'insulated' }));
    expect(solved.status).toBe('nonunique');
    expect(solved.C1).toBeCloseTo(0, 12);
  });

  it('an outer flux that carries away the generation is non-unique', () => {
    const solved = solve(solid('cylinder', 32, { type: 'flux', q: 16, direction: 'out' }));
    expect(solved.status).toBe('nonunique');
    expect(solved.C1).toBeCloseTo(0, 12);
  });

  it('an outer flux that does not match generation has no steady solution', () => {
    const solved = solve(solid('sphere', 32, { type: 'flux', q: 4, direction: 'out' }));
    expect(solved.status).toBe('nosolution');
  });
});

describe('classic radial profiles', () => {
  it('hollow cylinder with two temperatures and no generation follows the log profile', () => {
    const spec = hollow('cylinder', 0, { type: 'temperature', T: 80 }, { type: 'temperature', T: 20 });
    const solved = solve(spec);
    expectUnique(solved, spec);
    const shape = field(spec, solved.C1!, solved.C2!);
    const c1 = (20 - 80) / Math.log(1 / 0.5);
    expect(shape.T(0.5)).toBeCloseTo(80, 9);
    expect(shape.T(1)).toBeCloseTo(20, 9);
    expect(shape.q(0.5) * 0.5).toBeCloseTo(-k * c1, 9);
    expect(shape.q(1) * 1).toBeCloseTo(-k * c1, 9);
  });

  it('hollow sphere with two temperatures and no generation follows the 1/r profile', () => {
    const spec = hollow('sphere', 0, { type: 'temperature', T: 90 }, { type: 'temperature', T: 20 });
    const solved = solve(spec);
    expectUnique(solved, spec);
    const shape = field(spec, solved.C1!, solved.C2!);
    const c1 = (90 - 20) / (1 / 0.5 - 1 / 1);
    expect(shape.T(0.5)).toBeCloseTo(90, 9);
    expect(shape.T(1)).toBeCloseTo(20, 9);
    expect(shape.q(0.5) * 0.25).toBeCloseTo(k * c1, 8);
    expect(shape.q(1)).toBeCloseTo(k * c1, 8);
  });

  it('the chapter presets solve', () => {
    for (const id of ['resistance-wire', 'insulated-pipe', 'spherical-shell', 'fuel-sphere']) {
      const preset = PRESETS.find((item) => item.id === id);
      expect(preset).toBeTruthy();
      const spec = toProblem({ ...preset!.state, presetId: id, selectedFace: 'left', selectedTerm: null, referenceC2: 40, directions: [...preset!.state.directions] });
      const solved = solve(spec);
      expectUnique(solved, spec);
    }
  });
});

describe('coordinate equations', () => {
  it('keeps the Cartesian reduced equation for the default wall', () => {
    expect(reducedTex(assumptionsOf({ ...PRESETS[0].state, presetId: null, selectedFace: 'left', selectedTerm: null, referenceC2: 0, directions: [...PRESETS[0].state.directions] }))).toBe(
      '\\dfrac{d^{2} T}{d x^{2}}+\\dfrac{\\dot{e}_{\\text{gen}}}{k} = 0',
    );
  });

  it('writes the constant-k cylindrical radial equation', () => {
    const assumptions = assumptionsOf({
      ...PRESETS.find((item) => item.id === 'resistance-wire')!.state,
      presetId: null,
      selectedFace: 'left',
      selectedTerm: null,
      referenceC2: 0,
      directions: ['+r'],
    });
    expect(reducedTex(assumptions)).toBe(
      '\\dfrac{1}{r}\\dfrac{d}{dr}\\left(r\\dfrac{dT}{dr}\\right)+\\dfrac{\\dot{e}_{\\text{gen}}}{k} = 0',
    );
    const variable = differentialTerms({ ...assumptions, constantK: false, steady: false, dimension: '3D', directions: ['+r', '+phi', '+z'] });
    const live = variable.filter((term) => !term.dropped).map((term) => term.tex).join(' + ');
    expect(live).toContain('\\dfrac{1}{r}\\dfrac{\\partial}{\\partial r}\\left(kr\\dfrac{\\partial T}{\\partial r}\\right)');
    expect(live).toContain('\\dot{e}_{\\text{gen}}');
    expect(live).toContain('\\rho c \\dfrac{\\partial T}{\\partial t}');
  });

  it('writes the constant-k spherical radial equation and the variable-k angular terms', () => {
    const assumptions = assumptionsOf({
      ...PRESETS.find((item) => item.id === 'fuel-sphere')!.state,
      presetId: null,
      selectedFace: 'left',
      selectedTerm: null,
      referenceC2: 0,
      directions: ['+r'],
    });
    expect(reducedTex(assumptions)).toBe(
      '\\dfrac{1}{r^{2}}\\dfrac{d}{dr}\\left(r^{2}\\dfrac{dT}{dr}\\right)+\\dfrac{\\dot{e}_{\\text{gen}}}{k} = 0',
    );
    const full = reducedTex({ ...assumptions, constantK: false, steady: false, dimension: '3D', directions: ['+r', '+phi', '+theta'] });
    expect(full).toContain('\\dfrac{1}{r^{2}}\\dfrac{\\partial}{\\partial r}\\left(kr^{2}\\dfrac{\\partial T}{\\partial r}\\right)');
    expect(full).toContain('\\dfrac{1}{r^{2}\\sin^{2}\\theta}\\dfrac{\\partial}{\\partial \\phi}\\left(k\\dfrac{\\partial T}{\\partial \\phi}\\right)');
    expect(full).toContain('\\dfrac{1}{r^{2}\\sin\\theta}\\dfrac{\\partial}{\\partial \\theta}\\left(k\\sin\\theta\\dfrac{\\partial T}{\\partial \\theta}\\right)');
  });
});
