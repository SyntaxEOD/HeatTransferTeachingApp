import type { Problem } from '../types';
import { solveCylRPhi, type SolutionRPhi } from './cylrphi';
import { solveCylRZ, type SolutionRZ } from './cylrz';
import {
  bcOf,
  closedFace,
  emptySolution,
  fullTurn,
  type RadialSolution,
} from './radialCommon';

/**
 * Steady cylinder T(r, φ, z).
 * When the meridional faces are absent or closed, the field does not depend on φ
 * and the axisymmetric Bessel solution T(r, z) is the 3-D solution.
 * When the ends are closed, the field does not depend on z and T(r, φ) is used.
 */

const EIGEN =
  'Bessel functions of integer order J_n and Y_n, or I_n and K_n, together with cos(nφ) and sin(nφ). The order equals the angular wave number because separating φ leaves Bessel’s equation of that order.';

export interface FieldCyl3 {
  T: (r: number, phi: number, z: number) => number;
}

export interface SolutionCyl3 extends RadialSolution {
  layout: 'rphiz';
  field: FieldCyl3 | null;
}

export function solveCyl3(problem: Problem, nTerms = 36, referenceC2 = 0): SolutionCyl3 {
  const blank = emptySolution('rphiz', nTerms, EIGEN);
  const endsClosed = closedFace(bcOf(problem, 'bottom')) && closedFace(bcOf(problem, 'top'));
  const phiClosed =
    fullTurn(problem) || (closedFace(bcOf(problem, 'back')) && closedFace(bcOf(problem, 'front')));

  if (endsClosed) {
    const section: SolutionRPhi = solveCylRPhi(problem, nTerms, referenceC2);
    return {
      ...section,
      layout: 'rphiz',
      field: section.field ? { T: (r, phi) => section.field!.T(r, phi) } : null,
      eigenfunctions: section.eigenfunctions,
      message: `${section.message} Both ends are closed, so T does not depend on z.`,
    };
  }

  if (phiClosed) {
    const axial: SolutionRZ = solveCylRZ({ ...problem, radialPlane: 'rz' }, nTerms, referenceC2);
    return {
      ...axial,
      layout: 'rphiz',
      field: axial.field ? { T: (r, _phi, z) => axial.field!.T(r, z) } : null,
      eigenfunctions: EIGEN,
      message: `${axial.message} The cylinder is a full turn, or the meridional faces are closed, so T does not depend on φ. The radial factors are Bessel functions of order zero.`,
    };
  }

  return {
    status: 'invalid',
    message:
      'A finite cylindrical sector with a nonuniform face at constant φ needs Bessel functions of order nπ/Φ in both the radial and the axial separation. That double series is not a closed form given by Çengel, so no temperature field is returned.',
    ...blank,
    layout: 'rphiz',
    field: null,
  };
}
