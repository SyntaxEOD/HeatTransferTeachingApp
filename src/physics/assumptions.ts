import type { Assumptions, Axis, CoordinateSystem, Dimension, Direction } from '../types';

export function axesFor(coordinate: CoordinateSystem, dimension: Dimension): Axis[] {
  if (coordinate === 'cylindrical') {
    if (dimension === '1D') return ['r'];
    if (dimension === '2D') return ['r', 'phi', 'z'];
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
  if (coordinate === 'cylindrical' && dimension === '2D') return ['+r', '+z'];
  if (coordinate === 'spherical' && dimension === '2D') return ['+r', '+theta'];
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

/** Closed form is the steady constant-k solution: a 1-D integral, a Cartesian series, or a cylindrical or spherical series. */
export function integrability(assumptions: Assumptions): Integrability {
  const radial = assumptions.coordinate !== 'cartesian';
  const axes = activeAxes(assumptions);
  if (!radial && assumptions.dimension === '3D') {
    if (!assumptions.steady) {
      if (!assumptions.constantK) {
        return {
          ok: false,
          reason: 'Transient conduction with variable conductivity is not integrated in closed form. The product solution uses constant k.',
        };
      }
      if (!axes.x || !axes.y || !axes.z) {
        return {
          ok: false,
          reason: 'Select a direction along x, a direction along y, and a direction along z before the transient block can be built.',
        };
      }
      return {
        ok: true,
        reason: 'Transient 3-D block, constant k. When the surfaces match Çengel’s product solution, the temperature is the product of three plane-wall solutions.',
      };
    }
    if (!assumptions.constantK) {
      return {
        ok: false,
        reason: 'With variable conductivity the conduction terms stay in divergence form. The double series uses constant k.',
      };
    }
    if (!axes.x || !axes.y || !axes.z) {
      return {
        ok: false,
        reason: 'Select a direction along x, a direction along y, and a direction along z. A 3-D block needs all three conduction directions before the series can be built.',
      };
    }
    return {
      ok: true,
      reason: '3-D, steady, constant k: the block is solved by a double Fourier series, with superposition when more than one face is nonhomogeneous.',
    };
  }
  if (!radial && assumptions.dimension === '2D') {
    if (!assumptions.steady) {
      if (!assumptions.constantK) {
        return {
          ok: false,
          reason: 'Transient conduction with variable conductivity is not integrated in closed form. The product solution uses constant k.',
        };
      }
      if (!axes.x || !axes.y) {
        return {
          ok: false,
          reason: 'Select a direction along x and a direction along y before the transient rectangle can be built.',
        };
      }
      return {
        ok: true,
        reason: 'Transient 2-D rectangle, constant k. When the edges match Çengel’s product solution, the temperature is the product of two plane-wall solutions.',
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
  if (radial && assumptions.dimension !== '1D') {
    if (!assumptions.steady) {
      if (!assumptions.constantK) {
        return {
          ok: false,
          reason: 'Transient conduction with variable conductivity is not integrated in closed form. The transient radial solutions use constant k.',
        };
      }
      if (!axes.r) {
        return {
          ok: false,
          reason: 'Select +r or −r. A transient cylinder or sphere needs the radial conduction term.',
        };
      }
      return {
        ok: true,
        reason: 'Transient cylinder or sphere, constant k. A solid body with the same surface condition uses the radial series, and a short cylinder uses the product of that series with a plane-wall solution.',
      };
    }
    if (!assumptions.constantK) {
      return {
        ok: false,
        reason: 'With variable conductivity the conduction terms stay in divergence form. The radial series uses constant k.',
      };
    }
    if (!axes.r) {
      return {
        ok: false,
        reason: 'Select +r or −r. A cylinder or sphere needs the radial conduction term before the series can be built.',
      };
    }
    if (assumptions.dimension === '2D') {
      const extra = assumptions.coordinate === 'cylindrical' ? Number(axes.phi) + Number(axes.z) : Number(axes.theta);
      if (assumptions.coordinate === 'cylindrical' && extra !== 1) {
        return {
          ok: false,
          reason: 'A 2-D cylinder keeps r and either φ or z. Turn on exactly one of those second directions.',
        };
      }
      if (assumptions.coordinate === 'spherical' && !axes.theta) {
        return {
          ok: false,
          reason: 'A 2-D sphere keeps r and θ. Turn on a θ direction.',
        };
      }
    }
    if (assumptions.dimension === '3D') {
      const ready =
        assumptions.coordinate === 'cylindrical' ? axes.phi && axes.z : axes.theta && axes.phi;
      if (!ready) {
        return {
          ok: false,
          reason: 'A 3-D cylinder needs r, φ, and z. A 3-D sphere needs r, θ, and φ.',
        };
      }
    }
    return {
      ok: true,
      reason:
        assumptions.coordinate === 'cylindrical'
          ? 'Steady cylindrical conduction with constant k. The separated solution uses Bessel functions, or powers of r when the axial direction is absent.'
          : 'Steady spherical conduction with constant k. The separated solution uses Legendre polynomials, and spherical harmonics in 3-D.',
    };
  }
  if (assumptions.dimension !== '1D') {
    return {
      ok: false,
      reason: 'Closed-form integration here is for a 1-D wall, a 2-D rectangle, or a 3-D Cartesian block.',
    };
  }
  if (!assumptions.steady) {
    if (!assumptions.constantK) {
      return {
        ok: false,
        reason: 'Transient conduction with variable conductivity is not integrated in closed form. The transient solutions use constant k.',
      };
    }
    if (!radial && !axes.x) {
      return {
        ok: false,
        reason: 'Select +x or −x. A transient wall needs a conduction direction along x.',
      };
    }
    if (radial && !axes.r) {
      return {
        ok: false,
        reason: 'Select +r or −r. A transient cylinder or sphere needs the radial conduction term.',
      };
    }
    return {
      ok: true,
      reason: 'Transient, constant k. The temperature is found from lumped analysis, a series, a complementary-error-function solution, or a product of those solutions, when Çengel gives that treatment for the case.',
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
