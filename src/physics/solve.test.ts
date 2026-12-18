import { describe, expect, it } from 'vitest';
import { algebra } from './algebra';
import { reducedTex, differentialTerms } from './equation';
import { INITIAL_STATE, PRESETS } from './presets';
import { field, solve, type Solution } from './solve';
import type { BoundaryCondition, FaceId, Problem } from '../types';
import { assumptionsOf, toProblem } from '../types';

const L = 0.25;
const k = 4;

function problem(eGen: number, left: BoundaryCondition, right: BoundaryCondition): Problem {
  return { L, k, eGen, left, right };
}

/** Independent statement of the +x flux a Neumann BC prescribes. */
function neumannQx(face: FaceId, bc: BoundaryCondition): number | null {
  if (bc.type === 'insulated' || bc.type === 'symmetry') return 0;
  if (bc.type === 'flux') {
    if (face === 'left') return bc.direction === 'into' ? bc.q : -bc.q;
    return bc.direction === 'out' ? bc.q : -bc.q;
  }
  return null;
}

function reconstructedSecondDerivative(T: (x: number) => number, length: number): number {
  const t0 = T(0);
  const tm = T(length / 2);
  const tL = T(length);
  const a = (2 * (tL - 2 * tm + t0)) / (length * length);
  return 2 * a;
}

function assertBoundary(face: FaceId, bc: BoundaryCondition, T: (x: number) => number, dTdx: (x: number) => number, conductivity: number, length: number) {
  const x = face === 'left' ? 0 : length;
  const qx = -conductivity * dTdx(x);
  if (bc.type === 'temperature') {
    expect(Math.abs(T(x) - bc.T)).toBeLessThan(1e-9);
    return;
  }
  if (bc.type === 'insulated' || bc.type === 'symmetry') {
    expect(Math.abs(dTdx(x))).toBeLessThan(1e-9);
    expect(Math.abs(qx)).toBeLessThan(1e-9);
    return;
  }
  if (bc.type === 'flux') {
    const expected = neumannQx(face, bc);
    expect(expected).not.toBeNull();
    expect(Math.abs(qx - expected!)).toBeLessThan(1e-9);
    return;
  }
  const expected = face === 'left' ? bc.h * (bc.Tinf - T(x)) : bc.h * (T(x) - bc.Tinf);
  expect(Math.abs(qx - expected)).toBeLessThan(1e-9);
}

function assertOde(T: (x: number) => number, eGen: number, conductivity: number, length: number) {
  const second = reconstructedSecondDerivative(T, length);
  expect(Math.abs(-conductivity * second - eGen)).toBeLessThan(1e-9);
}

function expectWellPosed(solved: Solution, spec: Problem) {
  expect(solved.status).toBe('unique');
  expect(solved.C1).not.toBeNull();
  expect(solved.C2).not.toBeNull();
  const shape = field(spec, solved.C1!, solved.C2!);
  assertOde(shape.T, spec.eGen, spec.k, spec.L);
  assertBoundary('left', spec.left, shape.T, shape.dTdx, spec.k, spec.L);
  assertBoundary('right', spec.right, shape.T, shape.dTdx, spec.k, spec.L);
  const closed = algebra(spec);
  expect(closed.status).toBe('unique');
  expect(closed.C1).not.toBeNull();
  expect(closed.C2).not.toBeNull();
  expect(Math.abs(closed.C1! - solved.C1!)).toBeLessThan(1e-9);
  expect(Math.abs(closed.C2! - solved.C2!)).toBeLessThan(1e-9);
}

type Kind = BoundaryCondition['type'];
const kinds: Kind[] = ['temperature', 'flux', 'insulated', 'symmetry', 'convection'];

function variants(kind: Kind, face: FaceId): BoundaryCondition[] {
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

describe('every boundary-condition pair', () => {
  for (const leftKind of kinds) {
    for (const rightKind of kinds) {
      for (const eGen of [0, 32]) {
        for (const left of variants(leftKind, 'left')) {
          for (const right of variants(rightKind, 'right')) {
            const label = `${leftKind}/${describeBc(left)} + ${rightKind}/${describeBc(right)} e=${eGen}`;
            it(label, () => {
              const spec = problem(eGen, left, right);
              const solved = solve(spec);
              const q0 = neumannQx('left', left);
              const qL = neumannQx('right', right);
              if (q0 !== null && qL !== null) {
                const residual = q0 - qL + eGen * L;
                const scale = Math.max(1, Math.abs(q0), Math.abs(qL), Math.abs(eGen * L));
                if (Math.abs(residual) <= 1e-8 * scale) {
                  expect(solved.status).toBe('nonunique');
                  expect(solved.C1).not.toBeNull();
                  expect(solved.C2).toBeNull();
                  const closed = algebra(spec);
                  expect(closed.status).toBe('nonunique');
                  expect(Math.abs(closed.C1! - solved.C1!)).toBeLessThan(1e-9);
                  const shape = field(spec, solved.C1!, 0);
                  assertOde(shape.T, eGen, k, L);
                  expect(Math.abs(shape.dTdx(0) - -q0 / k)).toBeLessThan(1e-9);
                  expect(Math.abs(shape.dTdx(L) - -qL / k)).toBeLessThan(1e-9);
                } else {
                  expect(solved.status).toBe('nosolution');
                  expect(algebra(spec).status).toBe('nosolution');
                }
              } else {
                expectWellPosed(solved, spec);
              }
            });
          }
        }
      }
    }
  }
});

function describeBc(bc: BoundaryCondition): string {
  if (bc.type === 'flux') return bc.direction;
  return bc.type;
}

describe('hand-checked oracles', () => {
  it('insulated left and convection right with generation', () => {
    const spec = problem(32, { type: 'insulated' }, { type: 'convection', h: 8, Tinf: 10 });
    const solved = solve(spec);
    expectWellPosed(solved, spec);
    const shape = field(spec, solved.C1!, solved.C2!);
    // e L / h = 1, conduction drop = e L² / (2k) = 0.25, so T(0) = 11.25 and T(L) = 11.
    expect(shape.T(0)).toBeCloseTo(11.25, 9);
    expect(shape.T(L)).toBeCloseTo(11, 9);
    expect(shape.q(0)).toBeCloseTo(0, 9);
    expect(shape.q(L)).toBeCloseTo(8, 9);
  });

  it('two specified temperatures, no generation, is linear', () => {
    const spec = problem(0, { type: 'temperature', T: 80 }, { type: 'temperature', T: 20 });
    const solved = solve(spec);
    expectWellPosed(solved, spec);
    const shape = field(spec, solved.C1!, solved.C2!);
    expect(shape.T(0)).toBeCloseTo(80, 9);
    expect(shape.T(L)).toBeCloseTo(20, 9);
    expect(shape.q(0)).toBeCloseTo((k * (80 - 20)) / L, 9);
    expect(shape.q(L)).toBeCloseTo(shape.q(0), 9);
  });

  it('flux into the left face raises T(0) above the right temperature', () => {
    const spec = problem(0, { type: 'flux', q: 8, direction: 'into' }, { type: 'temperature', T: 20 });
    const solved = solve(spec);
    expectWellPosed(solved, spec);
    const shape = field(spec, solved.C1!, solved.C2!);
    expect(shape.T(0)).toBeCloseTo(20 + (8 * L) / k, 9);
    expect(shape.q(0)).toBeCloseTo(8, 9);
    expect(shape.dTdx(0)).toBeLessThan(0);
  });

  it('flux out of the left face reverses the slope', () => {
    const spec = problem(0, { type: 'flux', q: 8, direction: 'out' }, { type: 'temperature', T: 20 });
    const solved = solve(spec);
    expectWellPosed(solved, spec);
    const shape = field(spec, solved.C1!, solved.C2!);
    expect(shape.T(0)).toBeCloseTo(20 - (8 * L) / k, 9);
    expect(shape.q(0)).toBeCloseTo(-8, 9);
    expect(shape.dTdx(0)).toBeGreaterThan(0);
  });

  it('convection on both faces matches the resistance formula when generation is zero', () => {
    const spec = problem(
      0,
      { type: 'convection', h: 8, Tinf: 40 },
      { type: 'convection', h: 8, Tinf: 10 },
    );
    const solved = solve(spec);
    expectWellPosed(solved, spec);
    const resistance = 1 / 8 + L / k + 1 / 8;
    const q = (40 - 10) / resistance;
    const shape = field(spec, solved.C1!, solved.C2!);
    expect(shape.q(0)).toBeCloseTo(q, 9);
    expect(shape.T(0)).toBeCloseTo(40 - q / 8, 9);
    expect(shape.T(L)).toBeCloseTo(10 + q / 8, 9);
  });

  it('both faces insulated with generation has no steady solution', () => {
    const solved = solve(problem(32, { type: 'insulated' }, { type: 'insulated' }));
    expect(solved.status).toBe('nosolution');
    expect(solved.message.toLowerCase()).toContain('steady');
  });

  it('both faces insulated without generation is any uniform temperature', () => {
    const solved = solve(problem(0, { type: 'insulated' }, { type: 'symmetry' }));
    expect(solved.status).toBe('nonunique');
    expect(solved.C1).toBeCloseTo(0, 12);
    expect(solved.message.toLowerCase()).toContain('uniform');
  });

  it('equal fluxes with no generation are non-unique', () => {
    const solved = solve(
      problem(0, { type: 'flux', q: 8, direction: 'into' }, { type: 'flux', q: 8, direction: 'out' }),
    );
    expect(solved.status).toBe('nonunique');
    expect(solved.C1).toBeCloseTo(-8 / k, 12);
  });

  it('equal fluxes with generation violate the global balance', () => {
    const solved = solve(
      problem(32, { type: 'flux', q: 4, direction: 'into' }, { type: 'flux', q: 4, direction: 'out' }),
    );
    expect(solved.status).toBe('nosolution');
    expect(solved.message).toContain('ė_gen');
  });

  it('a left-face outflow that exactly removes the generation is non-unique', () => {
    // q̇_x(0) = −e L, q̇_x(L) = 0 → residual 0, temperature level free.
    const solved = solve(problem(32, { type: 'flux', q: 8, direction: 'out' }, { type: 'insulated' }));
    expect(solved.status).toBe('nonunique');
    expect(solved.C1).toBeCloseTo(8 / k, 12);
  });

  it('the default preset is the insulated wall cooled by convection', () => {
    const spec = toProblem(INITIAL_STATE);
    const solved = solve(spec);
    expectWellPosed(solved, spec);
    const shape = field(spec, solved.C1!, solved.C2!);
    expect(shape.T(0)).toBeCloseTo(187.5, 9);
    expect(shape.T(spec.L)).toBeCloseTo(125, 9);
    expect(shape.q(0)).toBeCloseTo(0, 9);
    expect(shape.q(spec.L)).toBeCloseTo(8000, 9);
    expect(PRESETS[0].id).toBe('generation-convection');
  });
});

describe('reduced equation', () => {
  it('drops y, z, and storage for the default 1-D steady wall and keeps generation', () => {
    const terms = differentialTerms(assumptionsOf(INITIAL_STATE));
    const byId = Object.fromEntries(terms.map((term) => [term.id, term]));
    expect(byId.x.dropped).toBe(false);
    expect(byId.y.dropped).toBe(true);
    expect(byId.z.dropped).toBe(true);
    expect(byId.gen.dropped).toBe(false);
    expect(byId.time.dropped).toBe(true);
    expect(reducedTex(assumptionsOf(INITIAL_STATE))).toBe(
      '\\dfrac{d^{2} T}{d x^{2}}+\\dfrac{\\dot{e}_{\\text{gen}}}{k} = 0',
    );
  });

  it('restores the time term and uses partials when the wall is transient', () => {
    const assumptions = { ...assumptionsOf(INITIAL_STATE), steady: false };
    const time = differentialTerms(assumptions).find((term) => term.id === 'time');
    expect(time?.dropped).toBe(false);
    expect(reducedTex(assumptions)).toContain('\\partial');
    expect(reducedTex(assumptions)).toContain('\\alpha');
  });
});
