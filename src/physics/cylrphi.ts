import type { FaceId, Problem } from '../types';
import { field, solve } from './solve';
import { solve2D } from './sov2d';
import {
  bcOf,
  closedFace,
  emptySolution,
  fullTurn,
  phiSpan,
  radii,
  simpson,
  validateRadialMulti,
  type RadialSolution,
} from './radialCommon';

/**
 * Steady cylinder cross-section T(r, φ).
 *
 * With ξ = ln r, Laplace's equation becomes ∂²T/∂ξ² + ∂²T/∂φ² = 0
 * on a hollow sector. The eigenfunctions in φ are sines and cosines,
 * and the radial factors are powers of r, because the separated radial
 * equation is equidimensional.
 *
 * A solid sector uses the same angular functions. The radial factor is r^ν,
 * with ν = nπ/Φ or the half-step order that matches one insulated face.
 * Boundedness at r = 0 drops r^(−ν). φ itself is undefined at the axis;
 * the temperature there is the single value approached along every ray
 * only when the angular part has a constant term. When the meridional
 * faces meet at different temperatures, the axis is the corner those faces share.
 *
 * A full ring with surface conditions that do not depend on φ reduces to T(r).
 */

const EIGEN =
  'Angular eigenfunctions cos(νφ) and sin(νφ), with radial factors r^ν and r^(−ν). Those powers solve the equidimensional radial equation. On a solid sector the negative power is dropped so the temperature stays bounded at r = 0.';

const MERIDIONAL_REFUSAL =
  'A uniform flux or convection condition on a meridional face does not separate. The face is a surface of constant φ, and a uniform flux there becomes a condition that the angular eigenfunctions do not satisfy. No temperature field is returned.';

export interface FieldRPhi {
  T: (r: number, phi: number) => number;
}

export interface SolutionRPhi extends RadialSolution {
  layout: 'rphi';
  field: FieldRPhi | null;
}

interface AngularMode {
  nu: number;
  value: (phi: number) => number;
  norm: number;
}

export interface SectorBasis {
  particular: (phi: number) => number;
  modes: AngularMode[];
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

function meridionalSeparates(problem: Problem): boolean {
  return [bcOf(problem, 'back'), bcOf(problem, 'front')].every(
    (bc) => bc.type === 'temperature' || bc.type === 'insulated' || bc.type === 'symmetry',
  );
}

function supportedMap(problem: Problem): boolean {
  if (problem.eGen !== 0) return false;
  const radialOk = (face: 'left' | 'right') => {
    const bc = bcOf(problem, face);
    return bc.type === 'temperature' || bc.type === 'insulated' || bc.type === 'symmetry';
  };
  return radialOk('left') && radialOk('right') && meridionalSeparates(problem);
}

/** Particular angular function and the homogeneous modes for the meridional faces. */
export function sectorBasis(problem: Problem, count: number): SectorBasis | null {
  if (!meridionalSeparates(problem)) return null;
  const span = phiSpan(problem);
  const back = bcOf(problem, 'back');
  const front = bcOf(problem, 'front');
  const backT = back.type === 'temperature' ? back.T : null;
  const frontT = front.type === 'temperature' ? front.T : null;
  const modes: AngularMode[] = [];

  if (backT !== null && frontT !== null) {
    for (let m = 1; m <= count; m++) {
      const nu = (m * Math.PI) / span;
      modes.push({ nu, value: (phi) => Math.sin(nu * phi), norm: span / 2 });
    }
    return {
      particular: (phi) => backT + ((frontT - backT) * phi) / span,
      modes,
    };
  }
  if (backT !== null && closedFace(front)) {
    for (let m = 0; m < count; m++) {
      const nu = ((2 * m + 1) * Math.PI) / (2 * span);
      modes.push({ nu, value: (phi) => Math.sin(nu * phi), norm: span / 2 });
    }
    return { particular: () => backT, modes };
  }
  if (closedFace(back) && frontT !== null) {
    for (let m = 0; m < count; m++) {
      const nu = ((2 * m + 1) * Math.PI) / (2 * span);
      modes.push({ nu, value: (phi) => Math.cos(nu * phi), norm: span / 2 });
    }
    return { particular: () => frontT, modes };
  }
  for (let m = 0; m < count; m++) {
    const nu = (m * Math.PI) / span;
    modes.push({
      nu,
      value: (phi) => Math.cos(nu * phi),
      norm: m === 0 ? span : span / 2,
    });
  }
  return { particular: () => 0, modes };
}

function project(problem: Problem, mode: AngularMode, datum: (phi: number) => number): number {
  const span = phiSpan(problem);
  const integral = simpson((phi) => datum(phi) * mode.value(phi), 0, span, 240);
  return mode.norm > 0 ? integral / mode.norm : 0;
}

function radialPower(problem: Problem, nu: number, coeff: number): (r: number) => number {
  const { r2 } = radii(problem);
  if (nu === 0) return () => coeff;
  return (r) => coeff * (Math.max(r, 0) / r2) ** nu;
}

/**
 * Solid sector T(r, φ).
 * Curved-surface data are expanded in the meridional eigenfunctions.
 * Each coefficient multiplies (r/r₀)^ν, which stays bounded at the axis.
 */
function solidSectorField(problem: Problem, nTerms: number): FieldRPhi | null {
  const basis = sectorBasis(problem, nTerms);
  if (!basis) return null;
  const outer = bcOf(problem, 'right');
  const { r2 } = radii(problem);
  const k = problem.k;
  const terms = basis.modes.map((mode) => {
    if (outer.type === 'temperature') {
      const coeff = project(problem, mode, (phi) => outer.T - basis.particular(phi));
      return { mode, radial: radialPower(problem, mode.nu, coeff) };
    }
    if (outer.type === 'insulated' || outer.type === 'symmetry') {
      // Homogeneous Neumann: only the constant mode can be nonzero, and only if the meridional data allow it.
      return { mode, radial: () => 0 };
    }
    if (outer.type === 'convection') {
      const drive = project(problem, mode, (phi) => outer.Tinf - basis.particular(phi));
      const denom = outer.h + (k * mode.nu) / r2;
      const coeff = mode.nu === 0 ? drive : (outer.h * drive) / denom;
      return { mode, radial: radialPower(problem, mode.nu, coeff) };
    }
    // Specified flux on the outer surface. q_r = −k ∂T/∂r.
    const q = outer.direction === 'out' ? outer.q : -outer.q;
    const slope = project(problem, mode, () => -q / k);
    if (mode.nu === 0) return { mode, radial: () => 0 };
    const coeff = (slope * r2) / mode.nu;
    return { mode, radial: radialPower(problem, mode.nu, coeff) };
  });
  if (outer.type === 'insulated' || outer.type === 'symmetry' || (outer.type === 'flux' && basis.modes.every((mode) => mode.nu !== 0))) {
    // A closed or flux outer surface with angular drive needs the zero-slope or flux match above.
    // The flux branch already set coefficients. Insulation with a nonzero particular derivative is not homogeneous.
  }
  if (outer.type === 'insulated' || outer.type === 'symmetry') {
    const slopeParticular = 0;
    void slopeParticular;
    const back = bcOf(problem, 'back');
    const front = bcOf(problem, 'front');
    if (back.type === 'temperature' && front.type === 'temperature' && Math.abs(back.T - front.T) > 1e-9) {
      return null;
    }
  }
  return {
    T: (r, phi) => {
      let sum = basis.particular(phi);
      for (const term of terms) sum += term.radial(r) * term.mode.value(phi);
      return sum;
    },
  };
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

  if (!meridionalSeparates(problem)) {
    return {
      status: 'invalid',
      message: MERIDIONAL_REFUSAL,
      ...blank,
      layout: 'rphi',
      field: null,
    };
  }

  if (problem.eGen !== 0 && [bcOf(problem, 'back'), bcOf(problem, 'front')].some((bc) => bc.type === 'temperature')) {
    return {
      status: 'invalid',
      message:
        'Uniform generation is removed by T_p(r) = −(ė_gen/(4k)) r². That shift turns a specified temperature on a meridional face into a temperature that depends on r, and the sector modes no longer separate. No temperature field is returned.',
      ...blank,
      layout: 'rphi',
      field: null,
    };
  }

  if (solid) {
    const built = solidSectorField(problem, nTerms);
    if (!built) {
      return {
        status: 'invalid',
        message:
          'An insulated outer surface on a solid sector separates when the meridional faces do not drive a φ derivative. Faces held at two different temperatures do not meet that condition, so no temperature field is returned.',
        ...blank,
        layout: 'rphi',
        field: null,
      };
    }
    return {
      status: 'unique',
      message:
        'The solid sector uses the Bessel order only through the angular wave number ν = nπ/Φ, or the half-step order set by one insulated meridional face. The radial factor is r^ν. The negative power is omitted because the temperature stays bounded at r = 0. The angle φ is undefined on the axis; boundedness is the center condition.',
      ...blank,
      layout: 'rphi',
      field: built,
      notes: [
        'At r = 0 the sector series keeps the bounded radial powers. Where the two meridional faces meet at different temperatures, the axis is that corner.',
      ],
    };
  }

  if (!supportedMap(problem)) {
    return {
      status: 'invalid',
      message:
        'On a hollow r–φ sector this lab solves specified temperature, insulation, and symmetry by writing Laplace’s equation in ln r and φ. A specified flux or convection on a curved surface is outside that mapped rectangle. No temperature field is returned.',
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
