import { describe, expect, it } from 'vitest';
import { INITIAL_STATE, PRESETS, stateFromPreset } from './presets';
import { solve } from './solve';
import { translate } from './translate';
import {
  boundaryOf,
  facesFor,
  faceStation,
  faceSummary,
  isLowFace,
} from './faces';
import { defaultBoundary, toProblem, type AppState, type FaceId } from '../types';

const extraFaces: FaceId[] = ['bottom', 'top', 'back', 'front'];

describe('faces for each setup', () => {
  it('shows two Cartesian faces in 1-D, four in 2-D, and six in 3-D', () => {
    expect(facesFor('cartesian', '1D')).toEqual(['left', 'right']);
    expect(facesFor('cartesian', '2D')).toEqual(['left', 'right', 'bottom', 'top']);
    expect(facesFor('cartesian', '3D')).toEqual(['left', 'right', 'bottom', 'top', 'back', 'front']);
  });

  it('adds the extra cylindrical and spherical surfaces in 2-D and 3-D', () => {
    expect(facesFor('cylindrical', '1D')).toEqual(['left', 'right']);
    expect(facesFor('cylindrical', '2D', { radialPlane: 'rz' })).toEqual(['left', 'right', 'bottom', 'top']);
    expect(facesFor('cylindrical', '2D', { radialPlane: 'rphi', phiMax: Math.PI / 2 })).toEqual(['left', 'right', 'back', 'front']);
    expect(facesFor('spherical', '2D', { thetaMax: Math.PI / 2 })).toEqual(['left', 'right', 'top']);
    expect(facesFor('spherical', '3D', { thetaMax: Math.PI, phiMax: Math.PI * 2 })).toEqual(['left', 'right']);
  });

  it('treats left, bottom, and back as the low-coordinate faces', () => {
    expect(isLowFace('left')).toBe(true);
    expect(isLowFace('bottom')).toBe(true);
    expect(isLowFace('back')).toBe(true);
    expect(isLowFace('right')).toBe(false);
    expect(isLowFace('top')).toBe(false);
    expect(isLowFace('front')).toBe(false);
  });
});

describe('multi-face boundary storage', () => {
  it('keeps left and right on 1-D presets so the existing solver still runs', () => {
    const spec = toProblem(INITIAL_STATE);
    expect(spec.left).toEqual(INITIAL_STATE.left);
    expect(spec.right).toEqual(INITIAL_STATE.right);
    expect(solve(spec).status).toBe('unique');
    expect(PRESETS.every((preset) => preset.state.left && preset.state.right)).toBe(true);
  });

  it('stores an independent boundary condition on every Cartesian face', () => {
    const state: AppState = {
      ...stateFromPreset(PRESETS[1]),
      bottom: { type: 'temperature', T: 80 },
      top: { type: 'convection', h: 12, Tinf: 18 },
      back: { type: 'flux', q: 500, direction: 'into' },
      front: { type: 'symmetry' },
    };
    expect(boundaryOf(state, 'bottom')).toEqual({ type: 'temperature', T: 80 });
    expect(boundaryOf(state, 'top')).toEqual({ type: 'convection', h: 12, Tinf: 18 });
    expect(boundaryOf(state, 'back')).toEqual({ type: 'flux', q: 500, direction: 'into' });
    expect(boundaryOf(state, 'front')).toEqual({ type: 'symmetry' });
    const spec = toProblem(state);
    expect(spec.bottom).toEqual(state.bottom);
    expect(spec.top).toEqual(state.top);
    expect(spec.back).toEqual(state.back);
    expect(spec.front).toEqual(state.front);
    expect(spec.left).toEqual(state.left);
    expect(spec.right).toEqual(state.right);
  });

  it('defaults side faces to insulated so a 1-D wall stays one-dimensional until they are edited', () => {
    for (const face of extraFaces) {
      expect(INITIAL_STATE[face]).toEqual({ type: 'insulated' });
    }
  });

  it('uses low-face defaults on bottom and back, and high-face defaults on top and front', () => {
    expect(defaultBoundary('temperature', 'bottom')).toEqual({ type: 'temperature', T: 180 });
    expect(defaultBoundary('temperature', 'top')).toEqual({ type: 'temperature', T: 40 });
    expect(defaultBoundary('flux', 'back')).toEqual({ type: 'flux', q: 1000, direction: 'into' });
    expect(defaultBoundary('flux', 'front')).toEqual({ type: 'flux', q: 1000, direction: 'out' });
  });
});

describe('y and z size inputs', () => {
  it('stores H and W on the app state and passes them through to the problem', () => {
    const state = { ...INITIAL_STATE, H: 0.25, W: 0.08 };
    expect(state.H).toBe(0.25);
    expect(state.W).toBe(0.08);
    const spec = toProblem(state);
    expect(spec.H).toBe(0.25);
    expect(spec.W).toBe(0.08);
    expect(spec.L).toBe(INITIAL_STATE.L);
  });

  it('gives every preset a height and a depth', () => {
    for (const preset of PRESETS) {
      const state = stateFromPreset(preset);
      expect(state.H).toBeGreaterThan(0);
      expect(state.W).toBeGreaterThan(0);
    }
  });
});

describe('four-part translation on every Cartesian face', () => {
  it('writes heat entering a low-coordinate face as a positive axis flux', () => {
    const bottom = translate('bottom', { type: 'flux', q: 900, direction: 'into' });
    expect(bottom.balanceTex.join(' ')).toContain('+\\dot{q}_{y,0}');
    expect(bottom.finalTex.join(' ')).toContain('-k');
    expect(bottom.finalTex.join(' ')).toContain('\\partial T}{\\partial y}');

    const back = translate('back', { type: 'flux', q: 900, direction: 'into' });
    expect(back.balanceTex.join(' ')).toContain('+\\dot{q}_{z,0}');
    expect(back.finalTex.join(' ')).toContain('\\partial T}{\\partial z}');
  });

  it('writes heat entering a high-coordinate face as a negative axis flux', () => {
    const top = translate('top', { type: 'flux', q: 900, direction: 'into' });
    expect(top.balanceTex.join(' ')).toContain('-\\dot{q}_{H}');
    expect(top.fourierTex.join(' ')).toContain('\\partial y');

    const front = translate('front', { type: 'flux', q: 900, direction: 'into' });
    expect(front.balanceTex.join(' ')).toContain('-\\dot{q}_{W}');
    expect(front.fourierTex.join(' ')).toContain('\\partial z');
  });

  it('keeps the four teaching parts on a y-face convection condition', () => {
    const translation = translate('top', { type: 'convection', h: 25, Tinf: 20 });
    expect(translation.physical.length).toBeGreaterThan(20);
    expect(translation.balanceProse.length).toBeGreaterThan(20);
    expect(translation.fourierProse.length).toBeGreaterThan(20);
    expect(translation.finalProse.length).toBeGreaterThan(10);
    expect(translation.finalTex.join(' ')).toContain('T_{\\infty 4}');
    expect(translation.finalTex.join(' ')).toContain('h_4');
    expect(translate('top', { type: 'insulated' }).fourierProse).toContain('q̇_y');
    expect(translate('top', { type: 'insulated' }).fourierProse).not.toContain('\\dot{q}');
  });

  it('still writes the original x-face mathematical conditions', () => {
    expect(translate('left', { type: 'temperature', T: 100 }).finalTex).toEqual(['T(0) = T_1']);
    expect(translate('right', { type: 'insulated' }).finalTex).toEqual(['\\left.\\dfrac{dT}{dx}\\right|_{x=L} = 0']);
  });
});

describe('diagram labels', () => {
  it('names each station and summarizes its boundary condition', () => {
    expect(faceStation('bottom')).toBe('y = 0');
    expect(faceStation('front')).toBe('z = W');
    expect(faceSummary({ type: 'temperature', T: 75 }, 'top').title).toBe('T₄ fixed');
    expect(faceSummary({ type: 'insulated' }, 'back').title).toBe('Adiabatic');
  });
});
