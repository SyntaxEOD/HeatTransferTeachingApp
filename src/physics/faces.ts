import { formatPlain } from './format';
import type {
  AppState,
  BoundaryCondition,
  CoordinateSystem,
  Dimension,
  FaceId,
  RadialPlane,
} from '../types';

export interface FaceSymbols {
  T: string;
  q: string;
  h: string;
  Tinf: string;
}

export interface FaceQuery {
  geometry?: 'plane' | 'hollow' | 'solid';
  radialPlane?: RadialPlane;
  phiMax?: number;
  thetaMax?: number;
}

const LOW_FACES: ReadonlySet<FaceId> = new Set(['left', 'bottom', 'back']);
const FULL_TURN = Math.PI * 2 - 1e-9;
const FULL_SPHERE = Math.PI - 1e-9;

/** Low-coordinate faces: heat entering the material points along +axis. */
export function isLowFace(face: FaceId): boolean {
  return LOW_FACES.has(face);
}

export function faceAxis(face: FaceId): 'x' | 'y' | 'z' {
  if (face === 'left' || face === 'right') return 'x';
  if (face === 'bottom' || face === 'top') return 'y';
  return 'z';
}

function sectorOpen(phiMax: number | undefined): boolean {
  return (phiMax ?? Math.PI * 2) < FULL_TURN;
}

function polarCap(thetaMax: number | undefined): boolean {
  return (thetaMax ?? Math.PI) < FULL_SPHERE;
}

/**
 * Surfaces that carry a boundary condition.
 * A 1-D radial body keeps the inner and outer surfaces.
 * A finite cylinder adds the two ends. A sector adds the two meridional faces.
 * A hemisphere or cone adds the polar face. A full sphere keeps only the radial surfaces,
 * because the poles are not faces and φ is periodic.
 */
export function facesFor(
  coordinate: CoordinateSystem,
  dimension: Dimension,
  query: FaceQuery = {},
): FaceId[] {
  if (coordinate === 'cartesian') {
    if (dimension === '1D') return ['left', 'right'];
    if (dimension === '2D') return ['left', 'right', 'bottom', 'top'];
    return ['left', 'right', 'bottom', 'top', 'back', 'front'];
  }
  if (dimension === '1D') return ['left', 'right'];
  if (coordinate === 'cylindrical') {
    const plane = query.radialPlane ?? 'rz';
    if (dimension === '2D' && plane === 'rphi') {
      return sectorOpen(query.phiMax) ? ['left', 'right', 'back', 'front'] : ['left', 'right'];
    }
    const faces: FaceId[] = ['left', 'right', 'bottom', 'top'];
    if (dimension === '3D' && sectorOpen(query.phiMax)) faces.push('back', 'front');
    return faces;
  }
  const faces: FaceId[] = ['left', 'right'];
  if (polarCap(query.thetaMax)) faces.push('top');
  if (dimension === '3D' && sectorOpen(query.phiMax)) faces.push('back', 'front');
  return faces;
}

export function boundaryOf(
  state: Pick<AppState, FaceId>,
  face: FaceId,
): BoundaryCondition {
  return state[face];
}

export function faceTitle(face: FaceId, coordinate: CoordinateSystem = 'cartesian', _dimension: Dimension = '1D', query: FaceQuery = {}): string {
  if (coordinate === 'cartesian') {
    switch (face) {
      case 'left':
        return 'Left face';
      case 'right':
        return 'Right face';
      case 'bottom':
        return 'Bottom face';
      case 'top':
        return 'Top face';
      case 'back':
        return 'Back face';
      case 'front':
        return 'Front face';
    }
  }
  if (face === 'left') return query.geometry === 'solid' ? 'Center' : 'Inner surface';
  if (face === 'right') return 'Outer surface';
  if (coordinate === 'cylindrical' && (query.radialPlane ?? 'rz') === 'rz') {
    if (face === 'bottom') return 'End at z = 0';
    if (face === 'top') return 'End at z = H';
  }
  if (face === 'back') return 'Face at φ = 0';
  if (face === 'front') return 'Face at φ = Φ';
  if (face === 'top') return coordinate === 'spherical' ? 'Face at θ = Θ' : 'End at z = H';
  if (face === 'bottom') return 'End at z = 0';
  return face;
}

export function faceStation(
  face: FaceId,
  coordinate: CoordinateSystem = 'cartesian',
  query: FaceQuery = {},
): string {
  if (coordinate === 'cartesian') {
    switch (face) {
      case 'left':
        return 'x = 0';
      case 'right':
        return 'x = L';
      case 'bottom':
        return 'y = 0';
      case 'top':
        return 'y = H';
      case 'back':
        return 'z = 0';
      case 'front':
        return 'z = W';
    }
  }
  if (face === 'left') return query.geometry === 'solid' ? 'r = 0' : 'r = r₁';
  if (face === 'right') return query.geometry === 'solid' ? 'r = r₀' : 'r = r₂';
  if (coordinate === 'cylindrical' && (query.radialPlane ?? 'rz') === 'rz' && (face === 'bottom' || face === 'top')) {
    return face === 'bottom' ? 'z = 0' : 'z = H';
  }
  if (face === 'back') return 'φ = 0';
  if (face === 'front') return 'φ = Φ';
  if (face === 'top' && coordinate === 'spherical') return 'θ = Θ';
  if (face === 'bottom') return 'z = 0';
  if (face === 'top') return 'z = H';
  return face;
}

export function faceSymbols(face: FaceId): FaceSymbols {
  switch (face) {
    case 'left':
      return { T: 'T_1', q: '\\dot{q}_{0}', h: 'h_1', Tinf: 'T_{\\infty 1}' };
    case 'right':
      return { T: 'T_2', q: '\\dot{q}_{L}', h: 'h_2', Tinf: 'T_{\\infty 2}' };
    case 'bottom':
      return { T: 'T_3', q: '\\dot{q}_{y,0}', h: 'h_3', Tinf: 'T_{\\infty 3}' };
    case 'top':
      return { T: 'T_4', q: '\\dot{q}_{H}', h: 'h_4', Tinf: 'T_{\\infty 4}' };
    case 'back':
      return { T: 'T_5', q: '\\dot{q}_{z,0}', h: 'h_5', Tinf: 'T_{\\infty 5}' };
    case 'front':
      return { T: 'T_6', q: '\\dot{q}_{W}', h: 'h_6', Tinf: 'T_{\\infty 6}' };
  }
}

const T_PLAIN: Record<FaceId, string> = {
  left: 'T₁',
  right: 'T₂',
  bottom: 'T₃',
  top: 'T₄',
  back: 'T₅',
  front: 'T₆',
};

export function faceSummary(bc: BoundaryCondition, face: FaceId): { title: string; lines: string[] } {
  const axis = faceAxis(face);
  switch (bc.type) {
    case 'temperature':
      return { title: `${T_PLAIN[face]} fixed`, lines: [`${formatPlain(bc.T, 1)} °C`] };
    case 'flux':
      return {
        title: bc.direction === 'into' ? 'Flux in' : 'Flux out',
        lines: [`${formatPlain(bc.q, 0)} W/m²`],
      };
    case 'insulated':
      return { title: 'Adiabatic', lines: ['q̇ = 0'] };
    case 'symmetry':
      return { title: 'Symmetry', lines: [`∂T/∂${axis} = 0`] };
    case 'convection':
      return {
        title: 'Convection',
        lines: [`h = ${formatPlain(bc.h, 0)}`, `T∞ = ${formatPlain(bc.Tinf, 1)} °C`],
      };
  }
}
