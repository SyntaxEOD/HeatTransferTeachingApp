import { useMemo } from 'react';
import type { Problem } from '../types';
import { formatPlain } from '../physics/format';
import { displayTemperature3D, MAX_MODES_3D, type Solution3D } from '../physics/sov3d';
import { Tex } from './Tex';

export type SlicePlane = 'xy' | 'xz' | 'yz';

interface FieldPlot3DProps {
  problem: Problem;
  solution: Solution3D;
  integrable: boolean;
  reason: string;
  nTerms: number;
  plane: SlicePlane;
  station: number;
  referenceC2: number;
  onTerms: (value: number) => void;
  onPlane: (plane: SlicePlane) => void;
  onStation: (value: number) => void;
  onReferenceC2: (value: number) => void;
}

const GRID_U = 36;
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

function planeExtent(problem: Problem, plane: SlicePlane): { uMax: number; vMax: number; uName: string; vName: string; stationName: string; stationMax: number } {
  const H = problem.H ?? 0;
  const W = problem.W ?? 0;
  if (plane === 'xy') return { uMax: problem.L, vMax: H, uName: 'x', vName: 'y', stationName: 'z', stationMax: W };
  if (plane === 'xz') return { uMax: problem.L, vMax: W, uName: 'x', vName: 'z', stationName: 'y', stationMax: H };
  return { uMax: H, vMax: W, uName: 'y', vName: 'z', stationName: 'x', stationMax: problem.L };
}

function pointOnPlane(plane: SlicePlane, u: number, v: number, station: number): [number, number, number] {
  if (plane === 'xy') return [u, v, station];
  if (plane === 'xz') return [u, station, v];
  return [station, u, v];
}

function sampleSlice(problem: Problem, solution: Solution3D, plane: SlicePlane, station: number) {
  const field = solution.field;
  if (!field) return null;
  const extent = planeExtent(problem, plane);
  const held = Math.min(extent.stationMax, Math.max(0, station));
  const values: number[][] = [];
  let lo = Infinity;
  let hi = -Infinity;
  for (let j = 0; j <= GRID_V; j++) {
    const row: number[] = [];
    const v = (j / GRID_V) * extent.vMax;
    for (let i = 0; i <= GRID_U; i++) {
      const u = (i / GRID_U) * extent.uMax;
      const [x, y, z] = pointOnPlane(plane, u, v, held);
      const T = displayTemperature3D(problem, field, x, y, z);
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
  return { values, lo, hi, extent, held };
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

function sliceBox(uMax: number, vMax: number): { width: number; height: number } {
  const maxW = 520;
  const maxH = 320;
  const scale = Math.min(maxW / Math.max(uMax, 1e-6), maxH / Math.max(vMax, 1e-6));
  return { width: Math.max(80, uMax * scale), height: Math.max(60, vMax * scale) };
}

export function FieldPlot3D({
  problem,
  solution,
  integrable,
  reason,
  nTerms,
  plane,
  station,
  referenceC2,
  onTerms,
  onPlane,
  onStation,
  onReferenceC2,
}: FieldPlot3DProps) {
  const plot = useMemo(() => sampleSlice(problem, solution, plane, station), [problem, solution, plane, station]);
  const box = plot ? sliceBox(plot.extent.uMax, plot.extent.vMax) : { width: 520, height: 300 };
  const paths = plot ? isotherms(plot.values, plot.lo, plot.hi, box.width, box.height) : [];
  const extent = planeExtent(problem, plane);
  const held = Math.min(extent.stationMax, Math.max(0, station));

  const cut = useMemo(() => {
    if (!solution.field || !plot) return null;
    return Array.from({ length: 81 }, (_, index) => {
      const u = (plot.extent.uMax * index) / 80;
      const [x, y, z] = pointOnPlane(plane, u, 0.5 * plot.extent.vMax, plot.held);
      return { u, T: displayTemperature3D(problem, solution.field!, x, y, z) };
    });
  }, [plane, plot, problem, solution.field]);

  const sliceHeight = 120;
  const cutPath =
    cut && plot
      ? cut
          .map((point, index) => {
            const x = (point.u / plot.extent.uMax) * box.width;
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
          T(x, y, z) from a double Fourier series. The drawing is a slice on the chosen plane. Color is temperature, lines are isotherms, and the curve is a cut across the middle of that slice. The slice is scaled with the two lengths that lie in the plane. The default mode count keeps the slice within a small fraction of a degree of the coldest face. Lower the mode count to see a short series dip below that face.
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
            <svg viewBox={`0 0 ${box.width} ${box.height}`} role="img" aria-label="Temperature contours on a slice of the block">
              {plot.values.slice(0, GRID_V).map((row, j) =>
                row.slice(0, GRID_U).map((value, i) => {
                  const next = plot.values[j][i + 1];
                  const up = plot.values[j + 1][i];
                  const mid = 0.25 * (value + next + up + plot.values[j + 1][i + 1]);
                  return (
                    <rect
                      key={`${i}-${j}`}
                      x={(i / GRID_U) * box.width}
                      y={box.height - ((j + 1) / GRID_V) * box.height}
                      width={box.width / GRID_U + 0.4}
                      height={box.height / GRID_V + 0.4}
                      fill={heatColor(mid, plot.lo, plot.hi)}
                    />
                  );
                }),
              )}
              {paths.map((d, index) => (
                <path key={index} d={d} fill="none" stroke="rgba(29,25,21,0.55)" strokeWidth="1" />
              ))}
              <rect x="0.5" y="0.5" width={box.width - 1} height={box.height - 1} fill="none" stroke="#2a241f" strokeWidth="2" />
              <text x="8" y="18" fill="#fffdf8" fontSize="13" fontWeight="700">
                {plot.extent.uName} →
              </text>
              <text x="8" y={box.height - 8} fill="#fffdf8" fontSize="13" fontWeight="700">
                {plot.extent.vName} ↑
              </text>
            </svg>
            <div className="contour-scale">
              <span>{formatPlain(plot.hi, 1)} °C</span>
              <i />
              <span>{formatPlain(plot.lo, 1)} °C</span>
            </div>
          </div>
          <div className="slice-plot">
            <svg viewBox={`0 0 ${box.width} 120`} role="img" aria-label="Temperature cut across the slice">
              <path d={cutPath} fill="none" stroke="#c44512" strokeWidth="2.5" />
            </svg>
            <p className="caption">
              Slice on the {plane} plane at {plot.extent.stationName} = {formatPlain(plot.held, 3)} m. The curve is T along {plot.extent.uName} at the mid-{plot.extent.vName} line.
              Left end {formatPlain(cut?.[0].T ?? 0, 1)} °C, right end {formatPlain(cut?.[cut.length - 1].T ?? 0, 1)} °C.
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
        <div className="seg" role="group" aria-label="Slice plane">
          {(['xy', 'xz', 'yz'] as SlicePlane[]).map((item) => (
            <button key={item} type="button" aria-pressed={plane === item} onClick={() => onPlane(item)}>
              {item} plane
            </button>
          ))}
        </div>
        <label className="reference">
          <span>
            Series modes in each direction
          </span>
          <input type="range" min={1} max={MAX_MODES_3D} step={1} value={nTerms} onChange={(event) => onTerms(Number(event.target.value))} />
          <strong>{nTerms}</strong>
        </label>
        <label className="reference">
          <span>
            Slice station {extent.stationName}
          </span>
          <input
            type="range"
            min={0}
            max={extent.stationMax}
            step={extent.stationMax / 100 || 0.001}
            value={held}
            onChange={(event) => onStation(Number(event.target.value))}
          />
          <strong>{formatPlain(held, 3)} m</strong>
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
        <li><i className="swatch curve" /> mid-slice cut</li>
      </ul>
    </section>
  );
}
