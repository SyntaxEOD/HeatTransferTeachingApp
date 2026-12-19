import type { AppState } from '../types';

export interface Preset {
  id: string;
  name: string;
  detail: string;
  chapter: string;
  state: Omit<AppState, 'presetId' | 'selectedFace' | 'selectedTerm' | 'referenceC2'>;
}

const shared = {
  coordinate: 'cartesian' as const,
  geometry: 'plane' as const,
  dimension: '1D' as const,
  mode: 'differential' as const,
  steady: true,
  constantK: true,
  directions: ['+x'] as const,
  L: 0.1,
  H: 0.2,
  W: 0.12,
  r1: 0.03,
  r2: 0.06,
  top: { type: 'insulated' as const },
  bottom: { type: 'insulated' as const },
  front: { type: 'insulated' as const },
  back: { type: 'insulated' as const },
};

export const PRESETS: Preset[] = [
  {
    id: 'generation-convection',
    name: 'Generation, cooled edge',
    detail: 'Insulated left, convection right',
    chapter: 'Ch. 2',
    state: {
      ...shared,
      directions: ['+x'],
      generation: true,
      L: 0.125,
      k: 8,
      eGen: 64000,
      left: { type: 'insulated' },
      right: { type: 'convection', h: 80, Tinf: 25 },
    },
  },
  {
    id: 'furnace-wall',
    name: 'Furnace wall',
    detail: 'T₁ and T₂, no generation',
    chapter: 'Ch. 2',
    state: {
      ...shared,
      directions: ['+x'],
      generation: false,
      L: 0.2,
      k: 0.72,
      eGen: 0,
      left: { type: 'temperature', T: 160 },
      right: { type: 'temperature', T: 35 },
    },
  },
  {
    id: 'plate-generation',
    name: 'Plate with generation',
    detail: 'Both faces at fixed temperatures',
    chapter: 'Ch. 2',
    state: {
      ...shared,
      directions: ['+x'],
      generation: true,
      L: 0.1,
      k: 10,
      eGen: 200000,
      left: { type: 'temperature', T: 100 },
      right: { type: 'temperature', T: 60 },
    },
  },
  {
    id: 'imposed-flux',
    name: 'Imposed heat flux',
    detail: 'Flux into the left face, cooled on the right',
    chapter: 'Ch. 2',
    state: {
      ...shared,
      directions: ['+x'],
      generation: false,
      L: 0.1,
      k: 5,
      eGen: 0,
      left: { type: 'flux', q: 2000, direction: 'into' },
      right: { type: 'convection', h: 25, Tinf: 22 },
    },
  },
  {
    id: 'winter-wall',
    name: 'Winter wall',
    detail: 'Convection on both faces',
    chapter: 'Ch. 2',
    state: {
      ...shared,
      directions: ['+x'],
      generation: false,
      L: 0.2,
      k: 0.8,
      eGen: 0,
      left: { type: 'convection', h: 10, Tinf: 22 },
      right: { type: 'convection', h: 20, Tinf: -5 },
    },
  },
  {
    id: 'resistance-wire',
    name: 'Resistance wire',
    detail: 'Solid cylinder, generation, cooled outside',
    chapter: 'Ch. 2',
    state: {
      ...shared,
      coordinate: 'cylindrical',
      geometry: 'solid',
      directions: ['+r'],
      generation: true,
      r1: 0,
      r2: 0.05,
      k: 10,
      eGen: 200000,
      left: { type: 'symmetry' },
      right: { type: 'convection', h: 40, Tinf: 30 },
    },
  },
  {
    id: 'insulated-pipe',
    name: 'Insulated pipe',
    detail: 'Hollow cylinder, hot inside, air outside',
    chapter: 'Ch. 2',
    state: {
      ...shared,
      coordinate: 'cylindrical',
      geometry: 'hollow',
      directions: ['+r'],
      generation: false,
      r1: 0.03,
      r2: 0.06,
      k: 0.05,
      eGen: 0,
      left: { type: 'temperature', T: 140 },
      right: { type: 'convection', h: 10, Tinf: 5 },
    },
  },
  {
    id: 'spherical-shell',
    name: 'Spherical shell',
    detail: 'Hollow sphere, two surface temperatures',
    chapter: 'Ch. 2',
    state: {
      ...shared,
      coordinate: 'spherical',
      geometry: 'hollow',
      directions: ['+r'],
      generation: false,
      r1: 0.1,
      r2: 0.16,
      k: 1.2,
      eGen: 0,
      left: { type: 'temperature', T: 90 },
      right: { type: 'temperature', T: 20 },
    },
  },
  {
    id: 'fuel-sphere',
    name: 'Fuel sphere',
    detail: 'Solid sphere, generation, cooled outside',
    chapter: 'Ch. 2',
    state: {
      ...shared,
      coordinate: 'spherical',
      geometry: 'solid',
      directions: ['+r'],
      generation: true,
      r1: 0,
      r2: 0.04,
      k: 8,
      eGen: 300000,
      left: { type: 'symmetry' },
      right: { type: 'convection', h: 50, Tinf: 25 },
    },
  },
];

export function stateFromPreset(preset: Preset): AppState {
  return {
    ...preset.state,
    directions: [...preset.state.directions],
    presetId: preset.id,
    selectedFace: 'left',
    selectedTerm: null,
    referenceC2: 40,
  };
}

export const INITIAL_STATE: AppState = stateFromPreset(PRESETS[0]);
