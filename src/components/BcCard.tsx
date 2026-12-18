import { BC_LABEL, defaultBoundary, type BoundaryCondition, type CoordinateSystem, type Geometry } from '../types';
import { translate } from '../physics/translate';
import { NumberField } from './Fields';
import { MathBlock, Prose } from './Tex';

interface BcCardProps {
  face: 'left' | 'right';
  coordinate: CoordinateSystem;
  geometry: Geometry;
  bc: BoundaryCondition;
  selected: boolean;
  onChange: (bc: BoundaryCondition) => void;
}

const TYPES = Object.keys(BC_LABEL) as BoundaryCondition['type'][];

export function BcCard({ face, coordinate, geometry, bc, selected, onChange }: BcCardProps) {
  const radial = coordinate !== 'cartesian';
  const solidCenter = radial && geometry === 'solid' && face === 'left';
  const shown = solidCenter ? ({ type: 'symmetry' } as const) : bc;
  const translation = translate(face, shown, { coordinate, geometry });
  const station = !radial
    ? face === 'left'
      ? 'x = 0'
      : 'x = L'
    : solidCenter
      ? 'r = 0'
      : face === 'left'
        ? 'r = r₁'
        : geometry === 'solid'
          ? 'r = r₀'
          : 'r = r₂';
  const title = !radial
    ? face === 'left'
      ? 'Left face'
      : 'Right face'
    : solidCenter
      ? 'Centerline'
      : face === 'left'
        ? 'Inner surface'
        : 'Outer surface';

  return (
    <article id={`bc-${face}`} className={selected ? 'card bc-card is-selected' : 'card bc-card'}>
      <header className="card-head">
        <p className="kicker">{station}</p>
        <h2>{title}</h2>
        <label className="bc-select">
          <span>Boundary condition</span>
          <select
            id={`bc-type-${face}`}
            value={shown.type}
            disabled={solidCenter}
            onChange={(event) => onChange(defaultBoundary(event.target.value as BoundaryCondition['type'], face))}
          >
            {TYPES.map((type) => (
              <option key={type} value={type}>
                {BC_LABEL[type]}
              </option>
            ))}
          </select>
        </label>
      </header>
      <div className="bc-fields">
        {shown.type === 'temperature' && shown.type === bc.type && (
          <NumberField
            label={face === 'left' ? 'surface temperature' : 'surface temperature'}
            symbol={face === 'left' ? 'T_1' : 'T_2'}
            value={bc.T}
            unit="°C"
            min={-30}
            max={600}
            step={1}
            decimals={1}
            onChange={(T) => onChange({ ...bc, T })}
          />
        )}
        {shown.type === 'flux' && bc.type === 'flux' && (
          <>
            <NumberField
              label="flux magnitude"
              symbol={radial ? (face === 'left' ? '\\dot{q}_{1}' : '\\dot{q}_{2}') : face === 'left' ? '\\dot{q}_{0}' : '\\dot{q}_{L}'}
              value={bc.q}
              unit="W/m²"
              min={0}
              max={20000}
              step={50}
              decimals={0}
              onChange={(q) => onChange({ ...bc, q: Math.max(0, q) })}
            />
            <div className="seg" role="group" aria-label="Flux direction">
              <button type="button" aria-pressed={bc.direction === 'into'} onClick={() => onChange({ ...bc, direction: 'into' })}>
                Into the material
              </button>
              <button type="button" aria-pressed={bc.direction === 'out'} onClick={() => onChange({ ...bc, direction: 'out' })}>
                Out of the material
              </button>
            </div>
          </>
        )}
        {shown.type === 'convection' && bc.type === 'convection' && (
          <>
            <NumberField
              label="convection coefficient"
              symbol={face === 'left' ? 'h_1' : 'h_2'}
              value={bc.h}
              unit="W/m²·°C"
              min={1}
              max={400}
              step={1}
              decimals={0}
              onChange={(h) => onChange({ ...bc, h })}
            />
            <NumberField
              label="fluid temperature"
              symbol={face === 'left' ? 'T_{\\infty 1}' : 'T_{\\infty 2}'}
              value={bc.Tinf}
              unit="°C"
              min={-40}
              max={400}
              step={1}
              decimals={1}
              onChange={(Tinf) => onChange({ ...bc, Tinf })}
            />
          </>
        )}
        {(shown.type === 'insulated' || shown.type === 'symmetry') && (
          <p className="form-note">
            {shown.type === 'insulated'
              ? 'No extra magnitude. The face is closed, so the slope is zero.'
              : 'No extra magnitude. The dashed centerline forces the same zero slope as insulation.'}
          </p>
        )}
      </div>
      <ol className="translation">
        <li>
          <h3>Physical picture</h3>
          <p><Prose text={translation.physical} /></p>
        </li>
        <li>
          <h3>Surface energy balance</h3>
          <p><Prose text={translation.balanceProse} /></p>
          {translation.balanceTex.map((math, index) => (
            <MathBlock key={`b-${index}`} math={math} />
          ))}
        </li>
        <li>
          <h3>Fourier sign check</h3>
          <p><Prose text={translation.fourierProse} /></p>
          {translation.fourierTex.map((math, index) => (
            <MathBlock key={`f-${index}`} math={math} />
          ))}
        </li>
        <li>
          <h3>Mathematical boundary condition</h3>
          <p><Prose text={translation.finalProse} /></p>
          {translation.finalTex.map((math, index) => (
            <MathBlock key={`m-${index}`} math={math} />
          ))}
        </li>
      </ol>
    </article>
  );
}
