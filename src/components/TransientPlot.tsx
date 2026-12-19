import { useMemo } from 'react';
import type { TransientSolution } from '../physics/transient';
import { formatPlain } from '../physics/format';

interface TransientPlotProps {
  solution: TransientSolution;
  time: number;
  timeMax: number;
  onTime: (time: number) => void;
  integrable: boolean;
  reason: string;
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

function linePath(points: { x: number; y: number }[], X: (x: number) => number, Y: (y: number) => number): string {
  return points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${X(point.x).toFixed(1)} ${Y(point.y).toFixed(1)}`).join(' ');
}

export function TransientPlot({ solution, time, timeMax, onTime, integrable, reason }: TransientPlotProps) {
  const profile = useMemo(() => {
    if (solution.profile.length < 2) return null;
    const xs = solution.profile.map((sample) => sample.x);
    const temps = solution.profile.map((sample) => sample.T);
    let lo = Math.min(...temps);
    let hi = Math.max(...temps);
    if (hi - lo < 4) {
      const mid = (hi + lo) / 2;
      lo = mid - 2;
      hi = mid + 2;
    }
    const pad = 0.12 * (hi - lo);
    return { x0: Math.min(...xs), x1: Math.max(...xs), lo: lo - pad, hi: hi + pad };
  }, [solution.profile]);

  const history = useMemo(() => {
    if (solution.history.length < 2) return null;
    const temps = solution.history.flatMap((sample) => [sample.center, sample.surface]);
    let lo = Math.min(...temps);
    let hi = Math.max(...temps);
    if (hi - lo < 4) {
      const mid = (hi + lo) / 2;
      lo = mid - 2;
      hi = mid + 2;
    }
    const pad = 0.12 * (hi - lo);
    return { t1: solution.history[solution.history.length - 1].t, lo: lo - pad, hi: hi + pad };
  }, [solution.history]);

  const field = useMemo(() => {
    if (!solution.field || !solution.fieldSize) return null;
    const temps = solution.field.map((sample) => sample.T);
    return { lo: Math.min(...temps), hi: Math.max(...temps) };
  }, [solution.field, solution.fieldSize]);

  const profileW = 420;
  const profileH = 260;

  return (
    <section className="card plot-card">
      <header className="card-head">
        <p className="kicker">Result</p>
        <h2>Transient temperature</h2>
        <p className="lede">
          Temperature versus position at the chosen time, and temperature versus time. A multidimensional case also shows the field at that time.
        </p>
      </header>
      {!integrable && <p className="banner note">{reason}</p>}
      {integrable && solution.status !== 'unique' && <p className="banner note">{solution.message}</p>}
      {integrable && solution.status === 'unique' && <p className="banner note">{solution.message}</p>}
      {integrable && solution.status === 'unique' && (
        <>
          <label className="time-control">
            <span>
              Time t = {formatPlain(time, 1)} s
            </span>
            <input
              type="range"
              min={0}
              max={timeMax}
              step={Math.max(timeMax / 200, 0.1)}
              value={Math.min(time, timeMax)}
              aria-label="time"
              onChange={(event) => onTime(Number(event.target.value))}
            />
          </label>
          <div className="transient-grid">
            {profile && (
              <svg viewBox={`0 0 ${profileW} ${profileH}`} role="img" aria-label="Temperature versus position">
                <text x="12" y="18" className="plot-title">
                  T at t = {formatPlain(time, 1)} s
                </text>
                <line x1="36" x2={profileW - 16} y1={profileH - 28} y2={profileH - 28} stroke="#5c5148" />
                <line x1="36" x2="36" y1="28" y2={profileH - 28} stroke="#5c5148" />
                <path
                  d={linePath(
                    solution.profile.map((sample) => ({ x: sample.x, y: sample.T })),
                    (x) => 36 + ((x - profile.x0) / (profile.x1 - profile.x0 || 1)) * (profileW - 52),
                    (T) => 28 + ((profile.hi - T) / (profile.hi - profile.lo)) * (profileH - 56),
                  )}
                  fill="none"
                  stroke="#c44512"
                  strokeWidth="2.5"
                />
                <text x="40" y={profileH - 10} className="plot-axis">
                  {formatPlain(profile.x0, 3)} m
                </text>
                <text x={profileW - 70} y={profileH - 10} className="plot-axis">
                  {formatPlain(profile.x1, 3)} m
                </text>
                <text x="4" y="36" className="plot-axis">
                  {formatPlain(profile.hi, 0)}°
                </text>
                <text x="4" y={profileH - 32} className="plot-axis">
                  {formatPlain(profile.lo, 0)}°
                </text>
              </svg>
            )}
            {history && (
              <svg viewBox={`0 0 ${profileW} ${profileH}`} role="img" aria-label="Temperature versus time">
                <text x="12" y="18" className="plot-title">
                  Center and surface versus time
                </text>
                <line x1="36" x2={profileW - 16} y1={profileH - 28} y2={profileH - 28} stroke="#5c5148" />
                <line x1="36" x2="36" y1="28" y2={profileH - 28} stroke="#5c5148" />
                <path
                  d={linePath(
                    solution.history.map((sample) => ({ x: sample.t, y: sample.center })),
                    (t) => 36 + (t / (history.t1 || 1)) * (profileW - 52),
                    (T) => 28 + ((history.hi - T) / (history.hi - history.lo)) * (profileH - 56),
                  )}
                  fill="none"
                  stroke="#c44512"
                  strokeWidth="2.5"
                />
                <path
                  d={linePath(
                    solution.history.map((sample) => ({ x: sample.t, y: sample.surface })),
                    (t) => 36 + (t / (history.t1 || 1)) * (profileW - 52),
                    (T) => 28 + ((history.hi - T) / (history.hi - history.lo)) * (profileH - 56),
                  )}
                  fill="none"
                  stroke="#0e6b66"
                  strokeWidth="2"
                />
                <text x="36" y={profileH - 8} className="plot-axis">
                  copper: center · teal: surface
                </text>
              </svg>
            )}
          </div>
          {field && solution.field && solution.fieldSize && (
            <div className="contour-wrap">
              <svg
                viewBox={`0 0 ${solution.fieldSize.nx * 10} ${solution.fieldSize.ny * 10}`}
                role="img"
                aria-label="Temperature field at the chosen time"
              >
                {solution.field.map((sample, index) => {
                  const i = index % solution.fieldSize!.nx;
                  const j = Math.floor(index / solution.fieldSize!.nx);
                  if (i === solution.fieldSize!.nx - 1 || j === solution.fieldSize!.ny - 1) return null;
                  const next = solution.field![index + 1];
                  const up = solution.field![index + solution.fieldSize!.nx];
                  const mid = 0.25 * (sample.T + next.T + up.T + solution.field![index + solution.fieldSize!.nx + 1].T);
                  return (
                    <rect
                      key={index}
                      x={i * 10}
                      y={(solution.fieldSize!.ny - 2 - j) * 10}
                      width={10.4}
                      height={10.4}
                      fill={heatColor(mid, field.lo, field.hi)}
                    />
                  );
                })}
              </svg>
              <p className="caption">
                Field at t = {formatPlain(time, 1)} s. Color runs from {formatPlain(field.lo, 1)} °C to {formatPlain(field.hi, 1)} °C.
              </p>
            </div>
          )}
          <ul className="check-list">
            {solution.checks.map((check) => (
              <li key={check}>{check}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
