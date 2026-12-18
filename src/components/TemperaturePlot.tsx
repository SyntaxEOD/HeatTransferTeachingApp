import { useMemo } from 'react';
import type { BoundaryCondition, Problem } from '../types';
import { formatPlain } from '../physics/format';
import { domainOf, energyBalance, field, type Solution } from '../physics/solve';
import { Tex } from './Tex';

interface TemperaturePlotProps {
  problem: Problem;
  solution: Solution;
  integrable: boolean;
  reason: string;
  referenceC2: number;
  onReferenceC2: (value: number) => void;
}

const VB = { w: 640, h: 460, l: 18, r: 16, t: 64, b: 42 };

function niceStep(span: number): number {
  if (!(span > 0)) return 1;
  const raw = span / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  const step = n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10;
  return step * pow;
}

function ticks(lo: number, hi: number): number[] {
  const step = niceStep(hi - lo);
  const start = Math.ceil((lo - step * 1e-6) / step) * step;
  const values: number[] = [];
  for (let value = start; value <= hi + step * 1e-6; value += step) {
    values.push(Number(value.toPrecision(10)));
    if (values.length > 8) break;
  }
  return values;
}

function ambient(bc: BoundaryCondition): number | null {
  return bc.type === 'convection' ? bc.Tinf : null;
}

function flatSlope(bc: BoundaryCondition): boolean {
  return bc.type === 'insulated' || bc.type === 'symmetry';
}

export function TemperaturePlot({ problem, solution, integrable, reason, referenceC2, onReferenceC2 }: TemperaturePlotProps) {
  const plot = useMemo(() => {
    if (!integrable || (solution.status !== 'unique' && solution.status !== 'nonunique') || solution.C1 === null) {
      return null;
    }
    const C2 = solution.status === 'unique' ? solution.C2 : referenceC2;
    if (C2 === null) return null;
    const shape = field(problem, solution.C1, C2);
    const domain = domainOf(problem);
    const samples = Array.from({ length: 81 }, (_, index) => {
      const x = domain.s0 + ((domain.s1 - domain.s0) * index) / 80;
      return { x, T: shape.T(x), q: shape.q(x) };
    });
    const ambients = [ambient(problem.left), ambient(problem.right)].filter((value): value is number => value !== null);
    const temps = [...samples.map((sample) => sample.T), ...ambients];
    let lo = Math.min(...temps);
    let hi = Math.max(...temps);
    if (hi - lo < 8) {
      const mid = (hi + lo) / 2;
      lo = mid - 4;
      hi = mid + 4;
    }
    const pad = 0.14 * (hi - lo);
    lo -= pad;
    hi += pad;
    const innerW = VB.w - VB.l - VB.r;
    const innerH = VB.h - VB.t - VB.b;
    const span = domain.s1 - domain.s0 || 1;
    const X = (x: number) => VB.l + ((x - domain.s0) / span) * innerW;
    const Y = (t: number) => VB.t + ((hi - t) / (hi - lo)) * innerH;
    const line = samples.map((sample, index) => `${index === 0 ? 'M' : 'L'} ${X(sample.x).toFixed(2)} ${Y(sample.T).toFixed(2)}`).join(' ');
    const fill = `${line} L ${X(domain.s1).toFixed(2)} ${(VB.t + innerH).toFixed(2)} L ${X(domain.s0).toFixed(2)} ${(VB.t + innerH).toFixed(2)} Z`;
    const stations = [0.12, 0.38, 0.62, 0.88].map((fraction) => {
      const x = domain.s0 + fraction * span;
      return { x, q: shape.q(x) };
    });
    return {
      shape,
      lo,
      hi,
      X,
      Y,
      line,
      fill,
      t0: shape.T(domain.s0),
      tL: shape.T(domain.s1),
      s0: domain.s0,
      s1: domain.s1,
      symbol: domain.symbol,
      balance: energyBalance(problem, solution.C1),
      yTicks: ticks(lo, hi),
      stations,
      dashed: solution.status === 'nonunique',
    };
  }, [integrable, problem, referenceC2, solution]);

  return (
    <section className="card plot-card">
      <header className="card-head">
        <p className="kicker">Result</p>
        <h2>Temperature profile</h2>
        <p className="lede">
          T({(problem.coordinate ?? 'cartesian') === 'cartesian' ? 'x' : 'r'}) from the 1-D steady constant-k integral, with the boundary values marked.
        </p>
      </header>
      {!integrable && <p className="banner note">{reason}</p>}
      {integrable && solution.status === 'invalid' && <p className="banner bad">{solution.message}</p>}
      {integrable && solution.status === 'nosolution' && <p className="banner bad">{solution.message}</p>}
      {integrable && solution.status === 'nonunique' && <p className="banner warn">{solution.message}</p>}
      {plot && (
        <>
          <div className="plot-row">
            <div className="y-labels" aria-hidden="true">
              {plot.yTicks.map((tick) => (
                <span key={tick} style={{ top: `${(plot.Y(tick) / VB.h) * 100}%` }}>
                  {formatPlain(tick, Math.abs(tick) >= 100 ? 0 : 1)}
                </span>
              ))}
              <span className="y-title">T (°C)</span>
            </div>
            <div className="plot-canvas">
              <svg viewBox={`0 0 ${VB.w} ${VB.h}`} role="img" aria-label={`Temperature versus ${plot.symbol}`}>
                {plot.yTicks.map((tick) => (
                  <line
                    key={tick}
                    x1={VB.l}
                    x2={VB.w - VB.r}
                    y1={plot.Y(tick)}
                    y2={plot.Y(tick)}
                    stroke="#eadfce"
                    strokeWidth="1"
                  />
                ))}
                {[0, 0.5, 1].map((fraction) => (
                  <line
                    key={fraction}
                    y1={VB.t}
                    y2={VB.h - VB.b}
                    x1={plot.X(plot.s0 + (plot.s1 - plot.s0) * fraction)}
                    x2={plot.X(plot.s0 + (plot.s1 - plot.s0) * fraction)}
                    stroke="#f3ecdf"
                    strokeWidth="1"
                  />
                ))}
                {ambient(problem.left) !== null && (
                  <line
                    x1={VB.l}
                    x2={VB.w - VB.r}
                    y1={plot.Y(ambient(problem.left)!)}
                    y2={plot.Y(ambient(problem.left)!)}
                    stroke="#1e4f86"
                    strokeWidth="1.5"
                    strokeDasharray="6 5"
                  />
                )}
                {ambient(problem.right) !== null && ambient(problem.right) !== ambient(problem.left) && (
                  <line
                    x1={VB.l}
                    x2={VB.w - VB.r}
                    y1={plot.Y(ambient(problem.right)!)}
                    y2={plot.Y(ambient(problem.right)!)}
                    stroke="#1e4f86"
                    strokeWidth="1.5"
                    strokeDasharray="6 5"
                  />
                )}
                <path d={plot.fill} fill="rgba(196,69,18,0.12)" />
                <path
                  d={plot.line}
                  fill="none"
                  stroke="#c44512"
                  strokeWidth="3"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  strokeDasharray={plot.dashed ? '7 6' : undefined}
                />
                {(flatSlope(problem.left) || plot.s0 === 0 && plot.symbol === 'r') && (
                  <line
                    x1={plot.X(plot.s0)}
                    x2={plot.X(plot.s0) + 54}
                    y1={plot.Y(plot.t0)}
                    y2={plot.Y(plot.t0)}
                    stroke="#0e6b66"
                    strokeWidth="3"
                  />
                )}
                {flatSlope(problem.right) && (
                  <line
                    x1={plot.X(plot.s1) - 54}
                    x2={plot.X(plot.s1)}
                    y1={plot.Y(plot.tL)}
                    y2={plot.Y(plot.tL)}
                    stroke="#0e6b66"
                    strokeWidth="3"
                  />
                )}
                <circle cx={plot.X(plot.s0)} cy={plot.Y(plot.t0)} r="5" fill="#fffdf8" stroke="#c44512" strokeWidth="2.5" />
                <circle cx={plot.X(plot.s1)} cy={plot.Y(plot.tL)} r="5" fill="#fffdf8" stroke="#c44512" strokeWidth="2.5" />
                <line x1={VB.l} x2={VB.w - VB.r} y1={VB.h - VB.b} y2={VB.h - VB.b} stroke="#5c5148" strokeWidth="1.5" />
              </svg>
              <span className="pt-label" style={labelStyle(plot.X(plot.s0) / VB.w, plot.Y(plot.t0) / VB.h, 'left')}>
                T({plot.symbol === 'x' ? '0' : plot.s0 === 0 ? '0' : 'r₁'}) = {formatPlain(plot.t0, 1)} °C
              </span>
              <span className="pt-label" style={labelStyle(plot.X(plot.s1) / VB.w, plot.Y(plot.tL) / VB.h, 'right')}>
                T({plot.symbol === 'x' ? 'L' : plot.s0 === 0 ? 'r₀' : 'r₂'}) = {formatPlain(plot.tL, 1)} °C
              </span>
              {(flatSlope(problem.left) || (plot.s0 === 0 && plot.symbol === 'r')) && (
                <span
                  className="slope-label"
                  style={{
                    left: `${((plot.X(plot.s0) + 58) / VB.w) * 100}%`,
                    top: `${(plot.Y(plot.t0) / VB.h) * 100}%`,
                    transform: 'translateY(8px)',
                  }}
                >
                  slope 0
                </span>
              )}
              {ambient(problem.right) !== null && (
                <span className="inf-label" style={{ top: `${(plot.Y(ambient(problem.right)!) / VB.h) * 100}%` }}>
                  T∞{problem.left.type === 'convection' ? '2' : ''} = {formatPlain(ambient(problem.right)!, 1)} °C
                </span>
              )}
              {ambient(problem.left) !== null && (
                <span
                  className="inf-label left"
                  style={{ top: `${(plot.Y(ambient(problem.left)!) / VB.h) * 100}%` }}
                >
                  T∞1 = {formatPlain(ambient(problem.left)!, 1)} °C
                </span>
              )}
            </div>
          </div>
          <div className="x-labels">
            <span>{plot.s0 === 0 ? '0' : formatPlain(plot.s0, 3)}</span>
            <span>{plot.symbol} (m)</span>
            <span>
              {plot.symbol === 'x' ? 'L' : plot.s0 === 0 ? 'r₀' : 'r₂'} = {formatPlain(plot.s1, 3)}
            </span>
          </div>
          <div className="flux-row">
            {plot.stations.map((station) => (
              <div key={station.x} className="flux-station">
                <FluxArrow sign={station.q} scale={relative(station.q, plot.stations.map((item) => item.q))} />
                <span>
                  {plot.symbol} = {formatPlain(station.x, 3)}
                  <br />
                  {formatPlain(station.q, 0)} W/m²
                </span>
              </div>
            ))}
          </div>
          <p className="balance">
            <Tex math={plot.balance.tex} /> = {plot.balance.readout}
          </p>
          {solution.status === 'nonunique' && (
            <label className="reference">
              <span>Reference temperature C₂ used for the dashed curve</span>
              <input
                type="range"
                min={-20}
                max={400}
                step={1}
                value={referenceC2}
                onChange={(event) => onReferenceC2(Number(event.target.value))}
              />
              <strong>{formatPlain(referenceC2, 0)} °C</strong>
            </label>
          )}
        </>
      )}
      <ul className="legend">
        <li><i className="swatch curve" /> T({plot ? plot.symbol : 'x'})</li>
        <li><i className="swatch ambient" /> fluid T∞</li>
        <li><i className="swatch slope" /> zero slope</li>
        <li><i className="swatch flux" /> q̇_{plot ? plot.symbol : 'x'} direction</li>
      </ul>
    </section>
  );
}

function relative(value: number, all: number[]): number {
  const max = Math.max(...all.map((item) => Math.abs(item)), 1e-9);
  return Math.abs(value) / max;
}

function labelStyle(xFrac: number, yFrac: number, side: 'left' | 'right'): { left?: string; right?: string; top: string; transform: string } {
  const top = `${yFrac * 100}%`;
  const transform = 'translateY(-130%)';
  if (side === 'right') return { right: `${(1 - xFrac) * 100}%`, top, transform };
  return { left: `${xFrac * 100}%`, top, transform: `${transform} translateX(8px)` };
}

function FluxArrow({ sign, scale }: { sign: number; scale: number }) {
  if (Math.abs(sign) < 1e-6) return <span className="flux-zero">0</span>;
  const length = 16 + Math.round(28 * scale);
  const flip = sign < 0;
  return (
    <svg className="flux-arrow" width={length + 8} height="18" viewBox={`0 0 ${length + 8} 18`} aria-hidden="true">
      <line
        x1={flip ? length + 2 : 2}
        y1="9"
        x2={flip ? 8 : length}
        y2="9"
        stroke="#c44512"
        strokeWidth="2"
      />
      <polyline
        points={flip ? '10,4 4,9 10,14' : `${length - 6},4 ${length},9 ${length - 6},14`}
        fill="none"
        stroke="#c44512"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}
