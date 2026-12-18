import type { Problem } from '../types';
import { solveCylRPhi, type SolutionRPhi } from './cylrphi';
import { solveCylRZ, type SolutionRZ } from './cylrz';
import { sectorField3 } from './cylsector';
import {
  bcOf,
  closedFace,
  emptySolution,
  fullTurn,
  validateRadialMulti,
  type RadialSolution,
} from './radialCommon';
import type { FaceId } from '../types';

/**
 * Steady cylinder T(r, φ, z).
 * When the meridional faces are absent or closed, the field does not depend on φ
 * and the axisymmetric Bessel solution T(r, z) is the 3-D solution.
 * When the ends are closed, the field does not depend on z and T(r, φ) is used.
 * A sector with a specified temperature or insulation on each meridional face
 * uses Bessel functions of order ν, where ν is set by the sector angle.
 */

const EIGEN =
  'Bessel functions of order ν, with ν set by the sector angle, together with the matching sines or cosines in φ. The order equals the angular wave number because separating φ leaves Bessel’s equation of that order.';

const MERIDIONAL_REFUSAL =
  'A uniform flux or convection condition on a meridional face does not separate. The angular eigenfunctions satisfy a specified temperature or a zero normal derivative, and a uniform flux or convection condition is neither of those. No temperature field is returned.';

export interface FieldCyl3 {
  T: (r: number, phi: number, z: number) => number;
}

export interface SolutionCyl3 extends RadialSolution {
  layout: 'rphiz';
  field: FieldCyl3 | null;
}

function faces(problem: Problem): FaceId[] {
  const list: FaceId[] = ['left', 'right', 'bottom', 'top'];
  if (!fullTurn(problem)) list.push('back', 'front');
  return list;
}

function meridionalSeparates(problem: Problem): boolean {
  return [bcOf(problem, 'back'), bcOf(problem, 'front')].every(
    (bc) => bc.type === 'temperature' || bc.type === 'insulated' || bc.type === 'symmetry',
  );
}

export function solveCyl3(problem: Problem, nTerms = 36, referenceC2 = 0): SolutionCyl3 {
  const blank = emptySolution('rphiz', nTerms, EIGEN);
  const invalid = validateRadialMulti(problem, faces(problem));
  if (invalid) return { status: 'invalid', message: invalid, ...blank, layout: 'rphiz', field: null };

  const endsClosed = closedFace(bcOf(problem, 'bottom')) && closedFace(bcOf(problem, 'top'));
  const phiClosed =
    fullTurn(problem) || (closedFace(bcOf(problem, 'back')) && closedFace(bcOf(problem, 'front')));

  if (endsClosed) {
    const section: SolutionRPhi = solveCylRPhi(problem, nTerms, referenceC2);
    return {
      ...section,
      layout: 'rphiz',
      field: section.field ? { T: (r, phi) => section.field!.T(r, phi) } : null,
      eigenfunctions: section.field && !phiClosed ? EIGEN : section.eigenfunctions,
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

  if (!meridionalSeparates(problem)) {
    return {
      status: 'invalid',
      message: MERIDIONAL_REFUSAL,
      ...blank,
      layout: 'rphiz',
      field: null,
    };
  }

  if (problem.eGen !== 0 && [bcOf(problem, 'back'), bcOf(problem, 'front')].some((bc) => bc.type === 'temperature')) {
    return {
      status: 'invalid',
      message:
        'Uniform generation is removed by T_p(r) = −(ė_gen/(4k)) r². That shift turns a specified temperature on a meridional face into a temperature that depends on r, so the sector series does not separate. No temperature field is returned.',
      ...blank,
      layout: 'rphiz',
      field: null,
    };
  }

  const built = sectorField3(problem, nTerms);
  if (!built) {
    return {
      status: 'invalid',
      message: MERIDIONAL_REFUSAL,
      ...blank,
      layout: 'rphiz',
      field: null,
    };
  }

  return {
    status: 'unique',
    message:
      'The finite sector keeps T(r, φ, z). The meridional faces set the angular order ν. Each angular mode is a Bessel series of that order in r and z. Boundedness at r = 0 selects J_ν and I_ν on a solid sector.',
    ...blank,
    layout: 'rphiz',
    field: built,
    particularTex: null,
    notes: [
      'The center condition is boundedness at r = 0. The angle φ is undefined on the axis, and the bounded radial factors stay finite there.',
    ],
    eigenfunctions: EIGEN,
  };
}
