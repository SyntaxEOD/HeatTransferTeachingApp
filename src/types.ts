export type Dimension = '1D' | '2D' | '3D';
export type EquationMode = 'differential' | 'control-volume';
export type CoordinateSystem = 'cartesian' | 'cylindrical' | 'spherical';
export type Geometry = 'plane' | 'hollow' | 'solid';
/** Which two coordinates a radial 2-D setup keeps. */
export type RadialPlane = 'rz' | 'rphi';
export type Axis = 'x' | 'y' | 'z' | 'r' | 'phi' | 'theta';
export type Direction =
  | '+x'
  | '-x'
  | '+y'
  | '-y'
  | '+z'
  | '-z'
  | '+r'
  | '-r'
  | '+phi'
  | '-phi'
  | '+theta'
  | '-theta';
export type FaceId = 'left' | 'right' | 'top' | 'bottom' | 'front' | 'back';
export type FluxDirection = 'into' | 'out';

export type BoundaryCondition =
  | { type: 'temperature'; T: number }
  | { type: 'flux'; q: number; direction: FluxDirection }
  | { type: 'insulated' }
  | { type: 'symmetry' }
  | { type: 'convection'; h: number; Tinf: number };

export interface Problem {
  L: number;
  /** Height along y on a plate or block. Cylinder length along z on a finite cylinder. */
  H?: number;
  /** Depth along z. Used by 3-D Cartesian setups. */
  W?: number;
  /** Sector angle φ, in radians. 2π is a full cylinder or a full sphere. */
  phiMax?: number;
  /** Polar angle θ from the +z axis, in radians. π is a full sphere. */
  thetaMax?: number;
  radialPlane?: RadialPlane;
  /** Added to the outer sphere temperature as polarAmp · cos θ. Zero keeps the surface uniform. */
  polarAmp?: number;
  /** Added to the outer sphere temperature as azimuthAmp · sin θ cos φ. */
  azimuthAmp?: number;
  k: number;
  /** Uniform volumetric generation. Zero when the generation assumption is off. */
  eGen: number;
  left: BoundaryCondition;
  right: BoundaryCondition;
  bottom?: BoundaryCondition;
  top?: BoundaryCondition;
  back?: BoundaryCondition;
  front?: BoundaryCondition;
  /** Omitted problems are the original Cartesian plane wall. */
  coordinate?: CoordinateSystem;
  geometry?: Geometry;
  r1?: number;
  r2?: number;
}

export interface AppState {
  presetId: string | null;
  coordinate: CoordinateSystem;
  geometry: Geometry;
  dimension: Dimension;
  mode: EquationMode;
  steady: boolean;
  constantK: boolean;
  generation: boolean;
  directions: Direction[];
  L: number;
  /** y extent of a 2-D plate or 3-D block, or the length of a finite cylinder. */
  H: number;
  /** z extent of a 3-D block. */
  W: number;
  phiMax: number;
  thetaMax: number;
  radialPlane: RadialPlane;
  polarAmp: number;
  azimuthAmp: number;
  r1: number;
  r2: number;
  k: number;
  /** Stored magnitude. Ignored by the solver while generation is off. */
  eGen: number;
  left: BoundaryCondition;
  right: BoundaryCondition;
  bottom: BoundaryCondition;
  top: BoundaryCondition;
  back: BoundaryCondition;
  front: BoundaryCondition;
  selectedFace: FaceId;
  selectedTerm: string | null;
  /** Additive constant used only when the Neumann problem is non-unique. */
  referenceC2: number;
  /** Uniform initial temperature for a transient case. */
  Ti: number;
  rho: number;
  cp: number;
  /** Time since the surface condition was applied, in seconds. */
  time: number;
  transientMethod: 'auto' | 'lumped' | 'series' | 'one-term' | 'semi-infinite';
  /** Cartesian transient body that extends to infinity away from the left face. */
  semiInfinite: boolean;
}

export interface Assumptions {
  coordinate: CoordinateSystem;
  dimension: Dimension;
  steady: boolean;
  constantK: boolean;
  generation: boolean;
  directions: Direction[];
}

export const BC_LABEL: Record<BoundaryCondition['type'], string> = {
  temperature: 'Specified temperature',
  flux: 'Specified heat flux',
  insulated: 'Insulated / adiabatic',
  symmetry: 'Thermal symmetry',
  convection: 'Convection',
};

export function defaultBoundary(type: BoundaryCondition['type'], face: FaceId): BoundaryCondition {
  const low = face === 'left' || face === 'bottom' || face === 'back';
  switch (type) {
    case 'temperature':
      return { type, T: low ? 180 : 40 };
    case 'flux':
      return { type, q: 1000, direction: low ? 'into' : 'out' };
    case 'insulated':
      return { type: 'insulated' };
    case 'symmetry':
      return { type: 'symmetry' };
    case 'convection':
      return { type, h: low ? 40 : 25, Tinf: low ? 90 : 20 };
  }
}

export function toProblem(state: AppState): Problem {
  const radial = state.coordinate !== 'cartesian';
  const solid = radial && state.geometry === 'solid';
  return {
    coordinate: state.coordinate,
    geometry: radial ? (solid ? 'solid' : 'hollow') : 'plane',
    L: state.L,
    H: state.H,
    W: state.W,
    phiMax: state.phiMax,
    thetaMax: state.thetaMax,
    radialPlane: state.radialPlane,
    polarAmp: state.polarAmp,
    azimuthAmp: state.azimuthAmp,
    r1: solid ? 0 : state.r1,
    r2: radial ? state.r2 : state.L,
    k: state.k,
    eGen: state.generation ? state.eGen : 0,
    left: solid ? { type: 'symmetry' } : state.left,
    right: state.right,
    bottom: state.bottom,
    top: state.top,
    back: state.back,
    front: state.front,
  };
}

export function assumptionsOf(state: AppState): Assumptions {
  return {
    coordinate: state.coordinate,
    dimension: state.dimension,
    steady: state.steady,
    constantK: state.constantK,
    generation: state.generation,
    directions: state.directions,
  };
}
