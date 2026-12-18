import katex from 'katex';
import { describe, expect, it } from 'vitest';
import { defaultDirections, directionsFor } from './assumptions';
import { algebra } from './algebra';
import {
  controlVolumeTerms,
  differentialTerms,
  fourierLine,
  reductionSteps,
  reducedTex,
} from './equation';
import { buildDerivation } from './derive';
import { derivation2DForAudit } from './derive2d';
import { derivation3DForAudit } from './derive3d';
import { rectangleProblem } from './sov2d';
import { blockProblem } from './sov3d';
import { PRESETS, stateFromPreset } from './presets';
import { energyBalance, solve } from './solve';
import { translate } from './translate';
import {
  toProblem,
  type Assumptions,
  type BoundaryCondition,
  type CoordinateSystem,
  type Dimension,
  type FaceId,
  type Geometry,
  type Problem,
} from '../types';

/** LaTeX command names that must keep their leading backslash in generated math. */
const BARE_COMMAND = /(?<!\\)(?:infty|partial|theta|phi|alpha|Delta|dfrac|nabla|rho|omega|times|quad|cdot|sin|ln|pi)\b/;

const UI_SYMBOLS = [
  'L',
  'H',
  'W',
  'k',
  'r_0',
  'r_1',
  'r_2',
  'T_1',
  'T_2',
  'T_3',
  'T_4',
  'T_5',
  'T_6',
  'h_1',
  'h_2',
  'h_3',
  'h_4',
  'h_5',
  'h_6',
  'T_{\\infty 1}',
  'T_{\\infty 2}',
  'T_{\\infty 3}',
  'T_{\\infty 4}',
  'T_{\\infty 5}',
  'T_{\\infty 6}',
  '\\dot{e}_{\\text{gen}}',
  '\\dot{q}_{0}',
  '\\dot{q}_{L}',
  '\\dot{q}_{y,0}',
  '\\dot{q}_{H}',
  '\\dot{q}_{z,0}',
  '\\dot{q}_{W}',
  '\\dot{q}_{1}',
  '\\dot{q}_{2}',
];

function boundaryCases(face: FaceId): BoundaryCondition[] {
  const low = face === 'left' || face === 'bottom' || face === 'back';
  return [
    { type: 'temperature', T: low ? 120 : 40 },
    { type: 'flux', q: 800, direction: 'into' },
    { type: 'flux', q: 800, direction: 'out' },
    { type: 'insulated' },
    { type: 'symmetry' },
    { type: 'convection', h: low ? 30 : 20, Tinf: low ? 90 : 15 },
  ];
}

function makeProblem(
  coordinate: CoordinateSystem,
  geometry: Geometry,
  eGen: number,
  left: BoundaryCondition,
  right: BoundaryCondition,
): Problem {
  const radial = coordinate !== 'cartesian';
  const solid = radial && geometry === 'solid';
  return {
    coordinate,
    geometry: radial ? (solid ? 'solid' : 'hollow') : 'plane',
    L: 0.2,
    k: 5,
    eGen,
    r1: solid ? 0 : 0.03,
    r2: radial ? 0.08 : 0.2,
    left: solid ? { type: 'symmetry' } : left,
    right,
  };
}

function assumptionsFor(problem: Problem, dimension: Dimension, directions: Assumptions['directions'], steady: boolean, constantK: boolean): Assumptions {
  return {
    coordinate: problem.coordinate ?? 'cartesian',
    dimension,
    steady,
    constantK,
    generation: problem.eGen !== 0,
    directions,
  };
}

function addProse(text: string, math: Set<string>) {
  for (const match of text.matchAll(/\$([^$]+)\$/g)) {
    math.add(match[1]);
  }
}

function addTex(text: string, math: Set<string>) {
  const trimmed = text.trim();
  if (trimmed) math.add(trimmed);
}

function collectTranslation(coordinate: CoordinateSystem, geometry: Geometry, math: Set<string>) {
  const faces: FaceId[] = coordinate === 'cartesian' ? ['left', 'right', 'bottom', 'top', 'back', 'front'] : ['left', 'right'];
  for (const face of faces) {
    for (const bc of boundaryCases(face)) {
      const translation = translate(face, bc, { coordinate, geometry });
      addProse(translation.physical, math);
      addProse(translation.balanceProse, math);
      addProse(translation.fourierProse, math);
      addProse(translation.finalProse, math);
      for (const tex of [...translation.balanceTex, ...translation.fourierTex, ...translation.finalTex, translation.substitutedTex]) {
        addTex(tex, math);
      }
    }
  }
}

function collectEquation(assumptions: Assumptions, math: Set<string>) {
  for (const term of [...differentialTerms(assumptions), ...controlVolumeTerms(assumptions)]) {
    addTex(term.tex, math);
  }
  addTex(reducedTex(assumptions), math);
  addTex(fourierLine(assumptions).math, math);
  for (const step of reductionSteps(assumptions)) {
    addTex(step.tex, math);
  }
}

function collectSolved(problem: Problem, math: Set<string>) {
  const coordinate = problem.coordinate ?? 'cartesian';
  const assumptions = assumptionsFor(problem, '1D', defaultDirections(coordinate, '1D'), true, true);
  const solved = solve(problem);
  const derivation = buildDerivation(assumptions, problem, solved, 40);
  for (const step of derivation.steps) {
    addProse(step.prose, math);
    for (const tex of step.math) addTex(tex, math);
  }
  if (solved.C1 !== null) addTex(energyBalance(problem, solved.C1).tex, math);
  if (coordinate === 'cartesian') {
    const closed = algebra(problem);
    for (const tex of [closed.c1Tex, closed.c2Tex, closed.tTex, closed.qTex]) {
      if (tex.includes('\\') || tex.includes('_') || tex.includes('^')) addTex(tex, math);
    }
  }
}

function renderAll(math: Set<string>) {
  const failures: string[] = [];
  for (const expression of math) {
    const bare = expression.match(BARE_COMMAND);
    if (bare) failures.push(`unescaped ${bare[0]} in ${expression}`);
    try {
      katex.renderToString(expression, { throwOnError: true, strict: 'ignore', output: 'html' });
    } catch (error) {
      failures.push(`${expression} :: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return failures;
}

describe('KaTeX audit', () => {
  it('renders the right-face fluid temperature with \\infty', () => {
    const translation = translate('right', { type: 'convection', h: 80, Tinf: 25 });
    const joined = [translation.physical, translation.balanceProse, translation.fourierProse, translation.finalProse].join('\n');
    expect(joined).toContain('$T_{\\infty 2}$');
    expect(joined).not.toMatch(/(?<!\\)infty/);
    for (const match of joined.matchAll(/\$([^$]+)\$/g)) {
      expect(() => katex.renderToString(match[1], { throwOnError: true })).not.toThrow();
    }
  });

  it('renders every generated expression and rejects a bare infty', () => {
    const math = new Set<string>(UI_SYMBOLS);
    const coordinates: CoordinateSystem[] = ['cartesian', 'cylindrical', 'spherical'];
    const dimensions: Dimension[] = ['1D', '2D', '3D'];

    for (const coordinate of coordinates) {
      collectTranslation(coordinate, coordinate === 'cartesian' ? 'plane' : 'hollow', math);
      if (coordinate !== 'cartesian') collectTranslation(coordinate, 'solid', math);
      for (const dimension of dimensions) {
        for (const steady of [true, false]) {
          for (const constantK of [true, false]) {
            for (const generation of [true, false]) {
              const directionSets = [defaultDirections(coordinate, dimension), directionsFor(coordinate, dimension), [] as Assumptions['directions']];
              for (const directions of directionSets) {
                collectEquation(
                  { coordinate, dimension, steady, constantK, generation, directions },
                  math,
                );
              }
            }
          }
        }
      }
    }

    for (const preset of PRESETS) {
      const state = stateFromPreset(preset);
      collectSolved(toProblem(state), math);
    }

    const plate = derivation2DForAudit(
      rectangleProblem({
        L: 0.2,
        H: 0.12,
        k: 4,
        eGen: 5000,
        left: { type: 'temperature', T: 80 },
        right: { type: 'convection', h: 20, Tinf: 20 },
        bottom: { type: 'insulated' },
        top: { type: 'temperature', T: 40 },
      }),
    );
    for (const step of plate.steps) {
      addProse(step.prose, math);
      for (const tex of step.math) addTex(tex, math);
      for (const term of step.struck ?? []) addTex(term.tex, math);
    }

    const block = derivation3DForAudit(
      blockProblem({
        L: 0.2,
        H: 0.12,
        W: 0.1,
        k: 4,
        eGen: 5000,
        left: { type: 'temperature', T: 80 },
        right: { type: 'convection', h: 20, Tinf: 20 },
        bottom: { type: 'insulated' },
        top: { type: 'temperature', T: 40 },
        back: { type: 'insulated' },
        front: { type: 'temperature', T: 30 },
      }),
    );
    for (const step of block.steps) {
      addProse(step.prose, math);
      for (const tex of step.math) addTex(tex, math);
      for (const term of step.struck ?? []) addTex(term.tex, math);
    }

    for (const coordinate of coordinates) {
      const geometries: Geometry[] = coordinate === 'cartesian' ? ['plane'] : ['hollow', 'solid'];
      for (const geometry of geometries) {
        for (const eGen of [0, 4000]) {
          for (const left of boundaryCases('left')) {
            for (const right of boundaryCases('right')) {
              collectSolved(makeProblem(coordinate, geometry, eGen, left, right), math);
            }
          }
        }
      }
    }

    const failures = renderAll(math);
    expect(failures, failures.slice(0, 8).join('\n')).toEqual([]);
    expect(math.size).toBeGreaterThan(40);
  });
});
