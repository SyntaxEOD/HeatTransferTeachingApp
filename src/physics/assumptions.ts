import type { Assumptions, Axis, CoordinateSystem, Dimension, Direction } from '../types';

export function axesFor(coordinate: CoordinateSystem, dimension: Dimension): Axis[] {
  if (coordinate === 'cylindrical') {
    if (dimension === '1D') return ['r'];
    if (dimension === '2D') return ['r', 'z'];
    return ['r', 'phi', 'z'];
  }
  if (coordinate === 'spherical') {
    if (dimension === '1D') return ['r'];
    if (dimension === '2D') return ['r', 'theta'];
    return ['r', 'phi', 'theta'];
  }
  if (dimension === '1D') return ['x'];
  if (dimension === '2D') return ['x', 'y'];
  return ['x', 'y', 'z'];
}

export function spatialAxes(coordinate: CoordinateSystem): Axis[] {
  if (coordinate === 'cylindrical') return ['r', 'phi', 'z'];
  if (coordinate === 'spherical') return ['r', 'phi', 'theta'];
  return ['x', 'y', 'z'];
}

export function directionsFor(coordinate: CoordinateSystem, dimension: Dimension): Direction[] {
  return axesFor(coordinate, dimension).flatMap((axis) => [`+${axis}`, `-${axis}`] as Direction[]);
}

export function defaultDirections(coordinate: CoordinateSystem, dimension: Dimension): Direction[] {
  return axesFor(coordinate, dimension).map((axis) => `+${axis}` as Direction);
}

export function axisSelected(directions: Direction[], axis: Axis): boolean {
  return directions.includes(`+${axis}` as Direction) || directions.includes(`-${axis}` as Direction);
}

export function activeAxes(assumptions: Assumptions): Record<Axis, boolean> {
  const allowed = new Set(axesFor(assumptions.coordinate, assumptions.dimension));
  const on = (axis: Axis) => allowed.has(axis) && axisSelected(assumptions.directions, axis);
  return {
    x: on('x'),
    y: on('y'),
    z: on('z'),
    r: on('r'),
    phi: on('phi'),
    theta: on('theta'),
  };
}

export interface Integrability {
  ok: boolean;
  reason: string;
}

/** Closed form is the steady constant-k solution: a 1-D integral, or a Cartesian 2-D separation-of-variables series. */
export function integrability(assumptions: Assumptions): Integrability {
  const radial = assumptions.coordinate !== 'cartesian';
  const variable = radial ? 'r' : 'x';
  const axes = activeAxes(assumptions);
  if (!radial && assumptions.dimension === '2D') {
    if (!assumptions.steady) {
      return {
        ok: false,
        reason: 'The temperature still depends on time, so this is a PDE in x, y, and t. The lab solves the steady rectangle only.',
      };
    }
    if (!assumptions.constantK) {
      return {
        ok: false,
        reason: 'With variable conductivity the conduction terms stay in divergence form. The series solution uses constant k.',
      };
    }
    if (!axes.x || !axes.y) {
      return {
        ok: false,
        reason: 'Select a direction along x and a direction along y. A 2-D plate needs both conduction directions before the series can be built.',
      };
    }
    return {
      ok: true,
      reason: '2-D, steady, constant k: the rectangle is solved by separation of variables, with superposition when more than one edge is nonhomogeneous.',
    };
  }
  if (assumptions.dimension !== '1D') {
    return {
      ok: false,
      reason: radial
        ? 'Closed-form integration here is the 1-D radial problem. In 2-D and 3-D the reduced equation is still drawn above; it is not integrated in closed form.'
        : 'Closed-form integration here is for a 1-D wall. In 3-D the reduced equation is still the one drawn above; it is just not integrated in closed form.',
    };
  }
  if (!assumptions.steady) {
    return {
      ok: false,
      reason: `The temperature still depends on time, so this is a PDE in ${variable} and t. The lab integrates the steady ordinary differential equation only.`,
    };
  }
  if (!assumptions.constantK) {
    return {
      ok: false,
      reason: radial
        ? 'With variable conductivity the radial term stays in divergence form. The closed-form integral uses constant k.'
        : 'With variable conductivity the conduction term stays in divergence form, ∂/∂x (k ∂T/∂x). The closed-form integral uses d²T/dx² = −ė_gen/k.',
    };
  }
  if (!radial && !axes.x) {
    return {
      ok: false,
      reason: 'Select +x or −x. A 1-D wall needs a conduction direction along x before the ODE can be integrated.',
    };
  }
  if (radial && !axes.r) {
    return {
      ok: false,
      reason: 'Select +r or −r. A 1-D radial body needs a conduction direction along r before the ODE can be integrated.',
    };
  }
  return {
    ok: true,
    reason: radial
      ? '1-D radial, steady, constant k: the heat equation collapses to an ODE in r that can be integrated twice.'
      : '1-D, steady, constant k: the heat equation collapses to an ODE that can be integrated twice.',
  };
}
