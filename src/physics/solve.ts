import type { BoundaryCondition, FaceId, Problem } from '../types';

/**
 * 1-D steady constant-k solution of
 *   d²T/dx² + ė_gen / k = 0
 *   T(x) = −(ė_gen / (2k)) x² + C₁ x + C₂
 *
 * Sign convention (Çengel):
 *   q̇_x = −k dT/dx is the heat-flux component in the +x direction.
 *   Left face, into the wall  → q̇_x(0) = +q̇₀
 *   Left face, out of the wall → q̇_x(0) = −q̇₀
 *   Right face, out of the wall → q̇_x(L) = +q̇_L
 *   Right face, into the wall → q̇_x(L) = −q̇_L
 *   Convection, left:  q̇_x(0) = h₁ (T_∞1 − T(0))
 *   Convection, right: q̇_x(L) = h₂ (T(L) − T_∞2)
 */

export type SolveStatus = 'unique' | 'nonunique' | 'nosolution' | 'invalid';

export interface Solution {
  status: SolveStatus;
  C1: number | null;
  C2: number | null;
  message: string;
}

interface Row {
  a: number;
  b: number;
  c: number;
}

export function isNeumann(bc: BoundaryCondition): boolean {
  return bc.type === 'flux' || bc.type === 'insulated' || bc.type === 'symmetry';
}

/** +x component of heat flux when the BC prescribes it directly. */
export function specifiedQx(face: FaceId, bc: BoundaryCondition): number | null {
  if (bc.type === 'insulated' || bc.type === 'symmetry') return 0;
  if (bc.type === 'flux') {
    const low = face === 'left' || face === 'bottom' || face === 'back';
    if (low) return bc.direction === 'into' ? bc.q : -bc.q;
    return bc.direction === 'into' ? -bc.q : bc.q;
  }
  return null;
}

function neumannSlope(face: FaceId, bc: BoundaryCondition, k: number): number {
  const qx = specifiedQx(face, bc);
  if (qx === null) throw new Error('Not a Neumann condition');
  return -qx / k;
}

function leftRow(bc: BoundaryCondition, k: number): Row {
  switch (bc.type) {
    case 'temperature':
      return { a: 0, b: 1, c: bc.T };
    case 'insulated':
    case 'symmetry':
    case 'flux':
      return { a: 1, b: 0, c: neumannSlope('left', bc, k) };
    case 'convection':
      // −k C₁ = h (T∞ − C₂)  →  −k C₁ + h C₂ = h T∞
      return { a: -k, b: bc.h, c: bc.h * bc.Tinf };
  }
}

function rightRow(bc: BoundaryCondition, problem: Problem): Row {
  const { k, L, eGen: e } = problem;
  switch (bc.type) {
    case 'temperature':
      // −(e/(2k)) L² + C₁ L + C₂ = T₂
      return { a: L, b: 1, c: bc.T + (e / (2 * k)) * L * L };
    case 'insulated':
    case 'symmetry':
    case 'flux': {
      // T'(L) = −(e/k) L + C₁ = g  →  C₁ = g + (e/k) L
      const g = neumannSlope('right', bc, k);
      return { a: 1, b: 0, c: g + (e / k) * L };
    }
    case 'convection': {
      // (k + h L) C₁ + h C₂ = e L + h e L² / (2k) + h T∞
      const h = bc.h;
      return {
        a: k + h * L,
        b: h,
        c: e * L + (h * e * L * L) / (2 * k) + h * bc.Tinf,
      };
    }
  }
}

function normalize(row: Row): Row {
  const scale = Math.max(Math.abs(row.a), Math.abs(row.b)) || 1;
  return { a: row.a / scale, b: row.b / scale, c: row.c / scale };
}

function solveRows(
  raw1: Row,
  raw2: Row,
): { status: 'unique'; C1: number; C2: number } | { status: 'nonunique'; C1: number | null; C2: number | null } | { status: 'nosolution' } {
  const r1 = normalize(raw1);
  const r2 = normalize(raw2);
  const det = r1.a * r2.b - r2.a * r1.b;
  if (Math.abs(det) > 1e-8) {
    return {
      status: 'unique',
      C1: (r1.c * r2.b - r1.b * r2.c) / det,
      C2: (r1.a * r2.c - r2.a * r1.c) / det,
    };
  }

  const norm = (row: Row) => Math.hypot(row.a, row.b);
  if (norm(r1) < 1e-10 && norm(r2) < 1e-10) {
    if (Math.abs(r1.c) < 1e-8 && Math.abs(r2.c) < 1e-8) {
      return { status: 'nonunique', C1: null, C2: null };
    }
    return { status: 'nosolution' };
  }

  const primary = norm(r1) >= norm(r2) ? r1 : r2;
  const other = primary === r1 ? r2 : r1;
  const lambda =
    Math.abs(primary.a) >= Math.abs(primary.b)
      ? other.a / primary.a
      : other.b / primary.b;
  const tol = 1e-7;
  const inconsistent =
    Math.abs(other.a - lambda * primary.a) > tol ||
    Math.abs(other.b - lambda * primary.b) > tol ||
    Math.abs(other.c - lambda * primary.c) > tol;
  if (inconsistent) return { status: 'nosolution' };

  if (Math.abs(primary.b) <= 1e-8 && Math.abs(primary.a) > 1e-8) {
    return { status: 'nonunique', C1: primary.c / primary.a, C2: null };
  }
  if (Math.abs(primary.a) <= 1e-8 && Math.abs(primary.b) > 1e-8) {
    return { status: 'nonunique', C1: null, C2: primary.c / primary.b };
  }
  return { status: 'nonunique', C1: null, C2: null };
}

function validate(problem: Problem): string | null {
  if (!(problem.L > 0) || !Number.isFinite(problem.L)) return 'Thickness L has to be a positive length.';
  if (!(problem.k > 0) || !Number.isFinite(problem.k)) return 'Conductivity k has to be positive.';
  if (!Number.isFinite(problem.eGen)) return 'Volumetric generation has to be a finite number.';
  for (const bc of [problem.left, problem.right]) {
    if (bc.type === 'convection' && !(bc.h > 0)) {
      return 'A convection coefficient h has to be positive. h = 0 is insulation, not convection.';
    }
    if (bc.type === 'flux' && (!(bc.q >= 0) || !Number.isFinite(bc.q))) {
      return 'Enter the heat-flux magnitude as a positive number. The into-wall / out-of-wall control sets the sign.';
    }
    if (bc.type === 'temperature' && !Number.isFinite(bc.T)) return 'A specified temperature has to be finite.';
    if (bc.type === 'convection' && !Number.isFinite(bc.Tinf)) return 'A fluid temperature has to be finite.';
  }
  return null;
}

function bothClosed(problem: Problem): boolean {
  const closed = (bc: BoundaryCondition) => bc.type === 'insulated' || bc.type === 'symmetry';
  return closed(problem.left) && closed(problem.right);
}

function describe(problem: Problem, solved: ReturnType<typeof solveRows>): string {
  if (solved.status === 'unique') {
    return 'The two boundary conditions fix C₁ and C₂. The temperature field is unique.';
  }
  const qx0 = specifiedQx('left', problem.left);
  const qxL = specifiedQx('right', problem.right);
  if (qx0 !== null && qxL !== null) {
    const residual = qx0 - qxL + problem.eGen * problem.L;
    if (solved.status === 'nosolution') {
      if (bothClosed(problem) && problem.eGen !== 0) {
        return 'Both faces are closed — insulated or a symmetry plane — while heat is still being generated. Energy has nowhere to leave, so the storage term stays positive and no steady temperature field exists. The wall would keep heating up.';
      }
      return `Steady state needs the global balance q̇_x(0) − q̇_x(L) + ė_gen L = 0. These two flux conditions give ${formatResidual(residual)} W/m², not zero, so they contradict each other. No steady T(x) can satisfy both.`;
    }
    if (bothClosed(problem) && problem.eGen === 0) {
      return 'Both faces are adiabatic and nothing is generated, so every uniform temperature T(x) = C₂ is a steady solution. The wall is isolated; the boundary conditions never say how hot it is.';
    }
    return 'These two Neumann conditions agree with the global balance, so solutions exist, but they fix the slope and not the temperature level. Any constant added to T(x) is still a solution. A specified temperature or a convection fluid temperature is what would anchor it.';
  }
  if (solved.status === 'nosolution') {
    return 'The boundary conditions contradict the steady balance. No temperature field satisfies both faces at once.';
  }
  return 'The boundary conditions do not pin down a unique temperature level.';
}

function formatResidual(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 10000) return value.toExponential(3);
  const digits = abs >= 100 ? 2 : 4;
  return trim(value.toFixed(digits));
}

function trim(value: string): string {
  return value.includes('.') ? value.replace(/\.?0+$/, '') : value;
}

export type ProfileKind = 'plane' | 'cylinder' | 'sphere';

export interface Domain {
  kind: ProfileKind;
  radial: boolean;
  solid: boolean;
  s0: number;
  s1: number;
  symbol: 'x' | 'r';
}

export function profileKind(problem: Problem): ProfileKind {
  const coordinate = problem.coordinate ?? 'cartesian';
  if (coordinate === 'cylindrical') return 'cylinder';
  if (coordinate === 'spherical') return 'sphere';
  return 'plane';
}

export function domainOf(problem: Problem): Domain {
  const kind = profileKind(problem);
  if (kind === 'plane') {
    return { kind, radial: false, solid: false, s0: 0, s1: problem.L, symbol: 'x' };
  }
  const solid = problem.geometry === 'solid';
  const s1 = problem.r2 ?? problem.L;
  const s0 = solid ? 0 : (problem.r1 ?? s1 / 2);
  return { kind, radial: true, solid, s0, s1, symbol: 'r' };
}

function radialCoeff(kind: ProfileKind, eGen: number, k: number): number {
  return kind === 'cylinder' ? -eGen / (4 * k) : -eGen / (6 * k);
}

function radialRow(problem: Problem, face: FaceId, domain: Domain): Row {
  if (domain.solid && face === 'left') return { a: 1, b: 0, c: 0 };
  const bc = face === 'left' ? problem.left : problem.right;
  const s = face === 'left' ? domain.s0 : domain.s1;
  const A = radialCoeff(domain.kind, problem.eGen, problem.k);
  const { k } = problem;
  if (bc.type === 'temperature') {
    return {
      a: domain.kind === 'cylinder' ? Math.log(s) : 1 / s,
      b: 1,
      c: bc.T - A * s * s,
    };
  }
  if (bc.type === 'insulated' || bc.type === 'symmetry' || bc.type === 'flux') {
    const g = neumannSlope(face, bc, k);
    return {
      a: domain.kind === 'cylinder' ? 1 / s : -1 / (s * s),
      b: 0,
      c: g - 2 * A * s,
    };
  }
  const h = bc.h;
  const lnOrInv = domain.kind === 'cylinder' ? Math.log(s) : 1 / s;
  const c1Deriv = domain.kind === 'cylinder' ? 1 / s : -1 / (s * s);
  if (face === 'left') {
    // −k T' + h T = h T∞
    return {
      a: -k * c1Deriv + h * lnOrInv,
      b: h,
      c: h * bc.Tinf + k * 2 * A * s - h * A * s * s,
    };
  }
  // k T' + h T = h T∞
  return {
    a: k * c1Deriv + h * lnOrInv,
    b: h,
    c: h * bc.Tinf - k * 2 * A * s - h * A * s * s,
  };
}

function radialResidual(problem: Problem, domain: Domain): number | null {
  const q0 = specifiedQx('left', problem.left);
  const q1 = specifiedQx('right', problem.right);
  if (q0 === null || q1 === null) return null;
  const { s0, s1, kind } = domain;
  if (kind === 'cylinder') return 2 * s0 * q0 - 2 * s1 * q1 + problem.eGen * (s1 * s1 - s0 * s0);
  return s0 * s0 * q0 - s1 * s1 * q1 + (problem.eGen / 3) * (s1 ** 3 - s0 ** 3);
}

function validateRadial(problem: Problem, domain: Domain): string | null {
  if (!(problem.k > 0) || !Number.isFinite(problem.k)) return 'Conductivity k has to be positive.';
  if (!Number.isFinite(problem.eGen)) return 'Volumetric generation has to be a finite number.';
  if (!(domain.s1 > domain.s0) || !Number.isFinite(domain.s1)) {
    return domain.solid ? 'The outer radius has to be positive.' : 'The outer radius has to be greater than the inner radius.';
  }
  if (!domain.solid && !(domain.s0 > 0)) return 'A hollow body needs an inner radius greater than zero.';
  for (const bc of [problem.left, problem.right]) {
    if (bc.type === 'convection' && !(bc.h > 0)) {
      return 'A convection coefficient h has to be positive. h = 0 is insulation, not convection.';
    }
    if (bc.type === 'flux' && (!(bc.q >= 0) || !Number.isFinite(bc.q))) {
      return 'Enter the heat-flux magnitude as a positive number. The into-wall / out-of-wall control sets the sign.';
    }
    if (bc.type === 'temperature' && !Number.isFinite(bc.T)) return 'A specified temperature has to be finite.';
    if (bc.type === 'convection' && !Number.isFinite(bc.Tinf)) return 'A fluid temperature has to be finite.';
  }
  return null;
}

function describeRadial(problem: Problem, domain: Domain, solved: ReturnType<typeof solveRows>): string {
  const body = domain.kind === 'cylinder' ? 'cylinder' : 'sphere';
  if (solved.status === 'unique') {
    return domain.solid
      ? `Symmetry at r = 0 removes the singular constant, and the outer boundary condition fixes the temperature level. T(r) in this solid ${body} is unique.`
      : `The two boundary conditions fix C₁ and C₂. The temperature field in this hollow ${body} is unique.`;
  }
  const residual = radialResidual(problem, domain);
  if (residual !== null) {
    if (solved.status === 'nosolution') {
      if (domain.solid && (problem.right.type === 'insulated' || problem.right.type === 'symmetry') && problem.eGen !== 0) {
        return 'The centerline is a symmetry plane and the outer surface is closed, while heat is still generated. Energy has nowhere to leave, so no steady temperature field exists.';
      }
      if (!domain.solid && bothClosed(problem) && problem.eGen !== 0) {
        return 'Both surfaces are closed — insulated or a symmetry plane — while heat is still generated. Energy has nowhere to leave, so no steady temperature field exists.';
      }
      const statement =
        domain.kind === 'cylinder'
          ? '2 r₁ q̇_r(r₁) − 2 r₂ q̇_r(r₂) + ė_gen (r₂² − r₁²) = 0'
          : 'r₁² q̇_r(r₁) − r₂² q̇_r(r₂) + (ė_gen/3) (r₂³ − r₁³) = 0';
      return `Steady state needs the global balance ${statement}. These flux conditions leave a residual of ${formatResidual(residual)}, not zero, so they contradict each other.`;
    }
    if (problem.eGen === 0 && (domain.solid || bothClosed(problem))) {
      return 'Nothing is generated and every surface that could carry heat is closed, so every uniform temperature is a steady solution. The boundary conditions never say how hot the body is.';
    }
    return 'These Neumann conditions agree with the global balance, so solutions exist, but they fix the shape of T(r) and not its level. Any constant added to T(r) is still a solution.';
  }
  if (solved.status === 'nosolution') {
    return 'The boundary conditions contradict the steady radial balance. No temperature field satisfies both surfaces at once.';
  }
  return 'The boundary conditions do not pin down a unique temperature level.';
}

function solveRadial(problem: Problem): Solution {
  const domain = domainOf(problem);
  const invalid = validateRadial(problem, domain);
  if (invalid) return { status: 'invalid', C1: null, C2: null, message: invalid };
  const solved = solveRows(radialRow(problem, 'left', domain), radialRow(problem, 'right', domain));
  if (solved.status === 'nosolution') {
    return { status: 'nosolution', C1: null, C2: null, message: describeRadial(problem, domain, solved) };
  }
  return {
    status: solved.status,
    C1: solved.C1,
    C2: solved.status === 'unique' ? solved.C2 : null,
    message: describeRadial(problem, domain, solved),
  };
}

export function solve(problem: Problem): Solution {
  if (profileKind(problem) !== 'plane') return solveRadial(problem);
  const invalid = validate(problem);
  if (invalid) return { status: 'invalid', C1: null, C2: null, message: invalid };
  const solved = solveRows(leftRow(problem.left, problem.k), rightRow(problem.right, problem));
  if (solved.status === 'nosolution') {
    return { status: 'nosolution', C1: null, C2: null, message: describe(problem, solved) };
  }
  return {
    status: solved.status,
    C1: solved.C1,
    C2: solved.status === 'unique' ? solved.C2 : null,
    message: describe(problem, solved),
  };
}

export interface Field {
  a: number;
  T: (x: number) => number;
  dTdx: (x: number) => number;
  d2Tdx2: (x: number) => number;
  q: (x: number) => number;
}

/** Field for a known pair of constants. `a` is the coefficient of x² or r². */
export function field(problem: Problem, C1: number, C2: number): Field {
  const kind = profileKind(problem);
  if (kind === 'plane') {
    const a = -problem.eGen / (2 * problem.k);
    const T = (x: number) => a * x * x + C1 * x + C2;
    const dTdx = (x: number) => 2 * a * x + C1;
    const d2Tdx2 = () => 2 * a;
    const q = (x: number) => -problem.k * dTdx(x);
    return { a, T, dTdx, d2Tdx2, q };
  }
  const A = radialCoeff(kind, problem.eGen, problem.k);
  if (kind === 'cylinder') {
    const T = (r: number) => (r <= 0 ? C2 : A * r * r + C1 * Math.log(r) + C2);
    const dTdx = (r: number) => (r <= 0 ? 0 : 2 * A * r + C1 / r);
    const d2Tdx2 = (r: number) => (r <= 0 ? 2 * A : 2 * A - C1 / (r * r));
    const q = (r: number) => (r <= 0 ? 0 : -problem.k * dTdx(r));
    return { a: A, T, dTdx, d2Tdx2, q };
  }
  const T = (r: number) => (r <= 0 ? C2 : A * r * r + C1 / r + C2);
  const dTdx = (r: number) => (r <= 0 ? 0 : 2 * A * r - C1 / (r * r));
  const d2Tdx2 = (r: number) => (r <= 0 ? 2 * A : 2 * A + (2 * C1) / (r * r * r));
  const q = (r: number) => (r <= 0 ? 0 : -problem.k * dTdx(r));
  return { a: A, T, dTdx, d2Tdx2, q };
}

export interface EnergyBalance {
  tex: string;
  residual: number;
  readout: string;
}

/** Global steady balance evaluated from the solved flux profile. */
export function energyBalance(problem: Problem, C1: number): EnergyBalance {
  const domain = domainOf(problem);
  const shape = field(problem, C1, 0);
  const q0 = shape.q(domain.s0);
  const q1 = shape.q(domain.s1);
  if (domain.kind === 'plane') {
    const generation = problem.eGen * problem.L;
    const residual = q0 - q1 + generation;
    return {
      tex: '\\dot{q}_x(0) - \\dot{q}_x(L) + \\dot{e}_{\\text{gen}} L',
      residual,
      readout: `${formatResidual(q0)} − ${formatResidual(q1)} + ${formatResidual(generation)} = ${formatResidual(residual)} W/m²`,
    };
  }
  if (domain.kind === 'cylinder') {
    const generation = problem.eGen * (domain.s1 ** 2 - domain.s0 ** 2);
    const residual = 2 * domain.s0 * q0 - 2 * domain.s1 * q1 + generation;
    const solid = domain.s0 === 0;
    return {
      tex: solid
        ? '-2 r_{0}\\dot{q}_{r}(r_{0}) + \\dot{e}_{\\text{gen}} r_{0}^{2}'
        : '2 r_{1}\\dot{q}_{r}(r_{1}) - 2 r_{2}\\dot{q}_{r}(r_{2}) + \\dot{e}_{\\text{gen}}(r_{2}^{2}-r_{1}^{2})',
      residual,
      readout: solid
        ? `− ${formatResidual(2 * domain.s1 * q1)} + ${formatResidual(generation)} = ${formatResidual(residual)} W/m`
        : `${formatResidual(2 * domain.s0 * q0)} − ${formatResidual(2 * domain.s1 * q1)} + ${formatResidual(generation)} = ${formatResidual(residual)} W/m`,
    };
  }
  const generation = (problem.eGen / 3) * (domain.s1 ** 3 - domain.s0 ** 3);
  const residual = domain.s0 ** 2 * q0 - domain.s1 ** 2 * q1 + generation;
  const solid = domain.s0 === 0;
  return {
    tex: solid
      ? '-r_{0}^{2}\\dot{q}_{r}(r_{0}) + \\dfrac{\\dot{e}_{\\text{gen}}}{3} r_{0}^{3}'
      : 'r_{1}^{2}\\dot{q}_{r}(r_{1}) - r_{2}^{2}\\dot{q}_{r}(r_{2}) + \\dfrac{\\dot{e}_{\\text{gen}}}{3}(r_{2}^{3}-r_{1}^{3})',
    residual,
    readout: solid
      ? `− ${formatResidual(domain.s1 ** 2 * q1)} + ${formatResidual(generation)} = ${formatResidual(residual)} W`
      : `${formatResidual(domain.s0 ** 2 * q0)} − ${formatResidual(domain.s1 ** 2 * q1)} + ${formatResidual(generation)} = ${formatResidual(residual)} W`,
  };
}

export function balanceFromProfile(problem: Problem, C1: number): { qx0: number; qxL: number; generation: number; residual: number } {
  const qx0 = -problem.k * C1;
  const qxL = problem.eGen * problem.L - problem.k * C1;
  const generation = problem.eGen * problem.L;
  return { qx0, qxL, generation, residual: qx0 - qxL + generation };
}
