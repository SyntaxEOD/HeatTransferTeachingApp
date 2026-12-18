import { useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import type { Dimension, Direction, FaceId } from '../types';

interface BlockSceneProps {
  dimension: Dimension;
  directions: Direction[];
  generation: boolean;
  selectedFace: FaceId;
  onSelectFace: (face: FaceId) => void;
}

type Vec = [number, number, number];

interface Face {
  id: FaceId;
  axis: Direction;
  corners: Vec[];
}

const FACES: Face[] = [
  { id: 'right', axis: '+x', corners: [[1.15, -0.72, -0.78], [1.15, -0.72, 0.78], [1.15, 0.72, 0.78], [1.15, 0.72, -0.78]] },
  { id: 'left', axis: '-x', corners: [[-1.15, -0.72, 0.78], [-1.15, -0.72, -0.78], [-1.15, 0.72, -0.78], [-1.15, 0.72, 0.78]] },
  { id: 'top', axis: '+y', corners: [[-1.15, 0.72, -0.78], [1.15, 0.72, -0.78], [1.15, 0.72, 0.78], [-1.15, 0.72, 0.78]] },
  { id: 'bottom', axis: '-y', corners: [[-1.15, -0.72, 0.78], [1.15, -0.72, 0.78], [1.15, -0.72, -0.78], [-1.15, -0.72, -0.78]] },
  { id: 'front', axis: '+z', corners: [[-1.15, -0.72, 0.78], [-1.15, 0.72, 0.78], [1.15, 0.72, 0.78], [1.15, -0.72, 0.78]] },
  { id: 'back', axis: '-z', corners: [[1.15, -0.72, -0.78], [1.15, 0.72, -0.78], [-1.15, 0.72, -0.78], [-1.15, -0.72, -0.78]] },
];

function rotate([x, y, z]: Vec, yaw: number, pitch: number): Vec {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const x1 = cy * x + sy * z;
  const z1 = -sy * x + cy * z;
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  return [x1, cp * y - sp * z1, sp * y + cp * z1];
}

function project([x, y]: [number, number]): [number, number] {
  return [500 + x * 150, 250 - y * 150];
}

function pointInPoly(x: number, y: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 0.00001) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function shade(normal: Vec): string {
  const light: Vec = [0.35, 0.75, 0.55];
  const dot = normal[0] * light[0] + normal[1] * light[1] + normal[2] * light[2];
  const u = Math.min(1, Math.max(0, 0.35 + 0.65 * dot));
  const rgb = [243, 196, 122].map((channel, index) => Math.round(channel + ([184, 58, 16][index] - channel) * (1 - u)));
  return `rgb(${rgb.join(',')})`;
}

const VIEWS: { name: string; yaw: number; pitch: number }[] = [
  { name: 'Front', yaw: 0.5, pitch: 0.35 },
  { name: 'Top', yaw: 0.4, pitch: 1.15 },
  { name: 'Side', yaw: 1.35, pitch: 0.25 },
  { name: 'Corner', yaw: 0.75, pitch: 0.55 },
];

export function BlockScene({ dimension, directions, generation, selectedFace, onSelectFace }: BlockSceneProps) {
  const [yaw, setYaw] = useState(0.72);
  const [pitch, setPitch] = useState(0.42);
  const drag = useRef<{ x: number; y: number; yaw: number; pitch: number; moved: boolean } | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  if (dimension === '2D') return <Plate directions={directions} generation={generation} selectedFace={selectedFace} onSelectFace={onSelectFace} />;

  const drawn = FACES.map((face) => {
    const rotated = face.corners.map((corner) => rotate(corner, yaw, pitch));
    const normal = faceNormal(rotated);
    const screen = rotated.map((corner) => project([corner[0], corner[1]]));
    const depth = rotated.reduce((sum, corner) => sum + corner[2], 0) / rotated.length;
    return { ...face, rotated, normal, screen, depth };
  })
    .filter((face) => face.normal[2] > 0.04)
    .sort((a, b) => a.depth - b.depth);

  function pointerPoint(event: ReactPointerEvent<SVGSVGElement>): [number, number] | null {
    const svg = svgRef.current;
    if (!svg) return null;
    const matrix = svg.getScreenCTM();
    if (!matrix) return null;
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const local = point.matrixTransform(matrix.inverse());
    return [local.x, local.y];
  }

  return (
    <section className="card diagram-card">
      <header className="card-head">
        <p className="kicker">Physical setup</p>
        <h2>3-D block</h2>
        <p className="lede">Drag to rotate. Click a face, or jump to a view. Arrows follow the direction chips.</p>
      </header>
      <div className="stage">
        <svg
          ref={svgRef}
          viewBox="0 0 1000 520"
          role="img"
          aria-label="Rotatable conduction block"
          onPointerDown={(event) => {
            drag.current = { x: event.clientX, y: event.clientY, yaw, pitch, moved: false };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (!drag.current) return;
            const dx = event.clientX - drag.current.x;
            const dy = event.clientY - drag.current.y;
            if (Math.hypot(dx, dy) > 4) drag.current.moved = true;
            setYaw(drag.current.yaw + dx * 0.008);
            setPitch(Math.max(-1.2, Math.min(1.2, drag.current.pitch + dy * 0.008)));
          }}
          onPointerUp={(event) => {
            const moved = drag.current?.moved ?? false;
            drag.current = null;
            if (moved) return;
            const point = pointerPoint(event);
            if (!point) return;
            const hit = [...drawn].reverse().find((face) => pointInPoly(point[0], point[1], face.screen));
            if (hit) onSelectFace(hit.id);
          }}
        >
          <defs>
            <marker id="block-arrow" markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto">
              <path d="M0 0 L10 5 L0 10 Z" fill="#1d1915" />
            </marker>
          </defs>
          {drawn.map((face) => (
            <polygon
              key={face.id}
              points={face.screen.map((point) => point.join(',')).join(' ')}
              fill={shade(face.normal)}
              stroke={selectedFace === face.id ? '#c44512' : '#2a241f'}
              strokeWidth={selectedFace === face.id ? 5 : 2}
            />
          ))}
          {generation && <circle cx="500" cy="250" r="5" fill="#1d1915" />}
          {directions.map((direction) => {
            const sign = direction.startsWith('-') ? -1 : 1;
            const axis = direction.slice(1);
            const vector: Vec = axis === 'x' ? [sign, 0, 0] : axis === 'y' ? [0, sign, 0] : [0, 0, sign];
            const start = project(rotate([vector[0] * 0.15, vector[1] * 0.15, vector[2] * 0.15], yaw, pitch).slice(0, 2) as [number, number]);
            const end3 = rotate([vector[0] * 0.7, vector[1] * 0.7, vector[2] * 0.7], yaw, pitch);
            const end = project([end3[0], end3[1]]);
            const label = direction.replace('-', '−');
            return (
              <g key={direction}>
                <line
                  x1={start[0]}
                  y1={start[1]}
                  x2={end[0]}
                  y2={end[1]}
                  stroke={axis === 'y' ? '#0e6b66' : axis === 'z' ? '#1e4f86' : '#1d1915'}
                  strokeWidth="3.5"
                  markerEnd="url(#block-arrow)"
                />
                <text x={end[0] + 8} y={end[1] + 6} fill={axis === 'y' ? '#0e6b66' : axis === 'z' ? '#1e4f86' : '#1d1915'} fontSize="20" fontWeight="700">
                  {label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <div className="view-row" role="group" aria-label="Camera angle">
        {VIEWS.map((view) => (
          <button key={view.name} type="button" onClick={() => { setYaw(view.yaw); setPitch(view.pitch); }}>
            {view.name}
          </button>
        ))}
      </div>
      <p className="caption">
        Isometric block, no WebGL. The closed-form temperature is still the 1-D profile between the two x-faces. Clicking y or z faces shows which term that side feeds.
      </p>
    </section>
  );
}

function faceNormal(corners: Vec[]): Vec {
  const a = corners[1].map((value, index) => value - corners[0][index]) as Vec;
  const b = corners[3].map((value, index) => value - corners[0][index]) as Vec;
  const raw: Vec = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const cross: Vec = [-raw[0], -raw[1], -raw[2]];
  const length = Math.hypot(...cross) || 1;
  return cross.map((value) => value / length) as Vec;
}

function Plate({
  directions,
  generation,
  selectedFace,
  onSelectFace,
}: {
  directions: Direction[];
  generation: boolean;
  selectedFace: FaceId;
  onSelectFace: (face: FaceId) => void;
}) {
  const faces: { id: FaceId; label: string; style: CSSProperties }[] = [
    { id: 'left', label: 'x = 0', style: { left: '2%', top: '34%' } },
    { id: 'right', label: 'x = L', style: { right: '2%', top: '34%' } },
    { id: 'top', label: 'y = H', style: { left: '38%', top: '6%' } },
    { id: 'bottom', label: 'y = 0', style: { left: '38%', bottom: '8%' } },
  ];
  return (
    <section className="card diagram-card">
      <header className="card-head">
        <p className="kicker">Physical setup</p>
        <h2>2-D cross-section</h2>
        <p className="lede">Click any edge. The x faces are the ones the 1-D solution uses. The y faces turn the y term on or off.</p>
      </header>
      <div className="stage">
        <svg viewBox="0 0 1000 560" role="img" aria-label="Two-dimensional plate">
          <defs>
            <marker id="plate-arrow" markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto">
              <path d="M0 0 L10 5 L0 10 Z" fill="#1d1915" />
            </marker>
          </defs>
          <rect x="220" y="120" width="560" height="320" rx="10" fill="#e7a15a" stroke="#2a241f" strokeWidth="3" />
          {selectedFace === 'left' && <rect x="208" y="108" width="28" height="344" rx="6" fill="none" stroke="#c44512" strokeWidth="5" />}
          {selectedFace === 'right' && <rect x="764" y="108" width="28" height="344" rx="6" fill="none" stroke="#c44512" strokeWidth="5" />}
          {selectedFace === 'top' && <rect x="208" y="108" width="584" height="28" rx="6" fill="none" stroke="#0e6b66" strokeWidth="5" />}
          {selectedFace === 'bottom' && <rect x="208" y="424" width="584" height="28" rx="6" fill="none" stroke="#0e6b66" strokeWidth="5" />}
          {directions.includes('+x') && (
            <g>
              <line x1="320" y1="230" x2="700" y2="230" stroke="#1d1915" strokeWidth="4" markerEnd="url(#plate-arrow)" />
              <text x="620" y="214" fill="#1d1915" fontSize="22" fontWeight="700">+x</text>
            </g>
          )}
          {directions.includes('-x') && (
            <g>
              <line x1="700" y1="290" x2="320" y2="290" stroke="#1d1915" strokeWidth="4" markerEnd="url(#plate-arrow)" />
              <text x="330" y="314" fill="#1d1915" fontSize="22" fontWeight="700">−x</text>
            </g>
          )}
          {directions.includes('+y') && (
            <g>
              <line x1="460" y1="400" x2="460" y2="160" stroke="#0e6b66" strokeWidth="4" markerEnd="url(#plate-arrow)" />
              <text x="472" y="186" fill="#0e6b66" fontSize="22" fontWeight="700">+y</text>
            </g>
          )}
          {directions.includes('-y') && (
            <g>
              <line x1="540" y1="160" x2="540" y2="400" stroke="#0e6b66" strokeWidth="4" markerEnd="url(#plate-arrow)" />
              <text x="552" y="390" fill="#0e6b66" fontSize="22" fontWeight="700">−y</text>
            </g>
          )}
          {generation &&
            [0.35, 0.5, 0.65].map((fx) =>
              [0.35, 0.65].map((fy) => (
                <g key={`${fx}-${fy}`} transform={`translate(${220 + 560 * fx} ${120 + 320 * fy})`} opacity="0.5">
                  <line x1="-7" y1="0" x2="7" y2="0" stroke="#1d1915" strokeWidth="2" />
                  <line x1="0" y1="-7" x2="0" y2="7" stroke="#1d1915" strokeWidth="2" />
                </g>
              )),
            )}
          <rect x="40" y="120" width="180" height="320" fill="transparent" className="hit" onClick={() => onSelectFace('left')} />
          <rect x="780" y="120" width="180" height="320" fill="transparent" className="hit" onClick={() => onSelectFace('right')} />
          <rect x="220" y="20" width="560" height="100" fill="transparent" className="hit" onClick={() => onSelectFace('top')} />
          <rect x="220" y="440" width="560" height="100" fill="transparent" className="hit" onClick={() => onSelectFace('bottom')} />
        </svg>
        <div className="face-row">
          {faces.map((face) => (
            <button
              key={face.id}
              type="button"
              className={selectedFace === face.id ? 'face-chip is-selected' : 'face-chip'}
              style={face.style}
              onClick={() => onSelectFace(face.id)}
            >
              <span>{face.label}</span>
              <strong>{face.id === 'left' || face.id === 'right' ? 'Solved face' : 'y edge'}</strong>
            </button>
          ))}
        </div>
      </div>
      <p className="caption">Plate in the x–y plane. Heat arrows are the directions you turned on, not a solved 2-D flux field.</p>
    </section>
  );
}
