import type { BoundaryCondition, CoordinateSystem, Dimension, Direction, FaceId } from '../types';
import { faceStation, faceSummary } from '../physics/faces';
import { formatPlain } from '../physics/format';

interface RadialDiagramProps {
  coordinate: CoordinateSystem;
  dimension: Dimension;
  directions: Direction[];
  geometry: 'hollow' | 'solid';
  generation: boolean;
  eGen: number;
  k: number;
  r1: number;
  r2: number;
  left: BoundaryCondition;
  right: BoundaryCondition;
  bottom?: BoundaryCondition;
  top?: BoundaryCondition;
  back?: BoundaryCondition;
  front?: BoundaryCondition;
  faces?: FaceId[];
  selectedFace: FaceId;
  temperatures: { t0: number; tL: number } | null;
  fluxSense: 'positive' | 'negative' | 'zero' | null;
  onSelectFace: (face: FaceId) => void;
}

function mix(a: number[], b: number[], t: number): number[] {
  return a.map((channel, index) => Math.round(channel + (b[index] - channel) * t));
}

function heatColor(t: number, lo: number, hi: number): string {
  const u = hi <= lo ? 0.55 : Math.min(1, Math.max(0, (t - lo) / (hi - lo)));
  const rgb = mix([243, 196, 122], [184, 58, 16], 0.25 + 0.75 * u);
  return `rgb(${rgb.join(',')})`;
}

export function RadialDiagram({
  coordinate,
  dimension,
  directions,
  geometry,
  generation,
  eGen,
  k,
  r1,
  r2,
  left,
  right,
  bottom,
  top,
  back,
  front,
  faces = ['left', 'right'],
  selectedFace,
  temperatures,
  fluxSense,
  onSelectFace,
}: RadialDiagramProps) {
  const solid = geometry === 'solid';
  const sphere = coordinate === 'spherical';
  const cx = 330;
  const cy = 250;
  const outer = 168;
  const inner = solid ? 0 : Math.max(28, outer * (r1 / Math.max(r2, r1 + 1e-6)));
  const lo = temperatures ? Math.min(temperatures.t0, temperatures.tL) : 20;
  const hi = temperatures ? Math.max(temperatures.t0, temperatures.tL) : 80;
  const innerColor = heatColor(temperatures?.t0 ?? lo, lo, hi);
  const outerColor = heatColor(temperatures?.tL ?? hi, lo, hi);
  const outward = fluxSense !== 'negative';
  const radialOn = directions.some((direction) => direction.endsWith('r'));

  return (
    <section className="card diagram-card">
      <header className="card-head">
        <p className="kicker">Physical setup</p>
        <h2>{sphere ? 'Sphere' : 'Cylinder'}</h2>
        <p className="lede">
          {solid ? 'Solid body, symmetry at the center.' : 'Hollow body. Click the inner or outer surface.'}{' '}
          {dimension === '1D' ? 'Only the radial direction is active.' : `${dimension} keeps the extra angular or axial terms in the equation.`}
        </p>
      </header>
      <div className="stage">
        <svg viewBox="0 0 760 500" role="img" aria-label={sphere ? 'Spherical cross-section' : 'Cylindrical cross-section'}>
          <defs>
            <radialGradient id="radial-fill" cx="50%" cy="50%" r="50%">
              <stop offset={solid ? '0%' : `${(inner / outer) * 100}%`} stopColor={innerColor} />
              <stop offset="100%" stopColor={outerColor} />
            </radialGradient>
            <marker id="radial-arrow" markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto">
              <path d="M0 0 L10 5 L0 10 Z" fill="#1d1915" />
            </marker>
          </defs>
          {!sphere && (
            <g opacity="0.35">
              <path d={`M ${cx} ${cy - outer} h 150 a ${outer} ${outer} 0 0 1 0 ${outer * 2} h -150`} fill="none" stroke="#5c5148" strokeWidth="3" />
              {!solid && (
                <path d={`M ${cx} ${cy - inner} h 150 a ${inner} ${inner} 0 0 1 0 ${inner * 2} h -150`} fill="none" stroke="#5c5148" strokeWidth="2" />
              )}
            </g>
          )}
          {sphere && <ellipse cx={cx} cy={cy} rx={outer * 0.42} ry={outer} fill="none" stroke="#c44512" strokeOpacity="0.35" strokeDasharray="6 6" />}
          <circle cx={cx} cy={cy} r={outer} fill="url(#radial-fill)" stroke="#2a241f" strokeWidth="3" />
          {!solid && <circle cx={cx} cy={cy} r={inner} fill="#fffdf8" stroke="#2a241f" strokeWidth="3" />}
          {generation &&
            [0, 60, 120, 180, 240, 300].map((angle) => {
              const radius = solid ? outer * 0.45 : (inner + outer) / 2;
              const x = cx + radius * Math.cos((angle * Math.PI) / 180);
              const y = cy + radius * Math.sin((angle * Math.PI) / 180);
              return (
                <g key={angle} transform={`translate(${x} ${y})`} opacity="0.55">
                  <line x1="-6" y1="0" x2="6" y2="0" stroke="#1d1915" strokeWidth="2" />
                  <line x1="0" y1="-6" x2="0" y2="6" stroke="#1d1915" strokeWidth="2" />
                </g>
              );
            })}
          {radialOn &&
            [20, 160, 250].map((angle) => {
              const start = solid ? 36 : inner + 16;
              const end = outer - 22;
              const a = (angle * Math.PI) / 180;
              const x1 = cx + (outward ? start : end) * Math.cos(a);
              const y1 = cy + (outward ? start : end) * Math.sin(a);
              const x2 = cx + (outward ? end : start) * Math.cos(a);
              const y2 = cy + (outward ? end : start) * Math.sin(a);
              return (
                <line
                  key={angle}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="#1d1915"
                  strokeWidth="3"
                  markerEnd="url(#radial-arrow)"
                />
              );
            })}
          {directions.includes('+phi') || directions.includes('-phi') ? (
            <path d={`M ${cx + outer * 0.55} ${cy} A ${outer * 0.55} ${outer * 0.55} 0 0 ${directions.includes('-phi') ? 0 : 1} ${cx} ${cy - outer * 0.55}`} fill="none" stroke="#0e6b66" strokeWidth="3" markerEnd="url(#radial-arrow)" />
          ) : null}
          {solid ? (
            <circle cx={cx} cy={cy} r={outer} fill="transparent" className="hit" onClick={() => onSelectFace('right')} />
          ) : (
            <path
              d={`M ${cx + outer} ${cy} A ${outer} ${outer} 0 1 0 ${cx - outer} ${cy} A ${outer} ${outer} 0 1 0 ${cx + outer} ${cy} M ${cx + inner} ${cy} A ${inner} ${inner} 0 1 1 ${cx - inner} ${cy} A ${inner} ${inner} 0 1 1 ${cx + inner} ${cy}`}
              fill="transparent"
              fillRule="evenodd"
              className="hit"
              onClick={() => onSelectFace('right')}
            />
          )}
          <circle cx={cx} cy={cy} r={solid ? 28 : Math.max(inner, 18)} fill="transparent" className="hit" onClick={() => onSelectFace('left')} />
        </svg>
        <div className="face-row">
          {faces.map((face, index) => {
            const bc =
              face === 'left' ? left : face === 'right' ? right : face === 'bottom' ? bottom : face === 'top' ? top : face === 'back' ? back : front;
            const summary = face === 'left' && solid ? { title: 'Symmetry', lines: [] as string[] } : faceSummary(bc ?? { type: 'insulated' }, face);
            const station = faceStation(face, coordinate, { geometry: solid ? 'solid' : 'hollow' });
            return (
              <button
                key={face}
                type="button"
                className={selectedFace === face ? 'face-chip is-selected' : 'face-chip'}
                style={{ left: `${4 + (index % 3) * 32}%`, top: index < 3 ? '8%' : '78%' }}
                onClick={() => onSelectFace(face)}
              >
                <span>{station}</span>
                <strong>{summary.title}</strong>
              </button>
            );
          })}
        </div>
      </div>
      <div className="wall-meta">
        <span>k = {formatPlain(k, 2)} W/m·°C</span>
        <span>{generation ? `ė_gen = ${formatPlain(eGen, 0)} W/m³` : 'ė_gen = 0'}</span>
        {solid ? <span>r₀ = {formatPlain(r2, 3)} m</span> : <span>r₁ = {formatPlain(r1, 3)} m</span>}
        {!solid && <span>r₂ = {formatPlain(r2, 3)} m</span>}
      </div>
      <p className="caption">
        {sphere ? 'Diametral cross-section.' : 'Cross-section of the cylinder, with a short length sketched behind it.'}{' '}
        {fluxSense === 'positive' && 'Solved q̇_r points outward, in the +r direction.'}
        {fluxSense === 'negative' && 'Solved q̇_r points inward, in the −r direction.'}
        {fluxSense === 'zero' && 'Solved q̇_r is zero.'}
      </p>
    </section>
  );
}
