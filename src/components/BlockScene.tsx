import { useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { boundaryOf, faceStation, faceSummary } from '../physics/faces';
import { formatPlain } from '../physics/format';
import type { BoundaryCondition, Dimension, Direction, FaceId } from '../types';

interface BlockSceneProps {
  dimension: Dimension;
  directions: Direction[];
  generation: boolean;
  L: number;
  H: number;
  W: number;
  left: BoundaryCondition;
  right: BoundaryCondition;
  bottom: BoundaryCondition;
  top: BoundaryCondition;
  back: BoundaryCondition;
  front: BoundaryCondition;
  selectedFace: FaceId;
  onSelectFace: (face: FaceId) => void;
}

type FaceMap = Pick<BlockSceneProps, FaceId>;

type Vec = [number, number, number];

interface Face {
  id: FaceId;
  axis: Direction;
  corners: Vec[];
}

/** Half-extents that follow L, H, and W, fitted inside the drawing. */
function blockHalves(L: number, H: number, W: number): { hx: number; hy: number; hz: number } {
  const length = Math.max(L, 1e-6);
  const height = Math.max(H, 1e-6);
  const depth = Math.max(W, 1e-6);
  const scale = Math.min(2.5 / length, 1.7 / height, 1.8 / depth);
  return { hx: 0.5 * length * scale, hy: 0.5 * height * scale, hz: 0.5 * depth * scale };
}

function blockFaces(hx: number, hy: number, hz: number): Face[] {
  return [
    { id: 'right', axis: '+x', corners: [[hx, -hy, -hz], [hx, -hy, hz], [hx, hy, hz], [hx, hy, -hz]] },
    { id: 'left', axis: '-x', corners: [[-hx, -hy, hz], [-hx, -hy, -hz], [-hx, hy, -hz], [-hx, hy, hz]] },
    { id: 'top', axis: '+y', corners: [[-hx, hy, -hz], [hx, hy, -hz], [hx, hy, hz], [-hx, hy, hz]] },
    { id: 'bottom', axis: '-y', corners: [[-hx, -hy, hz], [hx, -hy, hz], [hx, -hy, -hz], [-hx, -hy, -hz]] },
    { id: 'front', axis: '+z', corners: [[-hx, -hy, hz], [-hx, hy, hz], [hx, hy, hz], [hx, -hy, hz]] },
    { id: 'back', axis: '-z', corners: [[hx, -hy, -hz], [hx, hy, -hz], [-hx, hy, -hz], [-hx, -hy, -hz]] },
  ];
}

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

export function BlockScene({
  dimension,
  directions,
  generation,
  L,
  H,
  W,
  left,
  right,
  bottom,
  top,
  back,
  front,
  selectedFace,
  onSelectFace,
}: BlockSceneProps) {
  const [yaw, setYaw] = useState(0.72);
  const [pitch, setPitch] = useState(0.42);
  const drag = useRef<{ x: number; y: number; yaw: number; pitch: number; moved: boolean } | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const faces: FaceMap = { left, right, bottom, top, back, front };
  const halves = blockHalves(L, H, W);
  const FACES = blockFaces(halves.hx, halves.hy, halves.hz);

  if (dimension === '2D') {
    return (
      <Plate
        directions={directions}
        generation={generation}
        L={L}
        H={H}
        faces={faces}
        selectedFace={selectedFace}
        onSelectFace={onSelectFace}
      />
    );
  }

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
        <p className="lede">Drag to rotate. Click a face, or pick one from the labels below. Each face is labeled with its boundary condition. Arrows follow the direction chips.</p>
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
          {drawn.map((face) => {
            const cx = face.screen.reduce((sum, point) => sum + point[0], 0) / face.screen.length;
            const cy = face.screen.reduce((sum, point) => sum + point[1], 0) / face.screen.length;
            const info = faceSummary(boundaryOf(faces, face.id), face.id);
            return (
              <g key={face.id}>
                <polygon
                  points={face.screen.map((point) => point.join(',')).join(' ')}
                  fill={shade(face.normal)}
                  stroke={selectedFace === face.id ? '#c44512' : '#2a241f'}
                  strokeWidth={selectedFace === face.id ? 5 : 2}
                />
                <text x={cx} y={cy - 8} textAnchor="middle" fill="#1d1915" fontSize="18" fontWeight="700" stroke="#fff6ee" strokeWidth="4" paintOrder="stroke">
                  {faceStation(face.id)}
                </text>
                <text x={cx} y={cy + 14} textAnchor="middle" fill="#1d1915" fontSize="15" stroke="#fff6ee" strokeWidth="4" paintOrder="stroke">
                  {info.title}
                </text>
              </g>
            );
          })}
          {generation && <circle cx="500" cy="250" r="5" fill="#1d1915" />}
          {directions.map((direction) => {
            const sign = direction.startsWith('-') ? -1 : 1;
            const axis = direction.slice(1);
            const vector: Vec = axis === 'x' ? [sign * 0.85, 0, 0] : axis === 'y' ? [0, sign * 0.85, 0] : [0, 0, sign * 0.85];
            const end3 = rotate(vector, yaw, pitch);
            const origin: [number, number] = [150, 390];
            const end: [number, number] = [origin[0] + end3[0] * 110, origin[1] - end3[1] * 110];
            const label = direction.replace('-', '−');
            const color = axis === 'y' ? '#0e6b66' : axis === 'z' ? '#1e4f86' : '#1d1915';
            const lx = end[0] + (axis === 'y' ? -28 : axis === 'z' ? 12 : 10);
            const ly = end[1] + (axis === 'y' ? -12 : axis === 'z' ? 22 : -10);
            return (
              <g key={direction}>
                <line
                  x1={origin[0]}
                  y1={origin[1]}
                  x2={end[0]}
                  y2={end[1]}
                  stroke={color}
                  strokeWidth="3.5"
                  markerEnd="url(#block-arrow)"
                />
                <text x={lx} y={ly} fill={color} fontSize="18" fontWeight="700">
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
      <div className="face-legend" role="group" aria-label="Block faces">
        {(['left', 'right', 'bottom', 'top', 'back', 'front'] as FaceId[]).map((face) => {
          const info = faceSummary(boundaryOf(faces, face), face);
          return (
            <button
              key={face}
              type="button"
              className={selectedFace === face ? 'face-chip is-selected' : 'face-chip'}
              onClick={() => onSelectFace(face)}
            >
              <span>{faceStation(face)}</span>
              <strong>{info.title}</strong>
              {info.lines.map((line) => (
                <em key={line}>{line}</em>
              ))}
            </button>
          );
        })}
      </div>
      <div className="wall-meta">
        <span>L = {formatPlain(L, 3)} m</span>
        <span>H = {formatPlain(H, 3)} m</span>
        <span>W = {formatPlain(W, 3)} m</span>
      </div>
      <p className="caption">
        Block in x–y–z. The drawn length, height, and depth follow L, H, and W. Rotate to reach a hidden face, or pick it from the labels. Each visible face is labeled with its station and boundary condition. The slice plot is the steady field when the block is steady and k is constant.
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

/** Fit the plate in the drawing so its width and height follow L and H. */
function plateBox(L: number, H: number): { x: number; y: number; width: number; height: number } {
  const maxW = 560;
  const maxH = 340;
  const length = Math.max(L, 1e-6);
  const height = Math.max(H, 1e-6);
  const scale = Math.min(maxW / length, maxH / height);
  const width = length * scale;
  const drawnH = height * scale;
  return {
    x: (1000 - width) / 2,
    y: 150 + (maxH - drawnH) / 2,
    width,
    height: drawnH,
  };
}

function Plate({
  directions,
  generation,
  L,
  H,
  faces,
  selectedFace,
  onSelectFace,
}: {
  directions: Direction[];
  generation: boolean;
  L: number;
  H: number;
  faces: FaceMap;
  selectedFace: FaceId;
  onSelectFace: (face: FaceId) => void;
}) {
  const plate = plateBox(L, H);
  const midY = ((plate.y + plate.height / 2) / 640) * 100;
  const chips: { id: FaceId; style: CSSProperties }[] = [
    { id: 'left', style: { left: '1.5%', top: `${Math.min(62, Math.max(18, midY - 8))}%` } },
    { id: 'right', style: { right: '1.5%', top: `${Math.min(62, Math.max(18, midY - 8))}%` } },
    { id: 'top', style: { left: '40%', top: '1%' } },
    { id: 'bottom', style: { left: '40%', bottom: '2%' } },
  ];
  const shortPlate = plate.height < 180;
  const plusX = {
    x1: plate.x + plate.width * 0.22,
    x2: plate.x + plate.width * 0.78,
    y: plate.y + plate.height * 0.38,
  };
  const minusX = {
    x1: plate.x + plate.width * 0.78,
    x2: plate.x + plate.width * 0.22,
    y: plate.y + plate.height * 0.62,
  };
  const plusY = {
    x: plate.x + plate.width * 0.36,
    y1: plate.y + plate.height * 0.78,
    y2: plate.y + plate.height * 0.24,
  };
  const minusY = {
    x: plate.x + plate.width * 0.64,
    y1: plate.y + plate.height * 0.24,
    y2: plate.y + plate.height * 0.78,
  };
  return (
    <section className="card diagram-card">
      <header className="card-head">
        <p className="kicker">Physical setup</p>
        <h2>2-D cross-section</h2>
        <p className="lede">Click any edge to edit its boundary condition. Each edge is labeled with the condition assigned to it. The drawing uses the same L to H ratio as the inputs.</p>
      </header>
      <div className="stage">
        <svg viewBox="0 0 1000 640" role="img" aria-label="Two-dimensional plate">
          <defs>
            <marker id="plate-arrow" markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto">
              <path d="M0 0 L10 5 L0 10 Z" fill="#1d1915" />
            </marker>
          </defs>
          <rect x={plate.x} y={plate.y} width={plate.width} height={plate.height} rx="10" fill="#e7a15a" stroke="#2a241f" strokeWidth="3" />
          {selectedFace === 'left' && <rect x={plate.x - 12} y={plate.y - 12} width="28" height={plate.height + 24} rx="6" fill="none" stroke="#c44512" strokeWidth="5" />}
          {selectedFace === 'right' && <rect x={plate.x + plate.width - 16} y={plate.y - 12} width="28" height={plate.height + 24} rx="6" fill="none" stroke="#c44512" strokeWidth="5" />}
          {selectedFace === 'top' && <rect x={plate.x - 12} y={plate.y - 12} width={plate.width + 24} height="28" rx="6" fill="none" stroke="#0e6b66" strokeWidth="5" />}
          {selectedFace === 'bottom' && <rect x={plate.x - 12} y={plate.y + plate.height - 16} width={plate.width + 24} height="28" rx="6" fill="none" stroke="#0e6b66" strokeWidth="5" />}
          {directions.includes('+x') && (
            <g>
              <line x1={plusX.x1} y1={plusX.y} x2={plusX.x2} y2={plusX.y} stroke="#1d1915" strokeWidth="4" markerEnd="url(#plate-arrow)" />
              <text x={(plusX.x1 + plusX.x2) / 2} y={shortPlate ? plate.y - 10 : plusX.y - 14} textAnchor="middle" fill="#1d1915" fontSize="22" fontWeight="700">+x</text>
            </g>
          )}
          {directions.includes('-x') && (
            <g>
              <line x1={minusX.x1} y1={minusX.y} x2={minusX.x2} y2={minusX.y} stroke="#1d1915" strokeWidth="4" markerEnd="url(#plate-arrow)" />
              <text x={(minusX.x1 + minusX.x2) / 2} y={minusX.y + 26} textAnchor="middle" fill="#1d1915" fontSize="22" fontWeight="700">−x</text>
            </g>
          )}
          {directions.includes('+y') && (
            <g>
              <line x1={plusY.x} y1={plusY.y1} x2={plusY.x} y2={plusY.y2} stroke="#0e6b66" strokeWidth="4" markerEnd="url(#plate-arrow)" />
              <text
                x={shortPlate ? plate.x + 8 : plusY.x - 14}
                y={shortPlate ? plate.y + plate.height + 24 : plusY.y1 + 6}
                textAnchor={shortPlate ? 'start' : 'end'}
                fill="#0e6b66"
                fontSize="22"
                fontWeight="700"
              >
                +y
              </text>
            </g>
          )}
          {directions.includes('-y') && (
            <g>
              <line x1={minusY.x} y1={minusY.y1} x2={minusY.x} y2={minusY.y2} stroke="#0e6b66" strokeWidth="4" markerEnd="url(#plate-arrow)" />
              <text x={minusY.x + 16} y={minusY.y1 + 28} fill="#0e6b66" fontSize="22" fontWeight="700">−y</text>
            </g>
          )}
          {generation &&
            [0.35, 0.5, 0.65].map((fx) =>
              [0.35, 0.65].map((fy) => (
                <g key={`${fx}-${fy}`} transform={`translate(${plate.x + plate.width * fx} ${plate.y + plate.height * fy})`} opacity="0.5">
                  <line x1="-7" y1="0" x2="7" y2="0" stroke="#1d1915" strokeWidth="2" />
                  <line x1="0" y1="-7" x2="0" y2="7" stroke="#1d1915" strokeWidth="2" />
                </g>
              )),
            )}
          <rect x={Math.max(8, plate.x - 200)} y={plate.y} width={Math.max(40, plate.x - 16)} height={plate.height} fill="transparent" className="hit" onClick={() => onSelectFace('left')} />
          <rect x={plate.x + plate.width + 8} y={plate.y} width={Math.max(40, 992 - (plate.x + plate.width + 8))} height={plate.height} fill="transparent" className="hit" onClick={() => onSelectFace('right')} />
          <rect x={plate.x} y={8} width={plate.width} height={Math.max(24, plate.y - 16)} fill="transparent" className="hit" onClick={() => onSelectFace('top')} />
          <rect x={plate.x} y={plate.y + plate.height + 8} width={plate.width} height={Math.max(24, 632 - (plate.y + plate.height + 8))} fill="transparent" className="hit" onClick={() => onSelectFace('bottom')} />
        </svg>
        <div className="face-row">
          {chips.map((chip) => {
            const info = faceSummary(boundaryOf(faces, chip.id), chip.id);
            return (
              <button
                key={chip.id}
                type="button"
                className={selectedFace === chip.id ? `face-chip is-selected${chip.id === 'right' ? ' right' : ''}` : `face-chip${chip.id === 'right' ? ' right' : ''}`}
                style={chip.style}
                onClick={() => onSelectFace(chip.id)}
              >
                <span>{faceStation(chip.id)}</span>
                <strong>{info.title}</strong>
                {info.lines.map((line) => (
                  <em key={line}>{line}</em>
                ))}
              </button>
            );
          })}
        </div>
      </div>
      <div className="wall-meta">
        <span>L = {formatPlain(L, 3)} m</span>
        <span>H = {formatPlain(H, 3)} m</span>
      </div>
      <p className="caption">Plate in the x–y plane. The drawn width and height follow L and H. Each edge carries its own boundary condition. The contour plot is the steady field when the plate is steady and k is constant.</p>
    </section>
  );
}
