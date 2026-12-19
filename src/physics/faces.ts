import { formatPlain } from './format';
import type {
  AppState,
  BoundaryCondition,
  CoordinateSystem,
  Dimension,
  FaceId,
} from '../types';

export interface FaceSymbols {
  T: string;
  q: string;
  h: string;
  Tinf: string;
}

const LOW_FACES: ReadonlySet<FaceId> = new Set(['left', 'bottom', 'back']);

/** Low-coordinate faces: heat entering the material points along +axis. */
export function isLowFace(face: FaceId): boolean {
  return LOW_FACES.has(face);
}

export function faceAxis(face: FaceId): 'x' | 'y' | 'z' {
  if (face === 'left' || face === 'right') return 'x';
  if (face === 'bottom' || face === 'top') return 'y';
  return 'z';
}

export function facesFor(coordinate: CoordinateSystem, dimension: Dimension): FaceId[] {
  if (coordinate !== 'cartesian') return ['left', 'right'];
  if (dimension === '1D') return ['left', 'right'];
  if (dimension === '2D') return ['left', 'right', 'bottom', 'top'];
  return ['left', 'right', 'bottom', 'top', 'back', 'front'];
}

export function boundaryOf(
  state: Pick<AppState, FaceId>,
  face: FaceId,
): BoundaryCondition {
  return state[face];
}

export function faceTitle(face: FaceId): string {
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

export function faceStation(face: FaceId): string {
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
