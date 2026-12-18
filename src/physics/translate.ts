import type { BoundaryCondition, CoordinateSystem, FaceId, Geometry } from '../types';
import { faceAxis, faceStation, faceSymbols, faceTitle, isLowFace } from './faces';

export interface Translation {
  name: string;
  physical: string;
  balanceProse: string;
  balanceTex: string[];
  fourierProse: string;
  fourierTex: string[];
  finalProse: string;
  finalTex: string[];
  /** The same boundary condition after the two integrations, written in C₁ and C₂. */
  substitutedTex: string;
}

const E = '\\dot{e}_{\\text{gen}}';

export function translate(
  face: FaceId,
  bc: BoundaryCondition,
  place?: { coordinate?: CoordinateSystem; geometry?: Geometry },
): Translation {
  const coordinate = place?.coordinate ?? 'cartesian';
  if (coordinate !== 'cartesian') {
    if (face === 'left' || face === 'right') {
      return radialFace(face, bc, coordinate, place?.geometry ?? 'hollow');
    }
    return curvedSide(face, bc, coordinate);
  }
  if (face === 'left') return left(bc);
  if (face === 'right') return right(bc);
  return cartesianSide(face, bc);
}

function left(bc: BoundaryCondition): Translation {
  switch (bc.type) {
    case 'temperature':
      return {
        name: 'Specified temperature',
        physical:
          'The left surface is held at a prescribed temperature T₁. That might be a measured wall temperature, contact with a large reservoir, or a phase-change boundary that pins T.',
        balanceProse:
          'A specified temperature is already the boundary condition. The surface energy balance is not needed to write it. You would use the balance later only if you wanted the heat flux required to hold the face at T₁.',
        balanceTex: [],
        fourierProse:
          'Fourier’s law is not needed to state this condition. Once T(x) is known, the flux is q̇_x(0) = −k (dT/dx) at x = 0. The minus sign belongs to that flux calculation, not to the temperature condition itself.',
        fourierTex: ['\\dot{q}_x(0) = -k\\left.\\dfrac{dT}{dx}\\right|_{x=0}'],
        finalProse: 'The mathematical boundary condition is simply the assigned temperature.',
        finalTex: ['T(0) = T_1'],
        substitutedTex: 'C_2 = T_1',
      };
    case 'insulated':
      return {
        name: 'Insulated / adiabatic',
        physical:
          'The left face is perfectly insulated. No heat crosses x = 0 in either direction. Ideal insulation, or a face you are deliberately treating as adiabatic, is the physical picture.',
        balanceProse:
          'A zero-thickness surface stores nothing. With no imposed flux and no convection, the conduction flux at the surface has to vanish. As a +x component that statement is q̇_x(0) = 0.',
        balanceTex: ['\\dot{q}_x(0) = 0'],
        fourierProse:
          'Fourier’s law defines that component as q̇_x = −k ∂T/∂x. Setting it to zero gives −k T′(0) = 0. Because k is finite and nonzero, the minus sign does not change the conclusion: the slope itself is zero. Any nonzero slope would drive a nonzero flux.',
        fourierTex: ['-k\\left.\\dfrac{dT}{dx}\\right|_{x=0} = 0'],
        finalProse: 'The boundary condition used in the integration is a zero slope.',
        finalTex: ['\\left.\\dfrac{dT}{dx}\\right|_{x=0} = 0'],
        substitutedTex: 'C_1 = 0',
      };
    case 'symmetry':
      return {
        name: 'Thermal symmetry',
        physical:
          'x = 0 is a plane of thermal symmetry, drawn as a dashed centerline. The temperature on the other side is a mirror image, so the profile crosses the plane with zero slope and no heat flows across it.',
        balanceProse:
          'Symmetry implies no heat flux across the plane: q̇_x(0) = 0. The energy statement matches insulation. The physics does not — the other half of the body is a mirror, not an insulator.',
        balanceTex: ['\\dot{q}_x(0) = 0'],
        fourierProse:
          'The same Fourier step as insulation: q̇_x = −k ∂T/∂x = 0 forces dT/dx = 0. The minus sign cancels because the whole flux is zero, not because it was optional.',
        fourierTex: ['-k\\left.\\dfrac{dT}{dx}\\right|_{x=0} = 0'],
        finalProse: 'Use a zero slope at the centerline. It is the same condition as an adiabatic face, for a different reason.',
        finalTex: ['\\left.\\dfrac{dT}{dx}\\right|_{x=0} = 0'],
        substitutedTex: 'C_1 = 0',
      };
    case 'flux':
      if (bc.direction === 'into') {
        return {
          name: 'Heat flux into the wall',
          physical:
            'A known flux of magnitude q̇₀ is pushed into the wall at x = 0. Heat crosses the surface from left to right, in the +x direction. A surface heater, absorbed irradiation, or a specified furnace load is the usual picture.',
          balanceProse:
            'The surface stores nothing, so the flux delivered to the face continues straight into the solid. Just inside the wall the +x component equals the supplied magnitude.',
          balanceTex: ['\\dot{q}_x(0) = +\\dot{q}_{0}'],
          fourierProse:
            'Fourier’s law says the +x component is q̇_x = −k ∂T/∂x. The minus sign is there because heat flows toward lower temperature: a positive (rightward) flux happens only when ∂T/∂x is negative. Equating the two expressions keeps that minus sign in the boundary condition. Dropping it would make temperature rise in the direction the heat is flowing.',
          fourierTex: [
            '-k\\left.\\dfrac{dT}{dx}\\right|_{x=0} = \\dot{q}_{0}',
            '\\left.\\dfrac{dT}{dx}\\right|_{x=0} = -\\dfrac{\\dot{q}_{0}}{k}',
          ],
          finalProse: 'Heat entering the left face is a positive +x flux, so the slope at x = 0 is negative.',
          finalTex: ['-k\\left.\\dfrac{dT}{dx}\\right|_{x=0} = \\dot{q}_{0}'],
          substitutedTex: '-k C_1 = \\dot{q}_{0}',
        };
      }
      return {
        name: 'Heat flux out of the wall',
        physical:
          'Heat leaves the left face, out of the wall, with magnitude q̇₀. Inside the solid the flow is toward −x, from right to left.',
        balanceProse:
          'Just inside the wall the +x component is negative, because the heat is heading out through the left face. With q̇₀ the positive magnitude, q̇_x(0) = −q̇₀.',
        balanceTex: ['\\dot{q}_x(0) = -\\dot{q}_{0}'],
        fourierProse:
          'Again q̇_x = −k ∂T/∂x. Now the +x component is negative, so −k T′(0) = −q̇₀ and T′(0) = +q̇₀/k. Temperature increases in +x, and heat runs back toward the colder left face. Compared with the into-wall case, the boundary condition flips once. It flips because the flux direction flipped, not because Fourier’s minus sign was dropped.',
        fourierTex: [
          '-k\\left.\\dfrac{dT}{dx}\\right|_{x=0} = -\\dot{q}_{0}',
          '\\left.\\dfrac{dT}{dx}\\right|_{x=0} = +\\dfrac{\\dot{q}_{0}}{k}',
        ],
        finalProse: 'Heat leaving the left face is a negative +x flux.',
        finalTex: ['-k\\left.\\dfrac{dT}{dx}\\right|_{x=0} = -\\dot{q}_{0}'],
        substitutedTex: '-k C_1 = -\\dot{q}_{0}',
      };
    case 'convection':
      return {
        name: 'Convection',
        physical:
          'The left face is exposed to a fluid at $T_{\\infty 1}$ with convection coefficient h₁. The fluid heats the wall when it is hotter than the surface and cools the wall when it is colder.',
        balanceProse:
          'A steady surface stores nothing. Heat conducted in the +x direction just inside the wall equals heat received from the fluid on the left. Newton’s law gives that fluid-side contribution as h₁ ($T_{\\infty 1}$ − T(0)): positive when the fluid is hotter, which is exactly when heat enters the wall and travels in +x.',
        balanceTex: ['\\dot{q}_x(0) = h_1\\left(T_{\\infty 1}-T(0)\\right)'],
        fourierProse:
          'Replace the +x flux with Fourier’s law, q̇_x = −k ∂T/∂x. The minus sign is inherited by the boundary condition. The fluid term looks reversed compared with the right face because +x points into the wall on the left and out of the wall on the right. The outward normal at x = 0 points in −x. Writing −k ∂T/∂n = $h(T_{s}-T_{\\infty})$ with that outward normal flips one sign relative to ∂/∂x and lands on this same equation. Omitting Fourier’s minus sign would make a hot fluid on the left drive heat the wrong way.',
        fourierTex: ['-k\\left.\\dfrac{dT}{dx}\\right|_{x=0} = h_1\\left(T_{\\infty 1}-T(0)\\right)'],
        finalProse: 'This is a Robin condition: it ties the slope to the unknown surface temperature.',
        finalTex: [
          '-k\\left.\\dfrac{dT}{dx}\\right|_{x=0}',
          '= h_1\\left(T_{\\infty 1}-T(0)\\right)',
        ],
        substitutedTex: '-k C_1 = h_1\\left(T_{\\infty 1}-C_2\\right)',
      };
  }
}

function right(bc: BoundaryCondition): Translation {
  switch (bc.type) {
    case 'temperature':
      return {
        name: 'Specified temperature',
        physical:
          'The right surface is held at a prescribed temperature T₂, the same kind of boundary as a specified T₁ but written at x = L.',
        balanceProse:
          'The temperature is imposed directly. An energy balance is not required to state the condition; it would be used afterwards to find the flux that maintains T₂.',
        balanceTex: [],
        fourierProse:
          'Fourier’s law is applied after the profile is known: q̇_x(L) = −k (dT/dx) at x = L. It is not part of the temperature condition.',
        fourierTex: ['\\dot{q}_x(L) = -k\\left.\\dfrac{dT}{dx}\\right|_{x=L}'],
        finalProse: 'The integration constant is fixed by evaluating T at x = L.',
        finalTex: ['T(L) = T_2'],
        substitutedTex: `-\\dfrac{${E}}{2k}L^{2}+C_1 L+C_2 = T_2`,
      };
    case 'insulated':
      return {
        name: 'Insulated / adiabatic',
        physical:
          'The right face is perfectly insulated. No heat crosses x = L. Every watt that enters the wall, or is generated inside it, has to leave through the other face.',
        balanceProse: 'The conduction flux at the surface is zero. On this face the outward direction is +x, so the +x component itself is zero: q̇_x(L) = 0.',
        balanceTex: ['\\dot{q}_x(L) = 0'],
        fourierProse:
          'q̇_x = −k ∂T/∂x = 0 implies dT/dx = 0 at x = L. The Fourier minus sign multiplies zero and does not flip the condition. The slope is zero for the same reason it is zero on an insulated left face.',
        fourierTex: ['-k\\left.\\dfrac{dT}{dx}\\right|_{x=L} = 0'],
        finalProse: 'The boundary condition is a zero slope at x = L.',
        finalTex: ['\\left.\\dfrac{dT}{dx}\\right|_{x=L} = 0'],
        substitutedTex: `-\\dfrac{${E}}{k}L + C_1 = 0`,
      };
    case 'symmetry':
      return {
        name: 'Thermal symmetry',
        physical:
          'x = L is being treated as a symmetry plane. The profile is mirrored there, the slope is zero, and no heat crosses the dashed centerline.',
        balanceProse:
          'No heat crosses a symmetry plane, so q̇_x(L) = 0. Same energy statement as insulation; the body continues as a mirror image instead of stopping at insulation.',
        balanceTex: ['\\dot{q}_x(L) = 0'],
        fourierProse:
          'Fourier’s law again reduces q̇_x(L) = 0 to a zero derivative. Nothing about the right-face location changes that, because the flux component being set to zero is still the +x component.',
        fourierTex: ['-k\\left.\\dfrac{dT}{dx}\\right|_{x=L} = 0'],
        finalProse: 'Apply a zero slope at x = L.',
        finalTex: ['\\left.\\dfrac{dT}{dx}\\right|_{x=L} = 0'],
        substitutedTex: `-\\dfrac{${E}}{k}L + C_1 = 0`,
      };
    case 'flux':
      if (bc.direction === 'out') {
        return {
          name: 'Heat flux out of the wall',
          physical:
            'Heat leaves the right face in the +x direction with magnitude q̇_L. On this face, “out of the wall” and “+x” are the same direction.',
          balanceProse:
            'The surface passes that flux straight into the surroundings. Just inside the wall the +x component is positive: q̇_x(L) = +q̇_L.',
          balanceTex: ['\\dot{q}_x(L) = +\\dot{q}_{L}'],
          fourierProse:
            'Set −k T′(L) equal to that positive component. Fourier’s minus sign stays. It is tempting to add a second minus just because this is the right face. The face changes the story only when flux is described as into the wall versus out of the wall. Written as a +x component, outflow at x = L is positive, so the condition looks like inflow at x = 0: −k T′ = +q̇.',
          fourierTex: [
            '-k\\left.\\dfrac{dT}{dx}\\right|_{x=L} = \\dot{q}_{L}',
            '\\left.\\dfrac{dT}{dx}\\right|_{x=L} = -\\dfrac{\\dot{q}_{L}}{k}',
          ],
          finalProse: 'Heat leaving the right face is a positive +x flux.',
          finalTex: ['-k\\left.\\dfrac{dT}{dx}\\right|_{x=L} = \\dot{q}_{L}'],
          substitutedTex: `-k\\left(-\\dfrac{${E}}{k}L+C_1\\right) = \\dot{q}_{L}`,
        };
      }
      return {
        name: 'Heat flux into the wall',
        physical:
          'Heat is driven into the right face from outside, so it enters heading toward −x, from right to left, with magnitude q̇_L.',
        balanceProse:
          'Just inside the wall the +x component is negative: heat is flowing toward smaller x. q̇_x(L) = −q̇_L.',
        balanceTex: ['\\dot{q}_x(L) = -\\dot{q}_{L}'],
        fourierProse:
          'Fourier’s law sets −k T′(L) = −q̇_L, so T′(L) = +q̇_L/k. The slope is positive at x = L. Compared with outflow at this same face, the sign flips once, with the direction toggle. Fourier’s minus sign is present either way.',
        fourierTex: [
          '-k\\left.\\dfrac{dT}{dx}\\right|_{x=L} = -\\dot{q}_{L}',
          '\\left.\\dfrac{dT}{dx}\\right|_{x=L} = +\\dfrac{\\dot{q}_{L}}{k}',
        ],
        finalProse: 'Heat entering the right face is a negative +x flux.',
        finalTex: ['-k\\left.\\dfrac{dT}{dx}\\right|_{x=L} = -\\dot{q}_{L}'],
        substitutedTex: `-k\\left(-\\dfrac{${E}}{k}L+C_1\\right) = -\\dot{q}_{L}`,
      };
    case 'convection':
      return {
        name: 'Convection',
        physical:
          'The right face loses or gains heat to a fluid at $T_{\\infty 2}$ with convection coefficient h₂. If the surface is hotter than the fluid, heat leaves the wall.',
        balanceProse:
          'Heat flux in the +x direction at x = L is heat heading out of the wall into the fluid. Newton’s law writes that loss as h₂ (T(L) − $T_{\\infty 2}$), which is already a +x component.',
        balanceTex: ['\\dot{q}_x(L) = h_2\\left(T(L)-T_{\\infty 2}\\right)'],
        fourierProse:
          'On the right face +x points out of the wall, so the convection loss and the +x conduction flux are the same direction. Fourier’s law replaces the conduction side: −k T′(L) = h₂ (T(L) − $T_{\\infty 2}$). The algebra is not the same expression as at x = 0. There, +x pointed into the wall, so heat received from the fluid was $h(T_{\\infty}-T_{s})$. Here +x points out, so heat lost to the fluid is $h(T_{s}-T_{\\infty})$. The minus in front of k is present on both faces. What changes is the order inside the parentheses.',
        fourierTex: [
          '-k\\left.\\dfrac{dT}{dx}\\right|_{x=L}',
          '= h_2\\left(T(L)-T_{\\infty 2}\\right)',
        ],
        finalProse: 'This Robin condition anchors the temperature level to the fluid temperature $T_{\\infty 2}$.',
        finalTex: [
          '-k\\left.\\dfrac{dT}{dx}\\right|_{x=L}',
          '= h_2\\left(T(L)-T_{\\infty 2}\\right)',
        ],
        substitutedTex: `-k\\left(-\\dfrac{${E}}{k}L+C_1\\right) = h_2\\left(-\\dfrac{${E} L^{2}}{2k}+C_1 L+C_2-T_{\\infty 2}\\right)`,
      };
  }
}

function radialFace(face: 'left' | 'right', bc: BoundaryCondition, coordinate: CoordinateSystem, geometry: Geometry): Translation {
  const sphere = coordinate === 'spherical';
  const body = sphere ? 'sphere' : 'cylinder';
  const solidCenter = geometry === 'solid' && face === 'left';
  const station = solidCenter ? 'r = 0' : face === 'left' ? 'r = r_1' : geometry === 'solid' ? 'r = r_0' : 'r = r_2';
  const where = solidCenter ? 'the center' : face === 'left' ? 'the inner surface' : 'the outer surface';
  const outward = face === 'right';
  const intoPositive = face === 'left';

  if (solidCenter || bc.type === 'symmetry') {
    return {
      name: 'Thermal symmetry',
      physical: solidCenter
        ? `The center of a solid ${body} is a symmetry point. Temperature stays finite, so the singular term in the integral — $\\ln r$ in a cylinder, $1/r$ in a sphere — is not allowed. The slope at $r = 0$ is zero.`
        : `${where} is treated as a symmetry surface. The profile mirrors there, so no heat crosses it.`,
      balanceProse: solidCenter
        ? 'Boundedness is the balance. A nonzero singular constant would make either the temperature or the heat flux infinite at the center, which a uniform solid cannot do.'
        : 'No heat crosses a symmetry surface, so the radial flux there is zero: $\\dot{q}_r = 0$.',
      balanceTex: ['\\dot{q}_r = 0'],
      fourierProse:
        'Fourier’s law says $\\dot{q}_r = -k \\partial T/\\partial r$. Setting that flux to zero forces the derivative itself to zero. The minus sign multiplies zero and does not flip the condition.',
      fourierTex: [`-k\\left.\\dfrac{dT}{dr}\\right|_{${station}} = 0`],
      finalProse: solidCenter
        ? 'The integration constant that multiplies the singular term is set to zero. That is $C_1 = 0$.'
        : 'Use a zero slope at this surface. It is the same mathematical condition as insulation, for a different reason.',
      finalTex: solidCenter ? ['C_1 = 0'] : [`\\left.\\dfrac{dT}{dr}\\right|_{${station}} = 0`],
      substitutedTex: 'C_1 = 0',
    };
  }

  if (bc.type === 'temperature') {
    const symbol = face === 'left' ? 'T_1' : 'T_2';
    return {
      name: 'Specified temperature',
      physical: `${where[0].toUpperCase()}${where.slice(1)} of the ${body} is held at a prescribed temperature $${symbol}$.`,
      balanceProse:
        'A specified temperature is already the boundary condition. The surface energy balance is not needed to write it. You would use the balance later only to find the flux required to hold that temperature.',
      balanceTex: [],
      fourierProse: `Once $T(r)$ is known, the radial flux is $\\dot{q}_r = -k dT/dr$ evaluated at ${where}. The minus sign belongs to that flux, not to the temperature condition.`,
      fourierTex: [`\\dot{q}_r(${station}) = -k\\left.\\dfrac{dT}{dr}\\right|_{${station}}`],
      finalProse: 'The mathematical boundary condition is the assigned temperature.',
      finalTex: [`T(${station}) = ${symbol}`],
      substitutedTex: `T(${station}) = ${symbol}`,
    };
  }

  if (bc.type === 'insulated') {
    return {
      name: 'Insulated / adiabatic',
      physical: `${where[0].toUpperCase()}${where.slice(1)} is perfectly insulated. No heat crosses it in either direction.`,
      balanceProse: `A steady surface stores nothing, so the conduction flux has to vanish. As a $+r$ component, $\\dot{q}_r = 0$ at ${where}.`,
      balanceTex: [`\\dot{q}_r(${station}) = 0`],
      fourierProse:
        'Fourier’s law defines that component as $\\dot{q}_r = -k \\partial T/\\partial r$. Setting it to zero gives a zero slope. The minus sign does not change the conclusion, because $k$ is finite and the whole flux is zero.',
      fourierTex: [`-k\\left.\\dfrac{dT}{dr}\\right|_{${station}} = 0`],
      finalProse: 'The boundary condition used in the integration is a zero radial slope.',
      finalTex: [`\\left.\\dfrac{dT}{dr}\\right|_{${station}} = 0`],
      substitutedTex: `\\left.\\dfrac{dT}{dr}\\right|_{${station}} = 0`,
    };
  }

  if (bc.type === 'flux') {
    const symbol = face === 'left' ? '\\dot{q}_{1}' : '\\dot{q}_{2}';
    const into = bc.direction === 'into';
    const positive = intoPositive ? into : !into;
    const sign = positive ? '+' : '-';
    const slope = positive ? '-' : '+';
    return {
      name: into ? 'Heat flux into the body' : 'Heat flux out of the body',
      physical: into
        ? `A known flux of magnitude $${symbol}$ is pushed into the ${body} at ${where}. Heat crosses the surface toward the material.`
        : `Heat leaves the ${body} at ${where} with magnitude $${symbol}$.`,
      balanceProse: outward
        ? into
          ? `On the outer surface the $+r$ direction points out of the material. Heat entering the body is therefore a negative radial flux: $\\dot{q}_r = -${symbol}$.`
          : `On the outer surface “out of the body” and $+r$ are the same direction, so $\\dot{q}_r = +${symbol}$.`
        : into
          ? `On the inner surface the $+r$ direction points into the material, so heat entering the body is a positive radial flux: $\\dot{q}_r = +${symbol}$.`
          : `On the inner surface heat leaving the body travels toward smaller $r$, so the $+r$ component is negative: $\\dot{q}_r = -${symbol}$.`,
      balanceTex: [`\\dot{q}_r(${station}) = ${sign}${symbol}`],
      fourierProse: positive
        ? 'Fourier’s law says $\\dot{q}_r = -k \\partial T/\\partial r$. A positive (outward) flux requires a negative slope. The minus sign stays in the boundary condition. Dropping it would make temperature rise in the direction the heat is flowing.'
        : 'The radial component is negative, so $-k T\'(r) = -\\dot{q}$ and the slope is positive. The sign flips because the into-wall / out-of-wall direction flipped, not because Fourier’s minus sign was dropped.',
      fourierTex: [
        `-k\\left.\\dfrac{dT}{dr}\\right|_{${station}} = ${sign}${symbol}`,
        `\\left.\\dfrac{dT}{dr}\\right|_{${station}} = ${slope}\\dfrac{${symbol}}{k}`,
      ],
      finalProse: positive
        ? 'Heat in the $+r$ direction is a positive radial flux, so the slope is negative.'
        : 'Heat against the $+r$ direction is a negative radial flux, so the slope is positive.',
      finalTex: [`-k\\left.\\dfrac{dT}{dr}\\right|_{${station}} = ${sign}${symbol}`],
      substitutedTex: `-k\\left.\\dfrac{dT}{dr}\\right|_{${station}} = ${sign}${symbol}`,
    };
  }

  const h = face === 'left' ? 'h_1' : 'h_2';
  const fluid = face === 'left' ? 'T_{\\infty 1}' : 'T_{\\infty 2}';
  return {
    name: 'Convection',
    physical: face === 'left'
      ? `Fluid inside the ${body} is at $${fluid}$ and convects with $${h}$. The fluid heats the surface when it is hotter.`
      : `Fluid outside the ${body} is at $${fluid}$ and convects with $${h}$. If the surface is hotter than the fluid, heat leaves the body.`,
    balanceProse: face === 'left'
      ? `At the inner surface $+r$ points into the material, so heat received from the inner fluid is a positive radial flux. Newton’s law writes that as $${h}(${fluid} - T)$.`
      : `At the outer surface $+r$ points out of the material, so heat lost to the outer fluid is a positive radial flux. Newton’s law writes that loss as $${h}(T - ${fluid})$.`,
    balanceTex:
      face === 'left'
        ? [`\\dot{q}_r(${station}) = ${h}\\left(${fluid}-T\\right)`]
        : [`\\dot{q}_r(${station}) = ${h}\\left(T-${fluid}\\right)`],
    fourierProse: face === 'left'
      ? `Replace $\\dot{q}_r$ with $-k dT/dr$. The minus sign is inherited. It is the same pattern as the left face of a plane wall: $+r$ points into the body, so the fluid term is $${h}(T_{\\infty}-T_{s})$.`
      : `Replace $\\dot{q}_r$ with $-k dT/dr$. On this outer surface $+r$ already points out of the body, so the convection loss and the radial conduction flux are the same direction. The fluid term is $${h}(T_{s}-T_{\\infty})$. The minus in front of $k$ is present on both surfaces. What changes is the order inside the parentheses.`,
    fourierTex:
      face === 'left'
        ? [`-k\\left.\\dfrac{dT}{dr}\\right|_{${station}} = ${h}\\left(${fluid}-T\\right)`]
        : [`-k\\left.\\dfrac{dT}{dr}\\right|_{${station}}`, `= ${h}\\left(T-${fluid}\\right)`],
    finalProse: `This Robin condition ties the unknown surface temperature to the fluid $${fluid}$.`,
    finalTex:
      face === 'left'
        ? [`-k\\left.\\dfrac{dT}{dr}\\right|_{${station}} = ${h}\\left(${fluid}-T\\right)`]
        : [`-k\\left.\\dfrac{dT}{dr}\\right|_{${station}}`, `= ${h}\\left(T-${fluid}\\right)`],
    substitutedTex:
      face === 'left'
        ? `-k\\left.\\dfrac{dT}{dr}\\right|_{${station}} = ${h}\\left(${fluid}-T\\right)`
        : `-k\\left.\\dfrac{dT}{dr}\\right|_{${station}} = ${h}\\left(T-${fluid}\\right)`,
  };
}

function cartesianSide(face: FaceId, bc: BoundaryCondition): Translation {
  const axis = faceAxis(face);
  const low = isLowFace(face);
  const station = faceStation(face);
  const where = faceTitle(face).toLowerCase();
  const symbols = faceSymbols(face);
  const qAxis = `\\dot{q}_${axis}`;
  const qPlain = `q̇_${axis}`;
  const dT = `\\left.\\dfrac{\\partial T}{\\partial ${axis}}\\right|_{${station.replace(' = ', '=')}}`;
  const qAt = `${qAxis}\\!\\left(${station.replace(' = ', '=')}\\right)`;
  const plus = `+${axis}`;

  switch (bc.type) {
    case 'temperature':
      return {
        name: 'Specified temperature',
        physical: `The ${where} is held at a prescribed temperature $${symbols.T}$. That might be a measured surface temperature, contact with a large reservoir, or a phase-change boundary that pins T.`,
        balanceProse:
          'A specified temperature is already the boundary condition. The surface energy balance is not needed to write it. You would use the balance later only if you wanted the heat flux required to hold the face at that temperature.',
        balanceTex: [],
        fourierProse: `Fourier’s law is not needed to state this condition. Once T is known, the flux is ${qPlain} = −k ∂T/∂${axis} on this face. The minus sign belongs to that flux calculation, not to the temperature condition itself.`,
        fourierTex: [`${qAt} = -k${dT}`],
        finalProse: 'The mathematical boundary condition is simply the assigned temperature.',
        finalTex: [`T\\!\\left(${station.replace(' = ', '=')}\\right) = ${symbols.T}`],
        substitutedTex: `T\\!\\left(${station.replace(' = ', '=')}\\right) = ${symbols.T}`,
      };
    case 'insulated':
      return {
        name: 'Insulated / adiabatic',
        physical: `The ${where} is perfectly insulated. No heat crosses ${station} in either direction. Ideal insulation, or a face you are deliberately treating as adiabatic, is the physical picture.`,
        balanceProse: `A zero-thickness surface stores nothing. With no imposed flux and no convection, the conduction flux at the surface has to vanish. As a ${plus} component that statement is ${qPlain} = 0.`,
        balanceTex: [`${qAt} = 0`],
        fourierProse: `Fourier’s law defines that component as ${qPlain} = −k ∂T/∂${axis}. Setting it to zero gives −k ∂T/∂${axis} = 0. Because k is finite and nonzero, the minus sign does not change the conclusion: the slope itself is zero.`,
        fourierTex: [`-k${dT} = 0`],
        finalProse: 'The boundary condition is a zero slope on this face.',
        finalTex: [`${dT} = 0`],
        substitutedTex: `${dT} = 0`,
      };
    case 'symmetry':
      return {
        name: 'Thermal symmetry',
        physical: `${station} is a plane of thermal symmetry, drawn as a dashed centerline. The temperature on the other side is a mirror image, so the profile crosses the plane with zero slope and no heat flows across it.`,
        balanceProse: `Symmetry implies no heat flux across the plane: ${qPlain} = 0. The energy statement matches insulation. The physics does not — the other half of the body is a mirror, not an insulator.`,
        balanceTex: [`${qAt} = 0`],
        fourierProse: `The same Fourier step as insulation: ${qPlain} = −k ∂T/∂${axis} = 0 forces ∂T/∂${axis} = 0. The minus sign cancels because the whole flux is zero, not because it was optional.`,
        fourierTex: [`-k${dT} = 0`],
        finalProse: 'Use a zero slope at the symmetry plane. It is the same condition as an adiabatic face, for a different reason.',
        finalTex: [`${dT} = 0`],
        substitutedTex: `${dT} = 0`,
      };
    case 'flux': {
      const into = bc.direction === 'into';
      const positive = low ? into : !into;
      const sign = positive ? '+' : '-';
      const slope = positive ? '-' : '+';
      return {
        name: into ? 'Heat flux into the wall' : 'Heat flux out of the wall',
        physical: into
          ? `A known flux of magnitude $${symbols.q}$ is pushed into the material at the ${where}. Heat crosses the surface in the ${plus} direction, into the body. A surface heater, absorbed irradiation, or a specified load is the usual picture.`
          : `Heat leaves the ${where}, out of the material, with magnitude $${symbols.q}$. Inside the solid the flow is toward ${low ? `−${axis}` : plus}.`,
        balanceProse: low
          ? into
            ? `On this low-coordinate face the ${plus} direction points into the material, so heat entering the body is a positive ${plus} flux: ${qPlain} = +$${symbols.q}$.`
            : `On this low-coordinate face heat leaving the body travels toward −${axis}, so the ${plus} component is negative: ${qPlain} = −$${symbols.q}$.`
          : into
            ? `On this high-coordinate face the ${plus} direction points out of the material. Heat entering the body is therefore a negative ${plus} flux: ${qPlain} = −$${symbols.q}$.`
            : `On this high-coordinate face “out of the material” and ${plus} are the same direction, so ${qPlain} = +$${symbols.q}$.`,
        balanceTex: [`${qAt} = ${sign}${symbols.q}`],
        fourierProse: positive
          ? `Fourier’s law says ${qPlain} = −k ∂T/∂${axis}. A positive (${plus}) flux requires a negative slope. The minus sign stays in the boundary condition. Dropping it would make temperature rise in the direction the heat is flowing.`
          : `The ${plus} component is negative, so −k ∂T/∂${axis} = −$${symbols.q}$ and the slope is positive. The sign flips because the into-wall / out-of-wall direction flipped, not because Fourier’s minus sign was dropped.`,
        fourierTex: [`-k${dT} = ${sign}${symbols.q}`, `${dT} = ${slope}\\dfrac{${symbols.q}}{k}`],
        finalProse: low
          ? into
            ? `Heat entering the ${where} is a positive ${plus} flux, so the slope is negative.`
            : `Heat leaving the ${where} is a negative ${plus} flux.`
          : into
            ? `Heat entering the ${where} is a negative ${plus} flux.`
            : `Heat leaving the ${where} is a positive ${plus} flux.`,
        finalTex: [`-k${dT} = ${sign}${symbols.q}`],
        substitutedTex: `-k${dT} = ${sign}${symbols.q}`,
      };
    }
    case 'convection':
      return {
        name: 'Convection',
        physical: `The ${where} is exposed to a fluid at $${symbols.Tinf}$ with convection coefficient $${symbols.h}$. The fluid heats the wall when it is hotter than the surface and cools the wall when it is colder.`,
        balanceProse: low
          ? `A steady surface stores nothing. Heat conducted in the ${plus} direction just inside the wall equals heat received from the fluid. Newton’s law gives that fluid-side contribution as $${symbols.h}(${symbols.Tinf}-T)$: positive when the fluid is hotter, which is exactly when heat enters the wall and travels in ${plus}.`
          : `Heat flux in the ${plus} direction on this face is heat heading out of the wall into the fluid. Newton’s law writes that loss as $${symbols.h}(T-${symbols.Tinf})$, which is already a ${plus} component.`,
        balanceTex: low
          ? [`${qAt} = ${symbols.h}\\left(${symbols.Tinf}-T\\right)`]
          : [`${qAt} = ${symbols.h}\\left(T-${symbols.Tinf}\\right)`],
        fourierProse: low
          ? `Replace the ${plus} flux with Fourier’s law, ${qPlain} = −k ∂T/∂${axis}. The minus sign is inherited by the boundary condition. The outward normal on this low-coordinate face points in −${axis}. Writing −k ∂T/∂n = h(T_s − T_∞) with that outward normal lands on this same equation.`
          : `On this high-coordinate face ${plus} points out of the wall, so the convection loss and the ${plus} conduction flux are the same direction. Fourier’s law replaces the conduction side: −k ∂T/∂${axis} = ${symbols.h}(T − $${symbols.Tinf}$). The minus in front of k is present on both faces of this axis. What changes is the order inside the parentheses.`,
        fourierTex: low
          ? [`-k${dT} = ${symbols.h}\\left(${symbols.Tinf}-T\\right)`]
          : [`-k${dT}`, `= ${symbols.h}\\left(T-${symbols.Tinf}\\right)`],
        finalProse: 'This is a Robin condition: it ties the slope to the unknown surface temperature.',
        finalTex: low
          ? [`-k${dT} = ${symbols.h}\\left(${symbols.Tinf}-T\\right)`]
          : [`-k${dT}`, `= ${symbols.h}\\left(T-${symbols.Tinf}\\right)`],
        substitutedTex: low
          ? `-k${dT} = ${symbols.h}\\left(${symbols.Tinf}-T\\right)`
          : `-k${dT} = ${symbols.h}\\left(T-${symbols.Tinf}\\right)`,
      };
  }
}

function curvedSide(face: FaceId, bc: BoundaryCondition, coordinate: CoordinateSystem): Translation {
  const axis = face === 'back' || face === 'front' ? '\\phi' : face === 'top' && coordinate === 'spherical' ? '\\theta' : 'z';
  const plain = face === 'back' || face === 'front' ? 'φ' : face === 'top' && coordinate === 'spherical' ? 'θ' : 'z';
  const low = face === 'bottom' || face === 'back';
  const station =
    face === 'bottom' ? 'z = 0' : face === 'top' && coordinate === 'spherical' ? '\\theta = \\Theta' : face === 'top' ? 'z = H' : face === 'back' ? '\\phi = 0' : '\\phi = \\Phi';
  const symbols = faceSymbols(face);
  const q = `\\dot{q}_{${plain === 'φ' ? '\\phi' : plain === 'θ' ? '\\theta' : 'z'}}`;
  const slope = `\\left.\\dfrac{\\partial T}{\\partial ${axis}}\\right|_{${station}}`;
  if (bc.type === 'temperature') {
    return {
      name: 'Specified temperature',
      physical: `This surface is held at a prescribed temperature $${symbols.T}$.`,
      balanceProse: 'A specified temperature is already the boundary condition. The surface energy balance is not needed to write it.',
      balanceTex: [],
      fourierProse: `Fourier’s law is not needed to state the temperature. Once T is known, the flux uses the minus sign: the ${plain} flux is proportional to −∂T/∂${plain}.`,
      fourierTex: [`${q} = -\\dfrac{k}{${axis === 'z' ? '1' : 'r'}} ${slope}`],
      finalProse: 'The mathematical boundary condition is the assigned temperature.',
      finalTex: [`T\\!\\left(${station}\\right) = ${symbols.T}`],
      substitutedTex: `T\\!\\left(${station}\\right) = ${symbols.T}`,
    };
  }
  if (bc.type === 'insulated' || bc.type === 'symmetry') {
    return {
      name: bc.type === 'insulated' ? 'Insulated / adiabatic' : 'Thermal symmetry',
      physical:
        bc.type === 'insulated'
          ? 'This surface is perfectly insulated. No heat crosses it.'
          : 'This surface is a symmetry plane. The temperature mirrors across it, so no heat crosses it.',
      balanceProse: 'A closed surface stores nothing, so the conduction flux through it is zero.',
      balanceTex: [`${q} = 0`],
      fourierProse: `Fourier’s law says the ${plain} flux is proportional to −∂T/∂${plain}. Setting the flux to zero forces the derivative itself to zero. The minus sign multiplies zero.`,
      fourierTex: [`-k ${slope} = 0`],
      finalProse: 'The boundary condition is a zero slope normal to the surface.',
      finalTex: [`${slope} = 0`],
      substitutedTex: `${slope} = 0`,
    };
  }
  if (bc.type === 'flux') {
    const into = bc.direction === 'into';
    const positive = low ? into : !into;
    const sign = positive ? '+' : '-';
    return {
      name: into ? 'Heat flux into the body' : 'Heat flux out of the body',
      physical: into
        ? `Heat enters this surface, heading into the material, with magnitude $${symbols.q}$.`
        : `Heat leaves this surface with magnitude $${symbols.q}$.`,
      balanceProse: low
        ? `On this low-coordinate face the positive ${plain} direction points into the material, so heat entering is a positive ${plain} flux.`
        : `On this high-coordinate face the positive ${plain} direction points out of the material, so heat entering is a negative ${plain} flux.`,
      balanceTex: [`${q} = ${sign}${symbols.q}`],
      fourierProse: `Fourier’s law replaces the flux by a derivative with a minus sign. The into/out choice sets the sign of the ${plain} component. Fourier’s minus sign stays.`,
      fourierTex: [`${q} = ${sign}${symbols.q}`, `${slope} = ${positive ? '-' : '+'}\\dfrac{${symbols.q}}{k}`],
      finalProse: 'The mathematical boundary condition equates the conduction flux to the imposed flux.',
      finalTex: [`${q} = ${sign}${symbols.q}`],
      substitutedTex: `${q} = ${sign}${symbols.q}`,
    };
  }
  return {
    name: 'Convection',
    physical: `Fluid at $${symbols.Tinf}$ exchanges heat with this surface through $${symbols.h}$.`,
    balanceProse: low
      ? `On this low-coordinate face the positive ${plain} direction points into the material, so heat received from the fluid is $${symbols.h}(T_\\infty - T)$.`
      : `On this high-coordinate face the positive ${plain} direction points out of the material, so heat lost to the fluid is $${symbols.h}(T - T_\\infty)$.`,
    balanceTex: low
      ? [`${q} = ${symbols.h}\\left(${symbols.Tinf}-T\\right)`]
      : [`${q} = ${symbols.h}\\left(T-${symbols.Tinf}\\right)`],
    fourierProse: `Replace the ${plain} flux with Fourier’s law. The minus sign in front of k stays. What changes between the two faces is the order of T and the fluid temperature.`,
    fourierTex: low
      ? [`${q} = ${symbols.h}\\left(${symbols.Tinf}-T\\right)`]
      : [`${q} = ${symbols.h}\\left(T-${symbols.Tinf}\\right)`],
    finalProse: 'This Robin condition ties the surface temperature to the fluid temperature.',
    finalTex: low
      ? [`${q} = ${symbols.h}\\left(${symbols.Tinf}-T\\right)`]
      : [`${q} = ${symbols.h}\\left(T-${symbols.Tinf}\\right)`],
    substitutedTex: low
      ? `${q} = ${symbols.h}\\left(${symbols.Tinf}-T\\right)`
      : `${q} = ${symbols.h}\\left(T-${symbols.Tinf}\\right)`,
  };
}
