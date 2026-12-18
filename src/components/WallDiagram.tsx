import type { BoundaryCondition, Dimension, Direction, FaceId } from '../types';
import { formatPlain } from '../physics/format';

interface WallDiagramProps {
  dimension: Dimension;
  directions: Direction[];
  generation: boolean;
  eGen: number;
  k: number;
  L: number;
  left: BoundaryCondition;
  right: BoundaryCondition;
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
  const warm = [243, 196, 122];
  const hot = [184, 58, 16];
  const rgb = mix(warm, hot, 0.25 + 0.75 * u);
  return `rgb(${rgb.join(',')})`;
}

function faceSummary(bc: BoundaryCondition, face: FaceId): { title: string; lines: string[] } {
  switch (bc.type) {
    case 'temperature':
      return { title: face === 'left' ? 'T₁ fixed' : 'T₂ fixed', lines: [`${formatPlain(bc.T, 1)} °C`] };
    case 'flux':
      return {
        title: bc.direction === 'into' ? 'Flux in' : 'Flux out',
        lines: [`${formatPlain(bc.q, 0)} W/m²`],
      };
    case 'insulated':
      return { title: 'Adiabatic', lines: ['q̇ = 0'] };
    case 'symmetry':
      return { title: 'Symmetry', lines: ['dT/dx = 0'] };
    case 'convection':
      return {
        title: 'Convection',
        lines: [`h = ${formatPlain(bc.h, 0)}`, `T∞ = ${formatPlain(bc.Tinf, 1)} °C`],
      };
  }
}

export function WallDiagram({
  dimension,
  directions,
  generation,
  eGen,
  k,
  L,
  left,
  right,
  selectedFace,
  temperatures,
  fluxSense,
  onSelectFace,
}: WallDiagramProps) {
  const leftInfo = faceSummary(left, 'left');
  const rightInfo = faceSummary(right, 'right');
  const lo = temperatures ? Math.min(temperatures.t0, temperatures.tL) : 0;
  const hi = temperatures ? Math.max(temperatures.t0, temperatures.tL) : 1;
  const leftColor = temperatures ? heatColor(temperatures.t0, lo, hi) : '#e4d2bc';
  const rightColor = temperatures ? heatColor(temperatures.tL, lo, hi) : '#d7c3ab';
  const xPos = directions.includes('+x');
  const xNeg = directions.includes('-x');
  const yPos = directions.includes('+y');
  const yNeg = directions.includes('-y');
  const zPos = directions.includes('+z');
  const zNeg = directions.includes('-z');

  return (
    <section className="card figure-card">
      <header className="card-head">
        <p className="kicker">Physical setup</p>
        <h2>Wall diagram</h2>
        <p className="lede">
          {dimension === '1D' && 'Click either face to edit its boundary condition. Arrows follow the direction chips.'}
          {dimension === '2D' && 'Two-dimensional conduction. Faces at x = 0 and x = L are still the ones you can set.'}
          {dimension === '3D' && 'Three-dimensional slab. The x = 0 and x = L faces stay selectable; y and z are drawn as arrows.'}
        </p>
      </header>
      <div className="stage">
        <svg viewBox="0 0 1000 560" role="img" aria-label={`${dimension} wall with boundary faces`}>
          <defs>
            <linearGradient id="wall-fill" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor={leftColor} />
              <stop offset="1" stopColor={rightColor} />
            </linearGradient>
            <marker id="wall-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 1.2 L9 5 L0 8.8 Z" fill="#1d1915" />
            </marker>
            <pattern id="insul-hatch" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(40)">
              <line x1="0" y1="0" x2="0" y2="10" stroke="#5c5148" strokeWidth="2" />
            </pattern>
          </defs>

          {dimension === '3D' ? (
            <IsoSlab
              selectedFace={selectedFace}
              xPos={xPos}
              xNeg={xNeg}
              yPos={yPos}
              yNeg={yNeg}
              zPos={zPos}
              zNeg={zNeg}
              onSelectFace={onSelectFace}
            />
          ) : (
            <PlaneWall
              dimension={dimension}
              selectedFace={selectedFace}
              left={left}
              right={right}
              xPos={xPos}
              xNeg={xNeg}
              yPos={yPos}
              yNeg={yNeg}
              generation={generation}
              onSelectFace={onSelectFace}
            />
          )}
        </svg>
        <div className="face-row">
          <button
            type="button"
            className={selectedFace === 'left' ? 'face-chip is-selected' : 'face-chip'}
            style={{ left: '2.5%', top: '16%' }}
            onClick={() => onSelectFace('left')}
          >
            <span>x = 0</span>
            <strong>{leftInfo.title}</strong>
            {leftInfo.lines.map((line) => (
              <em key={line}>{line}</em>
            ))}
          </button>
          <button
            type="button"
            className={selectedFace === 'right' ? 'face-chip is-selected right' : 'face-chip right'}
            style={{ right: '2.5%', top: '16%' }}
            onClick={() => onSelectFace('right')}
          >
            <span>x = L</span>
            <strong>{rightInfo.title}</strong>
            {rightInfo.lines.map((line) => (
              <em key={line}>{line}</em>
            ))}
          </button>
        </div>
      </div>
      <div className="wall-meta">
        <span>k = {formatPlain(k, 2)} W/m·°C</span>
        <span>{generation ? `ė_gen = ${formatPlain(eGen, 0)} W/m³` : 'ė_gen = 0'}</span>
        <span>L = {formatPlain(L, 3)} m</span>
      </div>
      <p className="caption">
        {dimension === '1D'
          ? 'Cross-section of a plane wall. The drawing’s height is not a y coordinate.'
          : dimension === '2D'
            ? 'Plate in the x–y plane. Closed-form T(x) is only computed in 1-D steady constant-k mode.'
            : 'Isometric slab. Depth is z. Closed-form T(x) is only computed in 1-D steady constant-k mode.'}{' '}
        {fluxSense === 'positive' && 'Solved q̇_x at mid-thickness points in +x.'}
        {fluxSense === 'negative' && 'Solved q̇_x at mid-thickness points in −x.'}
        {fluxSense === 'zero' && 'Solved q̇_x is zero through the wall.'}
      </p>
    </section>
  );
}

function PlaneWall({
  dimension,
  selectedFace,
  left,
  right,
  xPos,
  xNeg,
  yPos,
  yNeg,
  generation,
  onSelectFace,
}: {
  dimension: Dimension;
  selectedFace: FaceId;
  left: BoundaryCondition;
  right: BoundaryCondition;
  xPos: boolean;
  xNeg: boolean;
  yPos: boolean;
  yNeg: boolean;
  generation: boolean;
  onSelectFace: (face: FaceId) => void;
}) {
  const wall = { x: 250, y: 118, w: 500, h: 250 };
  return (
    <>
      <BoundaryArt side="left" bc={left} wall={wall} />
      <BoundaryArt side="right" bc={right} wall={wall} />
      <rect x={wall.x} y={wall.y} width={wall.w} height={wall.h} rx="8" fill="url(#wall-fill)" stroke="#2a241f" strokeWidth="3" />
      {selectedFace === 'left' && (
        <rect x={wall.x - 6} y={wall.y - 6} width="28" height={wall.h + 12} rx="6" fill="none" stroke="#c44512" strokeWidth="5" />
      )}
      {selectedFace === 'right' && (
        <rect x={wall.x + wall.w - 22} y={wall.y - 6} width="28" height={wall.h + 12} rx="6" fill="none" stroke="#c44512" strokeWidth="5" />
      )}
      {generation &&
        [0.3, 0.5, 0.7].map((fx) =>
          [0.32, 0.62].map((fy) => (
            <g key={`${fx}-${fy}`} transform={`translate(${wall.x + wall.w * fx}, ${wall.y + wall.h * fy})`} opacity="0.55">
              <line x1="-7" y1="0" x2="7" y2="0" stroke="#1d1915" strokeWidth="2" />
              <line x1="0" y1="-7" x2="0" y2="7" stroke="#1d1915" strokeWidth="2" />
            </g>
          )),
        )}
      {xPos && (
        <line
          x1={wall.x + 70}
          y1={wall.y + 58}
          x2={wall.x + wall.w - 70}
          y2={wall.y + 58}
          stroke="#1d1915"
          strokeWidth="3.5"
          markerEnd="url(#wall-arrow)"
        />
      )}
      {xNeg && (
        <line
          x1={wall.x + wall.w - 70}
          y1={xPos ? wall.y + 92 : wall.y + 58}
          x2={wall.x + 70}
          y2={xPos ? wall.y + 92 : wall.y + 58}
          stroke="#1d1915"
          strokeWidth="3.5"
          markerEnd="url(#wall-arrow)"
        />
      )}
      {dimension !== '1D' && yPos && (
        <line
          x1={wall.x + 48}
          y1={wall.y + wall.h - 36}
          x2={wall.x + 48}
          y2={wall.y + 36}
          stroke="#0e6b66"
          strokeWidth="3.5"
          markerEnd="url(#wall-arrow)"
        />
      )}
      {dimension !== '1D' && yNeg && (
        <line
          x1={wall.x + 78}
          y1={wall.y + 36}
          x2={wall.x + 78}
          y2={wall.y + wall.h - 36}
          stroke="#0e6b66"
          strokeWidth="3.5"
          markerEnd="url(#wall-arrow)"
        />
      )}
      <line x1={wall.x} y1={wall.y + wall.h + 36} x2={wall.x + wall.w} y2={wall.y + wall.h + 36} stroke="#5c5148" strokeWidth="2" />
      <line x1={wall.x} y1={wall.y + wall.h + 26} x2={wall.x} y2={wall.y + wall.h + 46} stroke="#5c5148" strokeWidth="2" />
      <line x1={wall.x + wall.w} y1={wall.y + wall.h + 26} x2={wall.x + wall.w} y2={wall.y + wall.h + 46} stroke="#5c5148" strokeWidth="2" />
      <rect
        x="20"
        y="90"
        width="280"
        height="300"
        fill="transparent"
        className="hit"
        role="button"
        tabIndex={0}
        aria-label="Edit the boundary condition at x = 0"
        onClick={() => onSelectFace('left')}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') onSelectFace('left');
        }}
      />
      <rect
        x="700"
        y="90"
        width="280"
        height="300"
        fill="transparent"
        className="hit"
        role="button"
        tabIndex={0}
        aria-label="Edit the boundary condition at x = L"
        onClick={() => onSelectFace('right')}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') onSelectFace('right');
        }}
      />
    </>
  );
}

function BoundaryArt({
  side,
  bc,
  wall,
}: {
  side: 'left' | 'right';
  bc: BoundaryCondition;
  wall: { x: number; y: number; w: number; h: number };
}) {
  const outward = side === 'left' ? -1 : 1;
  const edge = side === 'left' ? wall.x : wall.x + wall.w;
  if (bc.type === 'insulated') {
    const x = side === 'left' ? edge - 46 : edge;
    return <rect x={x} y={wall.y} width="46" height={wall.h} fill="url(#insul-hatch)" opacity="0.85" />;
  }
  if (bc.type === 'symmetry') {
    const x = side === 'left' ? edge - 16 : edge + 16;
    return (
      <line x1={x} y1={wall.y - 16} x2={x} y2={wall.y + wall.h + 16} stroke="#1d4e89" strokeWidth="3" strokeDasharray="10 8" />
    );
  }
  if (bc.type === 'temperature') {
    const x = side === 'left' ? edge - 70 : edge + 8;
    return <rect x={x} y={wall.y + 30} width="62" height={wall.h - 60} rx="8" fill="#fff6ea" stroke="#8a5a32" strokeWidth="2" />;
  }
  if (bc.type === 'flux') {
    const into = bc.direction === 'into';
    const dir = side === 'left' ? (into ? 1 : -1) : into ? -1 : 1;
    const y = wall.y + wall.h / 2;
    const x1 = edge + outward * 78;
    const x2 = edge + outward * 18;
    const start = dir === 1 ? Math.min(x1, x2) : Math.max(x1, x2);
    const end = dir === 1 ? Math.max(x1, x2) : Math.min(x1, x2);
    return (
      <g>
        {[-36, 0, 36].map((dy) => (
          <line
            key={dy}
            x1={start}
            y1={y + dy}
            x2={end}
            y2={y + dy}
            stroke="#c44512"
            strokeWidth="3"
            markerEnd="url(#wall-arrow)"
          />
        ))}
      </g>
    );
  }
  const x = side === 'left' ? edge - 88 : edge + 12;
  return (
    <g>
      <rect x={x} y={wall.y + 16} width="76" height={wall.h - 32} rx="18" fill="#e7f2f6" stroke="#1e4f86" strokeWidth="2" />
      {[0.3, 0.5, 0.7].map((f) => (
        <path
          key={f}
          d={`M ${x + 10} ${wall.y + wall.h * f} q 14 -16 28 0 t 28 0`}
          fill="none"
          stroke="#1e4f86"
          strokeWidth="2"
        />
      ))}
    </g>
  );
}

function IsoSlab({
  selectedFace,
  xPos,
  xNeg,
  yPos,
  yNeg,
  zPos,
  zNeg,
  onSelectFace,
}: {
  selectedFace: FaceId;
  xPos: boolean;
  xNeg: boolean;
  yPos: boolean;
  yNeg: boolean;
  zPos: boolean;
  zNeg: boolean;
  onSelectFace: (face: FaceId) => void;
}) {
  const p = (x: number, y: number, z: number): [number, number] => [230 + x * 380 + z * 150, 430 - y * 210 - z * 120];
  const poly = (pts: [number, number][]) => pts.map((pt) => pt.join(',')).join(' ');
  const front = [p(0, 0, 0), p(1, 0, 0), p(1, 1, 0), p(0, 1, 0)];
  const top = [p(0, 1, 0), p(1, 1, 0), p(1, 1, 1), p(0, 1, 1)];
  const side = [p(1, 0, 0), p(1, 0, 1), p(1, 1, 1), p(1, 1, 0)];
  const leftFace = [p(0, 0, 0), p(0.18, 0, 0), p(0.18, 1, 0), p(0, 1, 0)];
  const rightFace = [p(0.82, 0, 0), p(1, 0, 0), p(1, 1, 0), p(0.82, 1, 0)];
  const arrow = (a: [number, number], b: [number, number], color: string) => (
    <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={color} strokeWidth="3.5" markerEnd="url(#wall-arrow)" />
  );
  return (
    <>
      <polygon points={poly(top)} fill="#f3e2cf" stroke="#2a241f" strokeWidth="3" />
      <polygon points={poly(side)} fill="#e7cbb3" stroke="#2a241f" strokeWidth="3" />
      <polygon points={poly(front)} fill="url(#wall-fill)" stroke="#2a241f" strokeWidth="3" />
      {selectedFace === 'left' && <polygon points={poly(leftFace)} fill="none" stroke="#c44512" strokeWidth="5" />}
      {selectedFace === 'right' && <polygon points={poly(rightFace)} fill="none" stroke="#c44512" strokeWidth="5" />}
      {xPos && arrow(p(0.15, 0.55, 0), p(0.78, 0.55, 0), '#1d1915')}
      {xNeg && arrow(p(0.78, 0.38, 0), p(0.15, 0.38, 0), '#1d1915')}
      {yPos && arrow(p(0.12, 0.18, 0), p(0.12, 0.82, 0), '#0e6b66')}
      {yNeg && arrow(p(0.22, 0.82, 0), p(0.22, 0.18, 0), '#0e6b66')}
      {zPos && arrow(p(0.72, 0.78, 0.05), p(0.72, 0.78, 0.85), '#1d4e89')}
      {zNeg && arrow(p(0.58, 0.7, 0.85), p(0.58, 0.7, 0.05), '#1d4e89')}
      <polygon points={poly(leftFace)} fill="transparent" className="hit" onClick={() => onSelectFace('left')} />
      <polygon points={poly(rightFace)} fill="transparent" className="hit" onClick={() => onSelectFace('right')} />
    </>
  );
}
