import type { Assumptions, Axis, CoordinateSystem } from '../types';
import { activeAxes, axesFor, spatialAxes } from './assumptions';

export type TermColor = 'x' | 'y' | 'z' | 'gen' | 'time';

export interface EquationTerm {
  id: string;
  /** Math content, without the leading + or =. */
  tex: string;
  /** Joiner drawn before this term. Empty for the first term. */
  joiner: '' | '+' | '-' | '=';
  color: TermColor;
  dropped: boolean;
  title: string;
  reason: string;
}

const E = '\\dot{e}_{\\text{gen}}';

function colorOf(axis: Axis): TermColor {
  if (axis === 'x' || axis === 'r') return 'x';
  if (axis === 'y' || axis === 'phi') return 'y';
  return 'z';
}

function axisName(axis: Axis): string {
  if (axis === 'phi') return 'φ';
  if (axis === 'theta') return 'θ';
  return axis;
}

function ordinary(assumptions: Assumptions, axis: Axis, on: boolean): boolean {
  const primary = axesFor(assumptions.coordinate, '1D')[0];
  return on && assumptions.steady && assumptions.dimension === '1D' && axis === primary;
}

function opOf(assumptions: Assumptions, axis: Axis, on: boolean): string {
  return ordinary(assumptions, axis, on) ? 'd' : '\\partial';
}

function conductionTex(assumptions: Assumptions, axis: Axis, on: boolean): string {
  const op = opOf(assumptions, axis, on);
  const coordinate = assumptions.coordinate;
  if (coordinate === 'cartesian' || axis === 'x' || axis === 'y' || axis === 'z') {
    if (axis === 'x' || axis === 'y' || axis === 'z') {
      if (assumptions.constantK) return `\\dfrac{${op}^{2} T}{${op} ${axis}^{2}}`;
      return `\\dfrac{${op}}{${op} ${axis}}\\left(k\\dfrac{${op} T}{${op} ${axis}}\\right)`;
    }
  }
  const d = op === 'd' ? 'd' : '\\partial';
  const g = op === 'd' ? '' : ' ';
  if (coordinate === 'cylindrical') {
    if (axis === 'r') {
      return assumptions.constantK
        ? `\\dfrac{1}{r}\\dfrac{${d}}{${d}${g}r}\\left(r\\dfrac{${d}${g}T}{${d}${g}r}\\right)`
        : `\\dfrac{1}{r}\\dfrac{${d}}{${d}${g}r}\\left(kr\\dfrac{${d}${g}T}{${d}${g}r}\\right)`;
    }
    if (axis === 'phi') {
      return assumptions.constantK
        ? `\\dfrac{1}{r^{2}}\\dfrac{${d}^{2}${g}T}{${d}${g}\\phi^{2}}`
        : `\\dfrac{1}{r^{2}}\\dfrac{${d}}{${d}${g}\\phi}\\left(k\\dfrac{${d}${g}T}{${d}${g}\\phi}\\right)`;
    }
    if (assumptions.constantK) return `\\dfrac{${d}^{2}${g}T}{${d}${g}z^{2}}`;
    return `\\dfrac{${d}}{${d}${g}z}\\left(k\\dfrac{${d}${g}T}{${d}${g}z}\\right)`;
  }
  if (axis === 'r') {
    return assumptions.constantK
      ? `\\dfrac{1}{r^{2}}\\dfrac{${d}}{${d}${g}r}\\left(r^{2}\\dfrac{${d}${g}T}{${d}${g}r}\\right)`
      : `\\dfrac{1}{r^{2}}\\dfrac{${d}}{${d}${g}r}\\left(kr^{2}\\dfrac{${d}${g}T}{${d}${g}r}\\right)`;
  }
  if (axis === 'phi') {
    return assumptions.constantK
      ? `\\dfrac{1}{r^{2}\\sin^{2}\\theta}\\dfrac{${d}^{2}${g}T}{${d}${g}\\phi^{2}}`
      : `\\dfrac{1}{r^{2}\\sin^{2}\\theta}\\dfrac{${d}}{${d}${g}\\phi}\\left(k\\dfrac{${d}${g}T}{${d}${g}\\phi}\\right)`;
  }
  return assumptions.constantK
    ? `\\dfrac{1}{r^{2}\\sin\\theta}\\dfrac{${d}}{${d}${g}\\theta}\\left(\\sin\\theta\\dfrac{${d}${g}T}{${d}${g}\\theta}\\right)`
    : `\\dfrac{1}{r^{2}\\sin\\theta}\\dfrac{${d}}{${d}${g}\\theta}\\left(k\\sin\\theta\\dfrac{${d}${g}T}{${d}${g}\\theta}\\right)`;
}

function spatialReason(axis: Axis, on: boolean, assumptions: Assumptions): { title: string; reason: string } {
  const coord = axisName(axis);
  if (on) {
    return {
      title: `Conduction in ${coord} stays`,
      reason: assumptions.constantK
        ? `Heat is allowed to move along ${coord}, and k is constant, so this term is the constant-k conduction operator in that direction. The +${coord} / −${coord} chips only draw the arrow. Positive heat flux still points toward +${coord}, which requires a negative temperature derivative because of Fourier’s minus sign.`
        : `Heat is allowed to move along ${coord} and k may vary, so the term keeps Çengel’s divergence form. The arrow chips set the picture, not the algebra.`,
    };
  }
  const allowed = axesFor(assumptions.coordinate, assumptions.dimension);
  if (!allowed.includes(axis)) {
    return {
      title: `No ${coord} variation in this dimension`,
      reason: `A ${assumptions.dimension} model in these coordinates takes temperature to be uniform along ${coord}. The derivative in that direction is zero, and the term drops. Raise the dimension if ${coord} should stay.`,
    };
  }
  return {
    title: `No ${coord}-direction selected`,
    reason: `Neither +${coord} nor −${coord} is turned on, so conduction along ${coord} is left out. Turn one of those arrows on to put the term back.`,
  };
}

function genReason(assumptions: Assumptions, on: boolean): string {
  if (!on) {
    return 'Nothing inside the body releases heat, so ė_gen = 0. Electric heating, nuclear generation, and similar sources are absent, and the term drops.';
  }
  return assumptions.constantK
    ? 'Heat is released uniformly inside the volume. After dividing the equation by k it appears as ė_gen/k.'
    : 'Heat is released inside the volume, so ė_gen stays on the left side with units W/m³.';
}

export function differentialTerms(assumptions: Assumptions): EquationTerm[] {
  const axes = activeAxes(assumptions);
  const spatial = spatialAxes(assumptions.coordinate);
  const terms: EquationTerm[] = spatial.map((axis, index) => {
    const on = axes[axis];
    const reason = spatialReason(axis, on, assumptions);
    return {
      id: axis,
      tex: conductionTex(assumptions, axis, on),
      joiner: index === 0 ? '' : '+',
      color: colorOf(axis),
      dropped: !on,
      title: reason.title,
      reason: reason.reason,
    };
  });

  const genOn = assumptions.generation;
  const timeOn = !assumptions.steady;
  terms.push({
    id: 'gen',
    tex: assumptions.constantK ? `\\dfrac{${E}}{k}` : E,
    joiner: '+',
    color: 'gen',
    dropped: !genOn,
    title: genOn ? 'Generation stays' : 'No internal generation',
    reason: genReason(assumptions, genOn),
  });
  terms.push({
    id: 'time',
    tex: assumptions.constantK ? '\\dfrac{1}{\\alpha}\\dfrac{\\partial T}{\\partial t}' : '\\rho c \\dfrac{\\partial T}{\\partial t}',
    joiner: '=',
    color: 'time',
    dropped: !timeOn,
    title: timeOn ? 'Thermal storage stays' : 'Steady state removes storage',
    reason: timeOn
      ? assumptions.constantK
        ? 'Temperature is still changing. The right-hand side is (1/α) ∂T/∂t, with α = k/(ρc). Heat that is not conducted away or generated is stored as a rise in temperature.'
        : 'Temperature is still changing, so energy accumulates at the rate ρc ∂T/∂t. That is Ė_st per unit volume.'
      : 'Steady means the temperature at each point has stopped changing, so ∂T/∂t = 0. The storage term drops, and with it α disappears from the constant-k form.',
  });
  return terms;
}

function shellVolume(coordinate: CoordinateSystem, multi: boolean): { gen: string; time: string; prose: string } {
  if (!multi && coordinate === 'cylindrical') {
    return {
      gen: `${E}\\, 2\\pi r L \\Delta r`,
      time: '\\rho c\\, 2\\pi r L \\Delta r \\dfrac{\\partial T}{\\partial t}',
      prose: 'For a thin cylindrical shell the volume is 2π r L Δr.',
    };
  }
  if (!multi && coordinate === 'spherical') {
    return {
      gen: `${E}\\, 4\\pi r^{2} \\Delta r`,
      time: '\\rho c\\, 4\\pi r^{2} \\Delta r \\dfrac{\\partial T}{\\partial t}',
      prose: 'For a thin spherical shell the volume is 4π r² Δr.',
    };
  }
  if (!multi) {
    return {
      gen: `${E} A \\Delta x`,
      time: '\\rho c A \\Delta x \\dfrac{\\partial T}{\\partial t}',
      prose: 'For a 1-D slice the volume is A Δx.',
    };
  }
  return {
    gen: `${E}\\,\\Delta V`,
    time: '\\rho c \\,\\Delta V \\dfrac{\\partial T}{\\partial t}',
    prose: 'In more than one direction the generation and storage terms use the full element volume ΔV.',
  };
}

export function controlVolumeTerms(assumptions: Assumptions): EquationTerm[] {
  const axes = activeAxes(assumptions);
  const spatial = spatialAxes(assumptions.coordinate);
  const activeCount = spatial.filter((axis) => axes[axis]).length;
  const multi = assumptions.dimension !== '1D' || activeCount > 1;
  const shell = shellVolume(assumptions.coordinate, multi);
  const terms: EquationTerm[] = [];
  spatial.forEach((axis, index) => {
    const on = axes[axis];
    const reason = spatialReason(axis, on, assumptions);
    const symbol = axis === 'phi' ? '\\phi' : axis === 'theta' ? '\\theta' : axis;
    terms.push({
      id: `${axis}-in`,
      tex: `\\dot{Q}_{${symbol}}`,
      joiner: index === 0 ? '' : '+',
      color: colorOf(axis),
      dropped: !on,
      title: on ? `Inflow along ${axisName(axis)}` : reason.title,
      reason: on
        ? `Heat enters across the face at lower ${axisName(axis)}. This is part of Ė_in. Fourier’s law later replaces it with a conductivity times the inward temperature slope.`
        : reason.reason,
    });
    terms.push({
      id: `${axis}-out`,
      tex: `\\dot{Q}_{${symbol}+\\Delta ${symbol}}`,
      joiner: '-',
      color: colorOf(axis),
      dropped: !on,
      title: on ? `Outflow along ${axisName(axis)}` : reason.title,
      reason: on
        ? `Heat leaves across the face a step Δ${axisName(axis)} farther along. A Taylor expansion writes this as the inflow plus the derivative times that step.`
        : reason.reason,
    });
  });
  terms.push({
    id: 'gen',
    tex: shell.gen,
    joiner: '+',
    color: 'gen',
    dropped: !assumptions.generation,
    title: assumptions.generation ? 'Generation in the element' : 'No internal generation',
    reason: assumptions.generation
      ? `Ė_gen = ė_gen × volume. ${shell.prose}`
      : 'No energy is released inside the element, so Ė_gen = 0 and the generation term drops out of Ė_in − Ė_out + Ė_gen = Ė_st.',
  });
  terms.push({
    id: 'time',
    tex: shell.time,
    joiner: '=',
    color: 'time',
    dropped: assumptions.steady,
    title: assumptions.steady ? 'Steady state removes storage' : 'Energy storage',
    reason: assumptions.steady
      ? 'Ė_st is the rate of increase of stored energy. Steady state means ∂T/∂t = 0, so the right-hand side is zero.'
      : `The stored energy changes at ρc (volume) ∂T/∂t. ${shell.prose}`,
  });
  return terms;
}

export interface ReductionStep {
  title: string;
  prose: string;
  tex: string;
}

function radialReduction(assumptions: Assumptions): ReductionStep[] {
  const cylinder = assumptions.coordinate === 'cylindrical';
  const gen = assumptions.generation;
  const steady = assumptions.steady;
  const area = cylinder ? '2\\pi r L' : '4\\pi r^{2}';
  const volume = cylinder ? '2\\pi r L \\Delta r' : '4\\pi r^{2} \\Delta r';
  const balance = `\\dot{Q}_{r}-\\dot{Q}_{r+\\Delta r}${gen ? `+${E}\\,${volume}` : ''}`;
  const storage = steady ? '0' : `\\rho c\\,${volume}\\dfrac{\\partial T}{\\partial t}`;
  const dividedLeft = cylinder
    ? `-\\dfrac{1}{2\\pi r L}\\dfrac{\\partial \\dot{Q}_{r}}{\\partial r}${gen ? `+${E}` : ''}`
    : `-\\dfrac{1}{4\\pi r^{2}}\\dfrac{\\partial \\dot{Q}_{r}}{\\partial r}${gen ? `+${E}` : ''}`;
  const dividedRight = steady ? '0' : '\\rho c \\dfrac{\\partial T}{\\partial t}';
  return [
    {
      title: 'Shell balance',
      prose: cylinder
        ? 'Take a thin cylindrical shell of radius r, thickness Δr, and length L. Its volume is 2π r L Δr. Çengel’s statement Ė_in − Ė_out + Ė_gen = Ė_st is written on that shell.'
        : 'Take a thin spherical shell of radius r and thickness Δr. Its volume is 4π r² Δr. Çengel’s statement Ė_in − Ė_out + Ė_gen = Ė_st is written on that shell.',
      tex: `${balance} = ${storage}`,
    },
    {
      title: 'Taylor expansion',
      prose: 'The heat rate leaving at r + Δr is the rate entering at r plus the change across the shell. Higher-order terms vanish as Δr → 0.',
      tex: '\\dot{Q}_{r+\\Delta r} = \\dot{Q}_{r} + \\dfrac{\\partial \\dot{Q}_{r}}{\\partial r}\\Delta r',
    },
    {
      title: 'Divide by the shell volume',
      prose: cylinder
        ? 'Substitute the expansion and divide by 2π r L Δr. One factor of Δr cancels, and the remaining 2π r L is the cylindrical area.'
        : 'Substitute the expansion and divide by 4π r² Δr. One factor of Δr cancels, and the remaining 4π r² is the spherical area.',
      tex: `${dividedLeft} = ${dividedRight}`,
    },
    {
      title: 'Fourier’s law',
      prose: cylinder
        ? 'On the cylindrical surface, Q̇_r = −k (2π r L) ∂T/∂r. Positive Q̇_r points in the +r direction, outward. The minus sign is required: that rate is positive only when temperature falls as r increases.'
        : 'On the spherical surface, Q̇_r = −k (4π r²) ∂T/∂r. Positive Q̇_r points outward. The minus sign is required by Fourier’s law.',
      tex: `\\dot{Q}_{r} = -k (${area}) \\dfrac{\\partial T}{\\partial r}`,
    },
    {
      title: 'Differential equation',
      prose: assumptions.constantK
        ? 'Substitute Fourier’s law, cancel the constant area factors, and divide by k. The result is Çengel’s constant-k radial equation. α = k/(ρc) multiplies the storage term and drops out in steady state.'
        : 'k stays inside the derivative when it can vary with temperature or position.',
      tex: reducedTex(assumptions),
    },
  ];
}

export function reductionSteps(assumptions: Assumptions): ReductionStep[] {
  const radial1D =
    assumptions.coordinate !== 'cartesian' &&
    assumptions.dimension === '1D' &&
    activeAxes(assumptions).r;
  if (radial1D) return radialReduction(assumptions);

  const axes = activeAxes(assumptions);
  const multi = assumptions.coordinate !== 'cartesian' || axes.y || axes.z || assumptions.dimension !== '1D';
  const gen = assumptions.generation;
  const steady = assumptions.steady;
  const balance = multi
    ? [
        axes.x || axes.r ? '\\dot{Q}_{x}-\\dot{Q}_{x+\\Delta x}' : null,
        axes.y || axes.phi ? '\\dot{Q}_{y}-\\dot{Q}_{y+\\Delta y}' : null,
        axes.z || axes.theta ? '\\dot{Q}_{z}-\\dot{Q}_{z+\\Delta z}' : null,
        gen ? `${E}\\,\\Delta V` : null,
      ]
        .filter(Boolean)
        .join('+') || '0'
    : `\\dot{Q}_{x}-\\dot{Q}_{x+\\Delta x}${gen ? `+${E} A\\Delta x` : ''}`;
  const storage = steady ? '0' : multi ? '\\rho c\\,\\Delta V\\dfrac{\\partial T}{\\partial t}' : '\\rho c A\\Delta x\\dfrac{\\partial T}{\\partial t}';
  const afterTaylor = multi
    ? [
        axes.x || axes.r ? '-\\dfrac{\\partial \\dot{Q}_{x}}{\\partial x}\\Delta x' : null,
        axes.y || axes.phi ? '-\\dfrac{\\partial \\dot{Q}_{y}}{\\partial y}\\Delta y' : null,
        axes.z || axes.theta ? '-\\dfrac{\\partial \\dot{Q}_{z}}{\\partial z}\\Delta z' : null,
        gen ? `${E}\\,\\Delta V` : null,
      ]
        .filter(Boolean)
        .join('+') || '0'
    : `-\\dfrac{\\partial \\dot{Q}_{x}}{\\partial x}\\Delta x${gen ? `+${E} A\\Delta x` : ''}`;

  return [
    {
      title: 'Element balance',
      prose: 'On a differential element, Çengel’s statement Ė_in − Ė_out + Ė_gen = Ė_st is written with the conduction rates crossing each face. Dropped assumptions are already omitted here.',
      tex: `${balance} = ${storage}`,
    },
    {
      title: 'Taylor expansion',
      prose: 'The outflow at the downstream face is the inflow plus the change across the element. Higher-order terms vanish as the element shrinks.',
      tex: '\\dot{Q}_{x+\\Delta x} = \\dot{Q}_{x} + \\dfrac{\\partial \\dot{Q}_{x}}{\\partial x}\\Delta x',
    },
    {
      title: 'Substitute, then divide by the volume',
      prose: multi
        ? 'Subtracting each inflow leaves minus the derivative of that Q̇. Divide by the element volume.'
        : 'Substitute the expansion, cancel Q̇_x, and divide through by the volume A Δx. The Δx in the derivative term cancels.',
      tex: `${afterTaylor} = ${storage}`,
    },
    {
      title: 'Fourier’s law',
      prose: 'Replace each conduction rate with Fourier’s law. The minus sign is required: Q̇_x = −kA ∂T/∂x is positive only when temperature falls in the +x direction. Two minuses (the balance and Fourier) produce a plus in front of the conduction term.',
      tex: '\\dot{Q}_{x} = -k A \\dfrac{\\partial T}{\\partial x}',
    },
    {
      title: 'Differential equation',
      prose: assumptions.constantK
        ? 'With k constant it factors out of the derivatives. Dividing by k produces the α form, α = k/(ρc).'
        : 'k stays inside the derivative when it can vary with temperature or position.',
      tex: reducedTex(assumptions),
    },
  ];
}

export function reducedTex(assumptions: Assumptions): string {
  const parts = differentialTerms(assumptions)
    .filter((term) => term.id !== 'time' && !term.dropped)
    .map((term) => term.tex);
  const lhs = parts.join('+') || '0';
  if (assumptions.steady) return `${lhs} = 0`;
  const time = differentialTerms(assumptions).find((term) => term.id === 'time');
  return `${lhs} = ${time?.tex ?? '0'}`;
}

export function formNote(assumptions: Assumptions): string {
  if (assumptions.coordinate === 'cylindrical') {
    return assumptions.constantK
      ? 'Constant-k cylindrical form, Çengel Ch. 2. α = k/(ρc). In steady state the right-hand side is zero, so α drops out.'
      : 'Variable-k cylindrical form. Conductivity stays inside each derivative: (1/r) ∂/∂r (k r ∂T/∂r) + (1/r²) ∂/∂φ (k ∂T/∂φ) + ∂/∂z (k ∂T/∂z) + ė_gen = ρc ∂T/∂t.';
  }
  if (assumptions.coordinate === 'spherical') {
    return assumptions.constantK
      ? 'Constant-k spherical form, Çengel Ch. 2. α = k/(ρc). In steady state the right-hand side is zero, so α drops out.'
      : 'Variable-k spherical form. Conductivity stays inside each derivative, including the sin θ factor on the θ term.';
  }
  if (assumptions.constantK) {
    return 'Constant-k form. α = k/(ρc). In steady state the right-hand side is zero, so α drops out of the problem even though the definition still stands.';
  }
  return 'Variable-k form. Conductivity stays inside each derivative, and the equation is not divided by k.';
}

export function fourierLine(assumptions: Assumptions): { math: string; note: string } {
  if (assumptions.coordinate === 'cartesian') {
    return {
      math: '\\dot{Q}_x = -k A \\dfrac{\\partial T}{\\partial x}',
      note: 'Fourier’s law. Positive Q̇_x points toward +x, so it needs a negative temperature slope.',
    };
  }
  return {
    math: '\\dot{q}_r = -k \\dfrac{\\partial T}{\\partial r}',
    note: 'Fourier’s law in the radial direction. Positive q̇_r points toward +r, outward from the center.',
  };
}
