import type { Problem } from '../types';
import { field, solve } from './solve';
import { solve2D } from './sov2d';
import {
  bcOf,
  closedFace,
  emptySolution,
  fullTurn,
  phiSpan,
  radii,
  validateRadialMulti,
  type RadialSolution,
} from './radialCommon';
import type { FaceId } from '../types';

/**
 * Steady cylinder cross-section T(r, φ).
 *
 * With ξ = ln r, Laplace's equation becomes ∂²T/∂ξ² + ∂²T/∂φ² = 0
 * on a hollow sector. The eigenfunctions in φ are sines and cosines,
 * and the radial factors are powers of r, because the separated radial
 * equation is equidimensional. Bessel functions are not required here:
 * they appear when the axial direction is separated instead.
 *
 * A full ring with surface conditions that do not depend on φ reduces to T(r).
 */

const EIGEN =
  'Angular eigenfunctions cos(νφ) and sin(νφ), with radial factors r^ν and r^(−ν). Those powers solve the equidimensional radial equation. On a hollow sector the same problem is Laplace’s equation in ln r and φ.';

export interface FieldRPhi {
  T: (r: number, phi: number) => number;
}

export interface SolutionRPhi extends RadialSolution {
  layout: 'rphi';
  field: FieldRPhi | null;
}

function faces(problem: Problem): FaceId[] {
  return fullTurn(problem) ? ['left', 'right'] : ['left', 'right', 'back', 'front'];
}

function lift1D(problem: Problem, referenceC2: number): FieldRPhi | null {
  const solved = solve(problem);
  if (solved.C1 === null || (solved.C2 === null && solved.status !== 'nonunique')) return null;
  const shape = field(problem, solved.C1, solved.C2 ?? referenceC2);
  return { T: (r) => shape.T(r) };
}

function mappedProblem(problem: Problem): Problem {
  const { r1, r2 } = radii(problem);
  return {
    ...problem,
    coordinate: 'cartesian',
    geometry: 'plane',
    L: Math.log(r2 / r1),
    H: phiSpan(problem),
    left: problem.left,
    right: problem.right,
    bottom: bcOf(problem, 'back'),
    top: bcOf(problem, 'front'),
    eGen: 0,
  };
}

function supportedMap(problem: Problem): boolean {
  if (problem.eGen !== 0) return false;
  const radialOk = (face: 'left' | 'right') => {
    const bc = bcOf(problem, face);
    return bc.type === 'temperature' || bc.type === 'insulated' || bc.type === 'symmetry';
  };
  const angularOk = (face: 'back' | 'front') => {
    const bc = bcOf(problem, face);
    return bc.type === 'temperature' || bc.type === 'insulated' || bc.type === 'symmetry';
  };
  return radialOk('left') && radialOk('right') && angularOk('back') && angularOk('front');
}

export function solveCylRPhi(problem: Problem, nTerms = 40, referenceC2 = 0): SolutionRPhi {
  const solid = problem.geometry === 'solid';
  const invalid = validateRadialMulti(problem, faces(problem));
  const blank = emptySolution('rphi', nTerms, EIGEN);
  if (invalid) return { status: 'invalid', message: invalid, ...blank, layout: 'rphi', field: null };

  if (fullTurn(problem) || (closedFace(bcOf(problem, 'back')) && closedFace(bcOf(problem, 'front')))) {
    const lifted = lift1D(problem, referenceC2);
    const solved = solve(problem);
    return {
      status: solved.status,
      message: `${solved.message} The surface conditions do not depend on φ, so T(r, φ) reduces to the 1-D radial solution.`,
      ...blank,
      layout: 'rphi',
      field: lifted,
    };
  }

  if (solid) {
    return {
      status: 'invalid',
      message:
        'A solid sector has no elementary closed form that stays finite at r = 0 when a face at constant φ carries a temperature, a flux, or convection. The angle φ is undefined at the center. Çengel’s closed-form cylinder is the radial problem, and this lab does not return a temperature field for that solid sector.',
      ...blank,
      layout: 'rphi',
      field: null,
    };
  }

  if (!supportedMap(problem)) {
    return {
      status: 'invalid',
      message:
        'On a hollow r–φ sector this lab solves specified temperature, insulation, and symmetry on every face by writing Laplace’s equation in ln r and φ. A specified flux or convection on a face at constant φ becomes a condition that varies with radius after that change of coordinate, and Çengel does not give a closed form for that case. No temperature field is returned.',
      ...blank,
      layout: 'rphi',
      field: null,
    };
  }

  const mapped = solve2D(mappedProblem(problem), nTerms, referenceC2);
  const { r1 } = radii(problem);
  return {
    status: mapped.status,
    message:
      mapped.status === 'unique'
        ? 'The hollow sector is solved as Laplace’s equation in ξ = ln r and φ. The angular functions are the Fourier family in φ, and the radial factors are powers of r.'
        : mapped.message,
    ...blank,
    layout: 'rphi',
    field: mapped.field
      ? { T: (r, phi) => mapped.field!.T(Math.log(Math.max(r, r1) / r1), phi) }
      : null,
    balance: mapped.balance
      ? {
          tex: mapped.balance.tex,
          residual: mapped.balance.residual,
          readout: mapped.balance.readout,
          note: 'The mapped rectangle in ln r and φ uses the same edge balance as the Cartesian plate. A residual near zero means that mapped balance closes.',
        }
      : null,
    notes: mapped.cornerNotes,
    allFlux: mapped.allFlux,
  };
}
