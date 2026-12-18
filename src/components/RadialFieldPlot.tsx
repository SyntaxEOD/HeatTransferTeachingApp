import { useMemo } from 'react';
import type { Problem } from '../types';
import { formatPlain } from '../physics/format';
import type { RadialSolution } from '../physics/radialCommon';
import { bcOf, cylinderLength, phiSpan, radii, thetaSpan } from '../physics/radialCommon';

interface RadialFieldPlotProps {
  problem: Problem;
  solution: RadialSolution;
  integrable: boolean;
  reason: string;
  nTerms: number;
  slice: number;
  referenceC2: number;
  onTerms: (value: number) => void;
  onSlice: (value: number) => void;
  onReferenceC2: (value: number) => void;
}

const GRID_U = 42;
const GRID_V = 28;

function heatColor(t: number, lo: number, hi: number): string {
  const u = hi <= lo ? 0.5 : Math.min(1, Math.max(0, (t - lo) / (hi - lo)));
  const stops = [
    [36, 78, 122],
    [46, 140, 132],
    [232, 196, 112],
    [196, 69, 18],
  ];
  const scaled = u * (stops.length - 1);
  const index = Math.min(stops.length - 2, Math.floor(scaled));
  const local = scaled - index;
  const rgb = stops[index].map((channel, i) => Math.round(channel + (stops[index + 1][i] - channel) * local));
  return `rgb(${rgb.join(',')})`;
}

function specified(problem: Problem, face: 'left' | 'right' | 'bottom' | 'top' | 'back' | 'front'): number | null {
  const bc = bcOf(problem, face);
  return bc.type === 'temperature' ? bc.T : null;
}

/** Draw the assigned surface temperature, and the average where two assigned temperatures disagree. */
function displayT(problem: Problem, solution: RadialSolution, r: number, a: number, b: number): number {
  const { r1, r2, solid } = radii(problem);
  const onOuter = Math.abs(r - r2) <= 1e-9;
  const onInner = !solid && Math.abs(r - r1) <= 1e-9;
  let radial = onOuter ? specified(problem, 'right') : onInner ? specified(problem, 'left') : null;
  if (onOuter && radial !== null && problem.coordinate === 'spherical') {
    const theta = a;
    const phi = b;
    radial =
      radial +
      (problem.polarAmp ?? 0) * Math.cos(theta) +
      (problem.azimuthAmp ?? 0) * Math.sin(theta) * Math.cos(phi);
  }
  let other: number | null = null;
  if (solution.layout === 'rz' || solution.layout === 'rphiz') {
    const H = cylinderLength(problem);
    if (Math.abs(a) <= 1e-9 && solution.layout === 'rz') other = specified(problem, 'bottom');
    if (Math.abs(a - H) <= 1e-9 && solution.layout === 'rz') other = specified(problem, 'top');
    if (solution.layout === 'rphiz') {
      if (Math.abs(b) <= 1e-9) other = specified(problem, 'bottom');
      if (Math.abs(b - H) <= 1e-9) other = specified(problem, 'top');
    }
  } else if (solution.layout === 'rphi') {
    if (Math.abs(a) <= 1e-9) other = specified(problem, 'back');
    if (Math.abs(a - phiSpan(problem)) <= 1e-9) other = specified(problem, 'front');
  } else if (Math.abs(a - thetaSpan(problem)) <= 1e-9) {
    other = specified(problem, 'top');
  }
  if (radial !== null && other !== null) return 0.5 * (radial + other);
  if (radial !== null) return radial;
  if (other !== null) return other;
  return solution.field!.T(r, a, b);
}

function sample(problem: Problem, solution: RadialSolution, slice: number) {
  if (!solution.field) return null;
  const { r1, r2, solid } = radii(problem);
  const rStart = solid ? 0 : r1;
  const layout = solution.layout;
  const values: number[][] = [];
  let lo = Infinity;
  let hi = -Infinity;
  for (let j = 0; j <= GRID_V; j++) {
    const row: number[] = [];
    for (let i = 0; i <= GRID_U; i++) {
      const r = rStart + ((r2 - rStart) * i) / GRID_U;
      let T = 0;
      if (layout === 'rz') {
        const z = (cylinderLength(problem) * j) / GRID_V;
        T = displayT(problem, solution, r, z, 0);
      } else if (layout === 'rphi') {
        const phi = (phiSpan(problem) * j) / GRID_V;
        T = displayT(problem, solution, r, phi, 0);
      } else if (layout === 'rphiz') {
        const z = (cylinderLength(problem) * j) / GRID_V;
        T = displayT(problem, solution, r, slice, z);
      } else if (layout === 'rtheta') {
        const theta = (thetaSpan(problem) * j) / GRID_V;
        T = displayT(problem, solution, r, theta, 0);
      } else {
        const theta = (thetaSpan(problem) * j) / GRID_V;
        T = displayT(problem, solution, r, theta, slice);
      }
      row.push(T);
      if (T < lo) lo = T;
      if (T > hi) hi = T;
    }
    values.push(row);
  }
  if (hi - lo < 1e-6) {
    lo -= 1;
    hi += 1;
  }
  return { values, lo, hi };
}

export function RadialFieldPlot({
  problem,
  solution,
  integrable,
  reason,
  nTerms,
  slice,
  referenceC2,
  onTerms,
  onSlice,
  onReferenceC2,
}: RadialFieldPlotProps) {
  const plot = useMemo(() => sample(problem, solution, slice), [problem, solution, slice]);
  const width = 520;
  const height = 300;
  const title =
    solution.layout === 'rz'
      ? 'T(r, z)'
      : solution.layout === 'rphi'
        ? 'T(r, φ)'
        : solution.layout === 'rphiz'
          ? 'T(r, φ, z)'
          : solution.layout === 'rtheta'
            ? 'T(r, θ)'
            : 'T(r, θ, φ)';

  return (
    <section className="card plot-card">
      <header className="card-head">
        <p className="kicker">Result</p>
        <h2>Temperature field</h2>
        <p className="lede">
          {title} on a radial section. Color is temperature. The horizontal axis is r and the vertical axis is the second coordinate of this view.
        </p>
      </header>
      {!integrable && <p className="banner note">{reason}</p>}
      {integrable && solution.status !== 'unique' && <p className={solution.status === 'nonunique' ? 'banner warn' : 'banner bad'}>{solution.message}</p>}
      {integrable && solution.status === 'unique' && <p className="banner note">{solution.message}</p>}
      {plot && (
        <div className="contour-wrap">
          <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${title} contours`}>
            {plot.values.slice(0, GRID_V).map((row, j) =>
              row.slice(0, GRID_U).map((value, i) => {
                const next = plot.values[j][i + 1];
                const up = plot.values[j + 1][i];
                const mid = 0.25 * (value + next + up + plot.values[j + 1][i + 1]);
                return (
                  <rect
                    key={`${i}-${j}`}
                    x={(i / GRID_U) * width}
                    y={height - ((j + 1) / GRID_V) * height}
                    width={width / GRID_U + 0.4}
                    height={height / GRID_V + 0.4}
                    fill={heatColor(mid, plot.lo, plot.hi)}
                  />
                );
              }),
            )}
            <rect x="0.5" y="0.5" width={width - 1} height={height - 1} fill="none" stroke="#2a241f" strokeWidth="2" />
          </svg>
          <div className="contour-scale">
            <span>{formatPlain(plot.hi, 1)} °C</span>
            <i />
            <span>{formatPlain(plot.lo, 1)} °C</span>
          </div>
        </div>
      )}
      {solution.balance && (
        <p className="caption balance-note">
          {solution.balance.note} Residual {solution.balance.readout}.
        </p>
      )}
      <div className="field-controls">
        <label className="reference">
          <span>Series terms</span>
          <input type="range" min={1} max={60} step={1} value={nTerms} onChange={(event) => onTerms(Number(event.target.value))} />
          <strong>{nTerms}</strong>
        </label>
        {(solution.layout === 'rphiz' || solution.layout === 'rthetaphi') && (
          <label className="reference">
            <span>{solution.layout === 'rphiz' ? 'Slice angle φ' : 'Slice angle φ'}</span>
            <input
              type="range"
              min={0}
              max={phiSpan(problem)}
              step={phiSpan(problem) / 100}
              value={Math.min(phiSpan(problem), Math.max(0, slice))}
              onChange={(event) => onSlice(Number(event.target.value))}
            />
            <strong>{formatPlain(slice, 2)} rad</strong>
          </label>
        )}
        {solution.status === 'nonunique' && (
          <label className="reference">
            <span>Reference temperature</span>
            <input type="range" min={-20} max={400} step={1} value={referenceC2} onChange={(event) => onReferenceC2(Number(event.target.value))} />
            <strong>{formatPlain(referenceC2, 0)} °C</strong>
          </label>
        )}
      </div>
    </section>
  );
}
