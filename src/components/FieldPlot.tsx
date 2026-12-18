import { useMemo } from 'react';
import type { Problem } from '../types';
import { formatPlain } from '../physics/format';
import { displayTemperature, type Solution2D } from '../physics/sov2d';
import { Tex } from './Tex';

interface FieldPlotProps {
  problem: Problem;
  solution: Solution2D;
  integrable: boolean;
  reason: string;
  nTerms: number;
  sliceY: number;
  referenceC2: number;
  onTerms: (value: number) => void;
  onSliceY: (value: number) => void;
  onReferenceC2: (value: number) => void;
}

const GRID_X = 46;
const GRID_Y = 32;

function cornerCaption(problem: Problem, sliceY: number, H: number): string {
  const onTop = Math.abs(sliceY - H) < 1e-9;
  const onBottom = Math.abs(sliceY) < 1e-9;
  if (!onTop && !onBottom) return '';
  const horizontal = onTop ? problem.top : problem.bottom;
  if (!horizontal || horizontal.type !== 'temperature') return '';
  const disagree = [problem.left, problem.right].some(
    (bc) => bc.type === 'temperature' && Math.abs(bc.T - horizontal.T) > 1e-9,
  );
  if (!disagree) return '';
  return ' The ends are the corner values: the average of the two edge temperatures, because those temperatures disagree.';
}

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

function sampleField(problem: Problem, solution: Solution2D) {
  const field = solution.field;
  const H = problem.H ?? 0;
  if (!field) return null;
  const values: number[][] = [];
  let lo = Infinity;
  let hi = -Infinity;
  for (let j = 0; j <= GRID_Y; j++) {
    const row: number[] = [];
    const y = (j / GRID_Y) * H;
    for (let i = 0; i <= GRID_X; i++) {
      const x = (i / GRID_X) * problem.L;
      const T = displayTemperature(problem, field, x, y);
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
  return { values, lo, hi, H };
}

function isotherms(values: number[][], lo: number, hi: number, width: number, height: number): string[] {
  const levels = 7;
  const paths: string[] = [];
  const rows = values.length - 1;
  const cols = values[0].length - 1;
  for (let n = 1; n <= levels; n++) {
    const level = lo + ((hi - lo) * n) / (levels + 1);
    const segments: string[] = [];
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const corners = [values[j][i], values[j][i + 1], values[j + 1][i + 1], values[j + 1][i]];
        const pts: [number, number][] = [];
        const edge = (a: number, b: number, ax: number, ay: number, bx: number, by: number) => {
          if ((a - level) * (b - level) > 0 || a === b) return;
          const t = (level - a) / (b - a);
          pts.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
        };
        const x0 = (i / cols) * width;
        const x1 = ((i + 1) / cols) * width;
        const y0 = height - (j / rows) * height;
        const y1 = height - ((j + 1) / rows) * height;
        edge(corners[0], corners[1], x0, y0, x1, y0);
        edge(corners[1], corners[2], x1, y0, x1, y1);
        edge(corners[2], corners[3], x1, y1, x0, y1);
        edge(corners[3], corners[0], x0, y1, x0, y0);
        if (pts.length >= 2) {
          segments.push(`M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)} L ${pts[1][0].toFixed(1)} ${pts[1][1].toFixed(1)}`);
        }
      }
    }
    if (segments.length > 0) paths.push(segments.join(' '));
  }
  return paths;
}

export function FieldPlot({
  problem,
  solution,
  integrable,
  reason,
  nTerms,
  sliceY,
  referenceC2,
  onTerms,
  onSliceY,
  onReferenceC2,
}: FieldPlotProps) {
  const H = problem.H ?? 0;
  const plot = useMemo(() => sampleField(problem, solution), [problem, solution]);
  const slice = useMemo(() => {
    if (!solution.field) return null;
    const y = Math.min(H, Math.max(0, sliceY));
    return Array.from({ length: 81 }, (_, index) => {
      const x = (problem.L * index) / 80;
      return { x, T: displayTemperature(problem, solution.field!, x, y) };
    });
  }, [H, problem.L, sliceY, solution.field]);

  const width = 520;
  const height = 300;
  const paths = plot ? isotherms(plot.values, plot.lo, plot.hi, width, height) : [];
  const sliceHeight = 120;
  const slicePath =
    slice && plot
      ? slice
          .map((point, index) => {
            const x = (point.x / problem.L) * width;
            const y = sliceHeight - 14 - ((point.T - plot.lo) / (plot.hi - plot.lo)) * (sliceHeight - 28);
            return `${index === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
          })
          .join(' ')
      : '';

  return (
    <section className="card plot-card">
      <header className="card-head">
        <p className="kicker">Result</p>
        <h2>Temperature field</h2>
        <p className="lede">
          T(x, y) from separation of variables. Color is temperature, lines are isotherms, and the slice is T(x) at the chosen y.
        </p>
      </header>
      {!integrable && <p className="banner note">{reason}</p>}
      {integrable && solution.status === 'invalid' && <p className="banner bad">{solution.message}</p>}
      {integrable && solution.status === 'nosolution' && <p className="banner bad">{solution.message}</p>}
      {integrable && solution.status === 'nonunique' && <p className="banner warn">{solution.message}</p>}
      {integrable && solution.status === 'unique' && <p className="banner note">{solution.message}</p>}
      {plot && solution.field && (
        <>
          <div className="contour-wrap">
            <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Temperature contours on the rectangle">
              {plot.values.slice(0, GRID_Y).map((row, j) =>
                row.slice(0, GRID_X).map((value, i) => {
                  const next = plot.values[j][i + 1];
                  const up = plot.values[j + 1][i];
                  const mid = 0.25 * (value + next + up + plot.values[j + 1][i + 1]);
                  return (
                    <rect
                      key={`${i}-${j}`}
                      x={(i / GRID_X) * width}
                      y={height - ((j + 1) / GRID_Y) * height}
                      width={width / GRID_X + 0.4}
                      height={height / GRID_Y + 0.4}
                      fill={heatColor(mid, plot.lo, plot.hi)}
                    />
                  );
                }),
              )}
              {paths.map((d, index) => (
                <path key={index} d={d} fill="none" stroke="rgba(29,25,21,0.55)" strokeWidth="1" />
              ))}
              <line
                x1="0"
                x2={width}
                y1={height - (Math.min(H, Math.max(0, sliceY)) / (H || 1)) * height}
                y2={height - (Math.min(H, Math.max(0, sliceY)) / (H || 1)) * height}
                stroke="#fffdf8"
                strokeWidth="2.5"
              />
              <rect x="0.5" y="0.5" width={width - 1} height={height - 1} fill="none" stroke="#2a241f" strokeWidth="2" />
            </svg>
            <div className="contour-scale">
              <span>{formatPlain(plot.hi, 1)} °C</span>
              <i />
              <span>{formatPlain(plot.lo, 1)} °C</span>
            </div>
          </div>
          <div className="slice-plot">
            <svg viewBox="0 0 520 120" role="img" aria-label="Temperature slice">
              <path d={slicePath} fill="none" stroke="#c44512" strokeWidth="2.5" />
            </svg>
            <p className="caption">
              Slice at y = {formatPlain(Math.min(H, Math.max(0, sliceY)), 3)} m, from x = 0 to x = L.
              Left end {formatPlain(slice?.[0].T ?? 0, 1)} °C, right end {formatPlain(slice?.[slice.length - 1].T ?? 0, 1)} °C.
              {cornerCaption(problem, sliceY, H)}
            </p>
          </div>
          {solution.balance && (
            <>
              <p className="balance">
                <Tex math={solution.balance.tex} /> = {solution.balance.readout}
              </p>
              <p className="caption balance-note">{solution.balance.note}</p>
            </>
          )}
        </>
      )}
      <div className="field-controls">
        <label className="reference">
          <span>Series terms on each subproblem</span>
          <input type="range" min={1} max={80} step={1} value={nTerms} onChange={(event) => onTerms(Number(event.target.value))} />
          <strong>{nTerms}</strong>
        </label>
        <label className="reference">
          <span>Slice height y</span>
          <input
            type="range"
            min={0}
            max={H}
            step={H / 100 || 0.001}
            value={Math.min(H, Math.max(0, sliceY))}
            onChange={(event) => onSliceY(Number(event.target.value))}
          />
          <strong>{formatPlain(Math.min(H, Math.max(0, sliceY)), 3)} m</strong>
        </label>
        {solution.status === 'nonunique' && (
          <label className="reference">
            <span>Reference temperature at the origin</span>
            <input type="range" min={-20} max={400} step={1} value={referenceC2} onChange={(event) => onReferenceC2(Number(event.target.value))} />
            <strong>{formatPlain(referenceC2, 0)} °C</strong>
          </label>
        )}
      </div>
      <ul className="legend">
        <li><i className="swatch contour" /> isotherms</li>
        <li><i className="swatch curve" /> slice T(x)</li>
      </ul>
    </section>
  );
}
