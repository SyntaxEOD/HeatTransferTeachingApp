import type { BoundaryCondition, Problem } from '../types';
import { specifiedQx } from './solve';

/**
 * Explicit closed forms for the same 1-D steady constant-k problem the
 * linear solver handles. Kept separate so tests can compare the two.
 * The KaTeX strings are the textbook form of those same expressions.
 */

const E = '\\dot{e}_{\\text{gen}}';

export interface Algebra {
  status: 'unique' | 'nonunique' | 'nosolution' | 'invalid';
  C1: number | null;
  C2: number | null;
  c1Tex: string;
  c2Tex: string;
  tTex: string;
  qTex: string;
  residual: number | null;
}

function invalid(message: string): Algebra {
  return {
    status: 'invalid',
    C1: null,
    C2: null,
    c1Tex: message,
    c2Tex: '',
    tTex: '',
    qTex: '',
    residual: null,
  };
}

function leftSlopeTex(bc: BoundaryCondition): { value: number; tex: string; usesK: boolean } | null {
  if (bc.type === 'insulated' || bc.type === 'symmetry') {
    return { value: 0, tex: 'C_1 = 0', usesK: false };
  }
  if (bc.type === 'flux') {
    if (bc.direction === 'into') return { value: -bc.q, tex: `C_1 = -\\dfrac{\\dot{q}_{0}}{k}`, usesK: true };
    return { value: bc.q, tex: `C_1 = \\dfrac{\\dot{q}_{0}}{k}`, usesK: true };
  }
  return null;
}

function rightC1(bc: BoundaryCondition, k: number, e: number, L: number): { C1: number; tex: string } | null {
  const base = (e * L) / k;
  if (bc.type === 'insulated' || bc.type === 'symmetry') {
    return { C1: base, tex: `C_1 = \\dfrac{${E} L}{k}` };
  }
  if (bc.type === 'flux') {
    if (bc.direction === 'out') {
      return { C1: base - bc.q / k, tex: `C_1 = \\dfrac{${E} L - \\dot{q}_{L}}{k}` };
    }
    return { C1: base + bc.q / k, tex: `C_1 = \\dfrac{${E} L + \\dot{q}_{L}}{k}` };
  }
  return null;
}

const GENERAL_T = `T(x) = -\\dfrac{${E}}{2k} x^{2} + C_1 x + C_2`;
const GENERAL_Q = `\\dot{q}_x(x) = ${E}\\, x - k C_1`;

export function algebra(problem: Problem): Algebra {
  const { L, k, eGen: e, left, right } = problem;
  if (!(L > 0) || !(k > 0) || !Number.isFinite(e)) {
    return invalid('L and k must be positive.');
  }
  if (left.type === 'convection' && !(left.h > 0)) return invalid('h₁ must be positive.');
  if (right.type === 'convection' && !(right.h > 0)) return invalid('h₂ must be positive.');
  if (left.type === 'flux' && left.q < 0) return invalid('Flux magnitude must be positive.');
  if (right.type === 'flux' && right.q < 0) return invalid('Flux magnitude must be positive.');

  const qx0 = specifiedQx('left', left);
  const qxL = specifiedQx('right', right);
  if (qx0 !== null && qxL !== null) {
    const residual = qx0 - qxL + e * L;
    const scale = Math.max(1, Math.abs(qx0), Math.abs(qxL), Math.abs(e * L));
    const leftC1 = -qx0 / k;
    const slopeTex = leftSlopeTex(left)?.tex ?? 'C_1 = -\\dfrac{\\dot{q}_x(0)}{k}';
    if (Math.abs(residual) > 1e-8 * scale) {
      return {
        status: 'nosolution',
        C1: null,
        C2: null,
        c1Tex: 'C_1 \\text{ is over-specified}',
        c2Tex: 'C_2 \\text{ is not reached}',
        tTex: '\\text{no steady } T(x)',
        qTex: '',
        residual,
      };
    }
    return {
      status: 'nonunique',
      C1: leftC1,
      C2: null,
      c1Tex: slopeTex,
      c2Tex: 'C_2 \\text{ arbitrary}',
      tTex: `T(x) = -\\dfrac{${E}}{2k} x^{2} + C_1 x + C_2,\\quad C_2 \\text{ arbitrary}`,
      qTex: GENERAL_Q,
      residual,
    };
  }

  // Dirichlet–Dirichlet
  if (left.type === 'temperature' && right.type === 'temperature') {
    const C2 = left.T;
    const C1 = (right.T - left.T) / L + (e * L) / (2 * k);
    const eOn = e !== 0;
    return {
      status: 'unique',
      C1,
      C2,
      c1Tex: eOn ? `C_1 = \\dfrac{T_2 - T_1}{L} + \\dfrac{${E} L}{2k}` : 'C_1 = \\dfrac{T_2 - T_1}{L}',
      c2Tex: 'C_2 = T_1',
      tTex: eOn
        ? `T(x) = T_1 + \\dfrac{T_2 - T_1}{L} x + \\dfrac{${E}}{2k} x (L - x)`
        : 'T(x) = T_1 + \\dfrac{T_2 - T_1}{L} x',
      qTex: eOn
        ? `\\dot{q}_x(x) = \\dfrac{k(T_1 - T_2)}{L} + ${E}\\left(x - \\dfrac{L}{2}\\right)`
        : '\\dot{q}_x(x) = \\dfrac{k(T_1 - T_2)}{L}',
      residual: null,
    };
  }

  // Neumann left, Dirichlet right
  if (qx0 !== null && right.type === 'temperature') {
    const C1 = -qx0 / k;
    const C2 = right.T + (e / (2 * k)) * L * L - C1 * L;
    const insulated = left.type === 'insulated' || left.type === 'symmetry';
    return {
      status: 'unique',
      C1,
      C2,
      c1Tex: leftSlopeTex(left)?.tex ?? 'C_1 = -\\dot{q}_x(0)/k',
      c2Tex: insulated ? `C_2 = T_2 + \\dfrac{${E} L^{2}}{2k}` : `C_2 = T_2 + \\dfrac{${E} L^{2}}{2k} - C_1 L`,
      tTex: insulated
        ? `T(x) = T_2 + \\dfrac{${E}}{2k}\\left(L^{2} - x^{2}\\right)`
        : GENERAL_T,
      qTex: insulated ? `\\dot{q}_x(x) = ${E}\\, x` : GENERAL_Q,
      residual: null,
    };
  }

  // Dirichlet left, Neumann right
  if (left.type === 'temperature' && qxL !== null) {
    const fromRight = rightC1(right, k, e, L)!;
    const C1 = fromRight.C1;
    const C2 = left.T;
    const insulated = right.type === 'insulated' || right.type === 'symmetry';
    return {
      status: 'unique',
      C1,
      C2,
      c1Tex: fromRight.tex,
      c2Tex: 'C_2 = T_1',
      tTex: insulated
        ? `T(x) = T_1 + \\dfrac{${E} L}{k} x - \\dfrac{${E}}{2k} x^{2}`
        : GENERAL_T,
      qTex: insulated ? `\\dot{q}_x(x) = ${E}(x - L)` : GENERAL_Q,
      residual: null,
    };
  }

  // Neumann left, Robin right — the default preset when the left face is adiabatic
  if (qx0 !== null && right.type === 'convection') {
    const C1 = -qx0 / k;
    const h2 = right.h;
    const tinf = right.Tinf;
    const C2 = tinf + (e * L) / h2 + (e * L * L) / (2 * k) - (k / h2 + L) * C1;
    const insulated = left.type === 'insulated' || left.type === 'symmetry';
    return {
      status: 'unique',
      C1,
      C2,
      c1Tex: leftSlopeTex(left)?.tex ?? 'C_1 = -\\dot{q}_x(0)/k',
      c2Tex: insulated
        ? `C_2 = T_{\\infty 2} + \\dfrac{${E} L}{h_2} + \\dfrac{${E} L^{2}}{2k}`
        : `C_2 = T_{\\infty 2} + \\dfrac{${E} L}{h_2} + \\dfrac{${E} L^{2}}{2k} - \\left(\\dfrac{k}{h_2} + L\\right) C_1`,
      tTex: insulated
        ? `T(x) = T_{\\infty 2} + \\dfrac{${E} L}{h_2} + \\dfrac{${E}}{2k}\\left(L^{2} - x^{2}\\right)`
        : GENERAL_T,
      qTex: insulated ? `\\dot{q}_x(x) = ${E}\\, x` : GENERAL_Q,
      residual: null,
    };
  }

  // Robin left, Neumann right
  if (left.type === 'convection' && qxL !== null) {
    const fromRight = rightC1(right, k, e, L)!;
    const C1 = fromRight.C1;
    const C2 = left.Tinf + (k / left.h) * C1;
    const insulated = right.type === 'insulated' || right.type === 'symmetry';
    return {
      status: 'unique',
      C1,
      C2,
      c1Tex: fromRight.tex,
      c2Tex: 'C_2 = T_{\\infty 1} + \\dfrac{k}{h_1} C_1',
      tTex: insulated
        ? `T(x) = T_{\\infty 1} + \\dfrac{${E} L}{h_1} + \\dfrac{${E} L}{k} x - \\dfrac{${E}}{2k} x^{2}`
        : GENERAL_T,
      qTex: insulated ? `\\dot{q}_x(x) = ${E}(x - L)` : GENERAL_Q,
      residual: null,
    };
  }

  // Dirichlet left, Robin right
  if (left.type === 'temperature' && right.type === 'convection') {
    const h2 = right.h;
    const numerator = e * L + (h2 * e * L * L) / (2 * k) + h2 * (right.Tinf - left.T);
    const C1 = numerator / (k + h2 * L);
    const C2 = left.T;
    return {
      status: 'unique',
      C1,
      C2,
      c1Tex: `C_1 = \\dfrac{${E} L + \\dfrac{h_2 ${E} L^{2}}{2k} + h_2\\left(T_{\\infty 2} - T_1\\right)}{k + h_2 L}`,
      c2Tex: 'C_2 = T_1',
      tTex: GENERAL_T,
      qTex: GENERAL_Q,
      residual: null,
    };
  }

  // Robin left, Dirichlet right
  if (left.type === 'convection' && right.type === 'temperature') {
    const h1 = left.h;
    const C1 = (h1 * (right.T - left.Tinf + (e * L * L) / (2 * k))) / (k + h1 * L);
    const C2 = left.Tinf + (k / h1) * C1;
    return {
      status: 'unique',
      C1,
      C2,
      c1Tex: `C_1 = \\dfrac{h_1\\left(T_2 - T_{\\infty 1} + \\dfrac{${E} L^{2}}{2k}\\right)}{k + h_1 L}`,
      c2Tex: 'C_2 = T_{\\infty 1} + \\dfrac{k}{h_1} C_1',
      tTex: GENERAL_T,
      qTex: GENERAL_Q,
      residual: null,
    };
  }

  // Robin–Robin
  if (left.type === 'convection' && right.type === 'convection') {
    const h1 = left.h;
    const h2 = right.h;
    const denom = k * (h1 + h2) + h1 * h2 * L;
    const bracket = e * L + (h2 * e * L * L) / (2 * k) + h2 * (right.Tinf - left.Tinf);
    const C1 = (h1 * bracket) / denom;
    const C2 = left.Tinf + (k / h1) * C1;
    return {
      status: 'unique',
      C1,
      C2,
      c1Tex: `C_1 = \\dfrac{h_1\\left[${E} L + \\dfrac{h_2 ${E} L^{2}}{2k} + h_2\\left(T_{\\infty 2} - T_{\\infty 1}\\right)\\right]}{k(h_1 + h_2) + h_1 h_2 L}`,
      c2Tex: 'C_2 = T_{\\infty 1} + \\dfrac{k}{h_1} C_1',
      tTex: GENERAL_T,
      qTex: GENERAL_Q,
      residual: null,
    };
  }

  return invalid('This pair of boundary conditions is not classified.');
}
