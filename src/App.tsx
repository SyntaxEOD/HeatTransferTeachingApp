import { useMemo, useState } from 'react';
import { BcCard } from './components/BcCard';
import { BlockScene } from './components/BlockScene';
import { DerivationPanel } from './components/DerivationPanel';
import { EquationCard } from './components/EquationCard';
import { FieldPlot } from './components/FieldPlot';
import { FieldPlot3D, type SlicePlane } from './components/FieldPlot3D';
import { RadialFieldPlot } from './components/RadialFieldPlot';
import { NumberField } from './components/Fields';
import { RadialDiagram } from './components/RadialDiagram';
import { TemperaturePlot } from './components/TemperaturePlot';
import { TransientPlot } from './components/TransientPlot';
import { WallDiagram } from './components/WallDiagram';
import { defaultDirections, directionsFor, integrability } from './physics/assumptions';
import { buildDerivation } from './physics/derive';
import { facesFor } from './physics/faces';
import { PRESETS, stateFromPreset } from './physics/presets';
import { domainOf, field, solve } from './physics/solve';
import { solve2D } from './physics/sov2d';
import { DEFAULT_MODES_3D, solve3D } from './physics/sov3d';
import { radialSolutionFor } from './physics/deriveRadial';
import { solveTransient } from './physics/transient';
import {
  assumptionsOf,
  toProblem,
  type AppState,
  type CoordinateSystem,
  type Dimension,
  type Direction,
  type EquationMode,
  type FaceId,
} from './types';

const DIMENSIONS: Dimension[] = ['1D', '2D', '3D'];
const COORDINATES: { id: CoordinateSystem; label: string }[] = [
  { id: 'cartesian', label: 'Cartesian' },
  { id: 'cylindrical', label: 'Cylindrical' },
  { id: 'spherical', label: 'Spherical' },
];

function directionLabel(direction: Direction): string {
  return direction.replace('phi', 'φ').replace('theta', 'θ').replace('-', '−');
}

export function App() {
  const [state, setState] = useState<AppState>(stateFromPreset(PRESETS[0]));
  const [nTerms, setNTerms] = useState(40);
  const [nTerms3, setNTerms3] = useState(DEFAULT_MODES_3D);
  const [sliceY, setSliceY] = useState(0.1);
  const [slicePlane, setSlicePlane] = useState<SlicePlane>('xy');
  const [sliceStation, setSliceStation] = useState(0.06);
  const problem = useMemo(() => toProblem(state), [state]);
  const assumptions = useMemo(() => assumptionsOf(state), [state]);
  const solution = useMemo(() => solve(problem), [problem]);
  const plate = state.coordinate === 'cartesian' && state.dimension === '2D';
  const block = state.coordinate === 'cartesian' && state.dimension === '3D';
  const radialMulti = state.coordinate !== 'cartesian' && state.dimension !== '1D';
  const solution2D = useMemo(
    () => (plate ? solve2D(problem, nTerms, state.referenceC2) : null),
    [plate, problem, nTerms, state.referenceC2],
  );
  const solution3D = useMemo(
    () => (block ? solve3D(problem, nTerms3, state.referenceC2) : null),
    [block, problem, nTerms3, state.referenceC2],
  );
  const radialSolution = useMemo(
    () => (radialMulti ? radialSolutionFor(assumptions, problem, nTerms, state.referenceC2) : null),
    [radialMulti, assumptions, problem, nTerms, state.referenceC2],
  );
  const transientInput = useMemo(
    () => ({
      Ti: state.Ti,
      rho: state.rho,
      cp: state.cp,
      time: state.time,
      method: state.transientMethod,
      semiInfinite: state.semiInfinite,
      nTerms: block ? nTerms3 : nTerms,
    }),
    [state.Ti, state.rho, state.cp, state.time, state.transientMethod, state.semiInfinite, block, nTerms3, nTerms],
  );
  const transientSolution = useMemo(
    () => (!state.steady ? solveTransient(problem, assumptions, transientInput) : null),
    [state.steady, problem, assumptions, transientInput],
  );
  const timeMax = Math.max(state.time * 1.5, 60, transientSolution?.history.at(-1)?.t ?? 0);
  const derivation = useMemo(
    () => buildDerivation(assumptions, problem, solution, state.referenceC2, block ? nTerms3 : nTerms, state.steady ? undefined : transientInput),
    [assumptions, problem, solution, state.referenceC2, nTerms, nTerms3, block, state.steady, transientInput],
  );
  const gate = integrability(assumptions);

  const domain = useMemo(() => domainOf(problem), [problem]);
  const fluxSense = useMemo(() => {
    if (!gate.ok || solution.C1 === null) return null;
    const C2 = solution.C2 ?? state.referenceC2;
    const sample = domain.s0 === 0 ? domain.s1 / 2 : (domain.s0 + domain.s1) / 2;
    const q = field(problem, solution.C1, C2).q(sample);
    if (q > 1e-6) return 'positive' as const;
    if (q < -1e-6) return 'negative' as const;
    return 'zero' as const;
  }, [domain.s0, domain.s1, gate.ok, problem, solution.C1, solution.C2, state.referenceC2]);

  function edit(partial: Partial<AppState>) {
    setState((current) => ({ ...current, ...partial, presetId: null }));
  }

  function selectFace(face: FaceId) {
    setState((current) => ({ ...current, selectedFace: face }));
    window.requestAnimationFrame(() => {
      document.getElementById(`bc-${face}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      document.getElementById(`bc-type-${face}`)?.focus();
    });
  }

  function setDimension(dimension: Dimension) {
    const radialPlane = state.coordinate === 'cylindrical' && dimension === '2D' ? 'rz' : state.radialPlane;
    const visible = facesFor(state.coordinate, dimension, {
      geometry: state.geometry,
      radialPlane,
      phiMax: state.phiMax,
      thetaMax: state.thetaMax,
    });
    edit({
      dimension,
      radialPlane,
      directions: defaultDirections(state.coordinate, dimension),
      selectedFace: visible.includes(state.selectedFace) ? state.selectedFace : 'left',
    });
    if (dimension === '2D') setSliceY(state.coordinate === 'cartesian' ? state.H / 2 : state.r2 / 2);
    if (dimension === '3D') {
      setSlicePlane('xy');
      setSliceStation(state.W / 2);
      setNTerms3(DEFAULT_MODES_3D);
    }
  }

  function setCoordinate(coordinate: CoordinateSystem) {
    const radial = coordinate !== 'cartesian';
    edit({
      coordinate,
      geometry: radial ? (state.geometry === 'solid' ? 'solid' : 'hollow') : 'plane',
      dimension: '1D',
      directions: defaultDirections(coordinate, '1D'),
      r1: state.r1 > 0 ? state.r1 : 0.02,
      r2: state.r2 > state.r1 ? state.r2 : Math.max(state.r1 + 0.02, 0.05),
      selectedFace: 'left',
    });
  }

  function toggleDirection(direction: Direction) {
    const directions = state.directions.includes(direction)
      ? state.directions.filter((item) => item !== direction)
      : [...state.directions, direction];
    edit({ directions });
  }

  function setMode(mode: EquationMode) {
    edit({ mode });
  }

  const temperatures =
    !state.steady && transientSolution?.status === 'unique' && transientSolution.profile.length > 1
      ? {
          t0: transientSolution.profile[0].T,
          tL: transientSolution.profile[transientSolution.profile.length - 1].T,
        }
      : gate.ok && solution.C1 !== null && (solution.C2 !== null || solution.status === 'nonunique')
        ? {
            t0: field(problem, solution.C1, solution.C2 ?? state.referenceC2).T(domain.s0),
            tL: field(problem, solution.C1, solution.C2 ?? state.referenceC2).T(domain.s1),
          }
        : null;
  const faceQuery = {
    geometry: state.geometry,
    radialPlane: state.radialPlane,
    phiMax: state.phiMax,
    thetaMax: state.thetaMax,
  };
  const visibleFaces = facesFor(state.coordinate, state.dimension, faceQuery);

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <span className="mark" aria-hidden="true">
            <svg viewBox="0 0 48 48">
              <rect x="6" y="10" width="36" height="28" rx="4" fill="#fff6ee" stroke="#1d1915" strokeWidth="2" />
              <rect x="6" y="10" width="36" height="28" rx="4" fill="url(#mark-grad)" />
              <defs>
                <linearGradient id="mark-grad" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0" stopColor="#c44512" />
                  <stop offset="1" stopColor="#e7b15a" />
                </linearGradient>
              </defs>
            </svg>
          </span>
          <div>
            <p className="kicker">Heat &amp; mass transfer · Çengel notation</p>
            <h1>Conduction Workbench</h1>
            <p className="tagline">See the heat equation drop terms, watch boundary signs, and read T(x), T(r), T(x, y), T(r, z), or T(r, θ).</p>
          </div>
        </div>
        <div className="seg dim-toggle" role="group" aria-label="Dimension">
          {DIMENSIONS.map((dimension) => (
            <button key={dimension} type="button" aria-pressed={state.dimension === dimension} onClick={() => setDimension(dimension)}>
              {dimension}
            </button>
          ))}
        </div>
      </header>

      <section className="presets" aria-label="Chapter 2 presets">
        {PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className={state.presetId === preset.id ? 'preset is-active' : 'preset'}
            onClick={() => {
              const next = stateFromPreset(preset);
              setState(next);
              if (next.dimension === '2D') setSliceY(next.H / 2);
              if (next.dimension === '3D') {
                setSlicePlane('xy');
                setSliceStation(next.W / 2);
                setNTerms3(DEFAULT_MODES_3D);
              }
            }}
          >
            <span>{preset.chapter}</span>
            <strong>{preset.name}</strong>
            <em>{preset.detail}</em>
          </button>
        ))}
      </section>

      <section className="setup">
        <div className="mode" role="group" aria-label="Equation mode">
          <button type="button" aria-pressed={state.mode === 'differential'} onClick={() => setMode('differential')}>
            <strong>Differential heat equation</strong>
            <small>The PDE, with terms struck as assumptions land.</small>
          </button>
          <button type="button" aria-pressed={state.mode === 'control-volume'} onClick={() => setMode('control-volume')}>
            <strong>Control-volume energy balance</strong>
            <small>Ė_in − Ė_out + Ė_gen = Ė_st, then Taylor and Fourier.</small>
          </button>
        </div>
        <div className="coord-row">
          <div className="seg coord-toggle" role="group" aria-label="Coordinate system">
            {COORDINATES.map((coordinate) => (
              <button
                key={coordinate.id}
                type="button"
                aria-pressed={state.coordinate === coordinate.id}
                onClick={() => setCoordinate(coordinate.id)}
              >
                {coordinate.label}
              </button>
            ))}
          </div>
          {state.coordinate === 'cylindrical' && state.dimension === '2D' && (
            <div className="seg" role="group" aria-label="Cylindrical section">
              <button
                type="button"
                aria-pressed={state.radialPlane === 'rz'}
                onClick={() => edit({ radialPlane: 'rz', directions: ['+r', '+z'], selectedFace: 'right' })}
              >
                T(r, z)
              </button>
              <button
                type="button"
                aria-pressed={state.radialPlane === 'rphi'}
                onClick={() => edit({ radialPlane: 'rphi', directions: ['+r', '+phi'], phiMax: state.phiMax < Math.PI * 2 - 1e-6 ? state.phiMax : Math.PI / 2, selectedFace: 'right' })}
              >
                T(r, φ)
              </button>
            </div>
          )}
          {state.coordinate !== 'cartesian' && (
            <div className="seg" role="group" aria-label="Radial geometry">
              <button type="button" aria-pressed={state.geometry === 'hollow'} onClick={() => edit({ geometry: 'hollow', selectedFace: 'left' })}>
                Hollow
              </button>
              <button type="button" aria-pressed={state.geometry === 'solid'} onClick={() => edit({ geometry: 'solid', selectedFace: 'right' })}>
                Solid
              </button>
            </div>
          )}
        </div>
        <div className="assumption-row">
          <div className="seg" role="group" aria-label="Time dependence">
            <button type="button" data-color="time" aria-pressed={state.steady} onClick={() => edit({ steady: true })}>
              Steady
            </button>
            <button
              type="button"
              data-color="time"
              aria-pressed={!state.steady}
              onClick={() => edit({ steady: false, generation: false })}
            >
              Transient
            </button>
          </div>
          <div className="seg" role="group" aria-label="Conductivity">
            <button type="button" aria-pressed={state.constantK} onClick={() => edit({ constantK: true })}>
              Constant k
            </button>
            <button type="button" aria-pressed={!state.constantK} onClick={() => edit({ constantK: false })}>
              Variable k
            </button>
          </div>
          <div className="seg" role="group" aria-label="Generation">
            <button type="button" data-color="gen" aria-pressed={!state.generation} onClick={() => edit({ generation: false })}>
              ė_gen = 0
            </button>
            <button type="button" data-color="gen" aria-pressed={state.generation} onClick={() => edit({ generation: true, eGen: state.eGen > 0 ? state.eGen : 50000 })}>
              ė_gen &gt; 0
            </button>
          </div>
          <div className="directions" role="group" aria-label="Heat transfer direction">
            {directionsFor(state.coordinate, state.dimension).map((direction) => (
              <button
                key={direction}
                type="button"
                className="dir"
                data-axis={direction.slice(1)}
                aria-pressed={state.directions.includes(direction)}
                onClick={() => toggleDirection(direction)}
              >
                {directionLabel(direction)}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="hero">
        {state.coordinate === 'cartesian' && state.dimension === '1D' && (
          <WallDiagram
            dimension={state.dimension}
            directions={state.directions}
            generation={state.generation}
            eGen={state.eGen}
            k={state.k}
            L={state.L}
            left={state.left}
            right={state.right}
            selectedFace={state.selectedFace}
            temperatures={temperatures}
            fluxSense={fluxSense}
            onSelectFace={selectFace}
          />
        )}
        {state.coordinate === 'cartesian' && state.dimension !== '1D' && (
          <BlockScene
            dimension={state.dimension}
            directions={state.directions}
            generation={state.generation}
            L={state.L}
            H={state.H}
            W={state.W}
            left={state.left}
            right={state.right}
            bottom={state.bottom}
            top={state.top}
            back={state.back}
            front={state.front}
            selectedFace={state.selectedFace}
            onSelectFace={selectFace}
          />
        )}
        {state.coordinate !== 'cartesian' && (
          <RadialDiagram
            coordinate={state.coordinate}
            dimension={state.dimension}
            directions={state.directions}
            geometry={state.geometry === 'solid' ? 'solid' : 'hollow'}
            generation={state.generation}
            eGen={state.eGen}
            k={state.k}
            r1={state.r1}
            r2={state.r2}
            left={state.left}
            right={state.right}
            bottom={state.bottom}
            top={state.top}
            back={state.back}
            front={state.front}
            faces={visibleFaces}
            selectedFace={state.selectedFace}
            temperatures={temperatures}
            fluxSense={fluxSense}
            onSelectFace={selectFace}
          />
        )}
        {!state.steady && transientSolution ? (
          <TransientPlot
            solution={transientSolution}
            time={state.time}
            timeMax={timeMax}
            onTime={(time) => setState((current) => ({ ...current, time, presetId: null }))}
            integrable={gate.ok}
            reason={gate.reason}
          />
        ) : plate && solution2D ? (
          <FieldPlot
            problem={problem}
            solution={solution2D}
            integrable={gate.ok}
            reason={gate.reason}
            nTerms={nTerms}
            sliceY={sliceY}
            referenceC2={state.referenceC2}
            onTerms={setNTerms}
            onSliceY={setSliceY}
            onReferenceC2={(referenceC2) => setState((current) => ({ ...current, referenceC2 }))}
          />
        ) : block && solution3D ? (
          <FieldPlot3D
            problem={problem}
            solution={solution3D}
            integrable={gate.ok}
            reason={gate.reason}
            nTerms={nTerms3}
            plane={slicePlane}
            station={sliceStation}
            referenceC2={state.referenceC2}
            onTerms={setNTerms3}
            onPlane={(plane) => {
              setSlicePlane(plane);
              if (plane === 'xy') setSliceStation(state.W / 2);
              else if (plane === 'xz') setSliceStation(state.H / 2);
              else setSliceStation(state.L / 2);
            }}
            onStation={setSliceStation}
            onReferenceC2={(referenceC2) => setState((current) => ({ ...current, referenceC2 }))}
          />
        ) : radialMulti && radialSolution ? (
          <RadialFieldPlot
            problem={problem}
            solution={radialSolution}
            integrable={gate.ok}
            reason={gate.reason}
            nTerms={nTerms}
            slice={sliceY}
            referenceC2={state.referenceC2}
            onTerms={setNTerms}
            onSlice={setSliceY}
            onReferenceC2={(referenceC2) => setState((current) => ({ ...current, referenceC2 }))}
          />
        ) : (
          <TemperaturePlot
            problem={problem}
            solution={solution}
            integrable={gate.ok}
            reason={gate.reason}
            referenceC2={state.referenceC2}
            onReferenceC2={(referenceC2) => setState((current) => ({ ...current, referenceC2 }))}
          />
        )}
      </section>

      <section className="params" aria-label="Body properties">
        {state.coordinate === 'cartesian' ? (
          <>
            <NumberField
              label={state.dimension === '1D' ? 'thickness' : 'length'}
              symbol="L"
              value={state.L}
              unit="m"
              min={0.02}
              max={0.4}
              step={0.005}
              decimals={3}
              onChange={(L) => edit({ L })}
            />
            {state.dimension !== '1D' && (
              <NumberField
                label="height"
                symbol="H"
                value={state.H}
                unit="m"
                min={0.02}
                max={0.4}
                step={0.005}
                decimals={3}
                onChange={(H) => edit({ H })}
              />
            )}
            {state.dimension === '3D' && (
              <NumberField
                label="depth"
                symbol="W"
                value={state.W}
                unit="m"
                min={0.02}
                max={0.4}
                step={0.005}
                decimals={3}
                onChange={(W) => edit({ W })}
              />
            )}
          </>
        ) : state.geometry === 'solid' ? (
          <NumberField
            label="outer radius"
            symbol={'r_0'}
            value={state.r2}
            unit="m"
            min={0.005}
            max={0.3}
            step={0.005}
            decimals={3}
            onChange={(r2) => edit({ r2 })}
          />
        ) : (
          <>
            <NumberField
              label="inner radius"
              symbol={'r_1'}
              value={state.r1}
              unit="m"
              min={0.005}
              max={0.2}
              step={0.005}
              decimals={3}
              onChange={(r1) => edit({ r1, r2: Math.max(state.r2, r1 + 0.005) })}
            />
            <NumberField
              label="outer radius"
              symbol={'r_2'}
              value={state.r2}
              unit="m"
              min={0.01}
              max={0.3}
              step={0.005}
              decimals={3}
              onChange={(r2) => edit({ r2, r1: Math.min(state.r1, r2 - 0.005) })}
            />
          </>
        )}
        {state.coordinate === 'cylindrical' && state.dimension !== '1D' && state.radialPlane === 'rz' && (
          <NumberField
            label="cylinder length"
            symbol="H"
            value={state.H}
            unit="m"
            min={0.02}
            max={0.4}
            step={0.005}
            decimals={3}
            onChange={(H) => edit({ H })}
          />
        )}
        {state.coordinate === 'cylindrical' && state.dimension === '3D' && (
          <NumberField
            label="cylinder length"
            symbol="H"
            value={state.H}
            unit="m"
            min={0.02}
            max={0.4}
            step={0.005}
            decimals={3}
            onChange={(H) => edit({ H })}
          />
        )}
        {state.coordinate !== 'cartesian' && state.dimension !== '1D' && (
          <NumberField
            label="sector angle"
            symbol={'\\Phi'}
            value={(state.phiMax * 180) / Math.PI}
            unit="deg"
            min={30}
            max={360}
            step={5}
            decimals={0}
            onChange={(degrees) => edit({ phiMax: (degrees * Math.PI) / 180 })}
          />
        )}
        {state.coordinate === 'spherical' && state.dimension !== '1D' && (
          <NumberField
            label="polar angle"
            symbol={'\\Theta'}
            value={(state.thetaMax * 180) / Math.PI}
            unit="deg"
            min={30}
            max={180}
            step={5}
            decimals={0}
            onChange={(degrees) => edit({ thetaMax: (degrees * Math.PI) / 180 })}
          />
        )}
        {state.coordinate === 'spherical' && state.dimension !== '1D' && state.right.type === 'temperature' && state.thetaMax > Math.PI - 1e-6 && (
          <NumberField
            label="polar variation"
            symbol={'\\Delta T_\\theta'}
            value={state.polarAmp}
            unit="°C"
            min={-80}
            max={80}
            step={1}
            decimals={0}
            onChange={(polarAmp) => edit({ polarAmp })}
          />
        )}
        {state.coordinate === 'spherical' && state.dimension === '3D' && state.right.type === 'temperature' && state.thetaMax > Math.PI - 1e-6 && (
          <NumberField
            label="azimuth variation"
            symbol={'\\Delta T_\\phi'}
            value={state.azimuthAmp}
            unit="°C"
            min={-80}
            max={80}
            step={1}
            decimals={0}
            onChange={(azimuthAmp) => edit({ azimuthAmp })}
          />
        )}
        <NumberField
          label="conductivity"
          symbol="k"
          value={state.k}
          unit="W/m·°C"
          min={0.2}
          max={80}
          step={0.1}
          decimals={2}
          onChange={(k) => edit({ k })}
        />
        {!state.steady && (
          <>
            <NumberField label="initial temperature" symbol="T_i" value={state.Ti} unit="°C" min={-20} max={400} step={1} decimals={0} onChange={(Ti) => edit({ Ti })} />
            <NumberField label="density" symbol={'\\rho'} value={state.rho} unit="kg/m³" min={200} max={12000} step={10} decimals={0} onChange={(rho) => edit({ rho })} />
            <NumberField label="specific heat" symbol="c_p" value={state.cp} unit="J/kg·°C" min={100} max={4500} step={10} decimals={0} onChange={(cp) => edit({ cp })} />
            <NumberField label="time" symbol="t" value={state.time} unit="s" min={0} max={20000} step={1} decimals={0} onChange={(time) => edit({ time })} />
          </>
        )}
        <NumberField
          label="generation"
          symbol={'\\dot{e}_{\\text{gen}}'}
          value={state.eGen}
          unit="W/m³"
          min={0}
          max={400000}
          step={1000}
          decimals={0}
          disabled={!state.generation}
          onChange={(eGen) => edit({ eGen })}
        />
      </section>

      {!state.steady && (
        <section className="assumption-row" aria-label="Transient method">
          {(
            [
              ['auto', 'Auto'],
              ['lumped', 'Lumped'],
              ['series', 'Series'],
              ['one-term', 'One-term'],
              ['semi-infinite', 'Semi-infinite'],
            ] as const
          ).map(([method, label]) => (
            <button
              key={method}
              type="button"
              className="dir"
              aria-pressed={state.transientMethod === method}
              onClick={() =>
                edit({
                  transientMethod: method,
                  semiInfinite: method === 'semi-infinite',
                  dimension: method === 'semi-infinite' ? '1D' : state.dimension,
                  coordinate: method === 'semi-infinite' ? 'cartesian' : state.coordinate,
                })
              }
            >
              {label}
            </button>
          ))}
        </section>
      )}

      <EquationCard
        mode={state.mode}
        assumptions={assumptions}
        selectedTerm={state.selectedTerm}
        onSelectTerm={(selectedTerm) => setState((current) => ({ ...current, selectedTerm }))}
      />

      <section className="bc-grid" data-faces={visibleFaces.length}>
        {visibleFaces.map((face) => (
          <BcCard
            key={face}
            face={face}
            coordinate={state.coordinate}
            geometry={state.geometry}
            dimension={state.dimension}
            query={faceQuery}
            bc={state[face]}
            selected={state.selectedFace === face}
            onChange={(bc) => edit({ [face]: bc, selectedFace: face })}
          />
        ))}
      </section>

      <DerivationPanel derivation={derivation} />

      <footer className="colophon">
        Notation follows Yunus A. Çengel, <em>Heat and Mass Transfer</em>. Closed form covers the steady constant-k plane wall, cylinder, and sphere, the Cartesian rectangle and block, the steady cylindrical and spherical series where those eigenfunctions apply, and the transient cases Çengel treats with lumped analysis, a series, a complementary error function, or a product solution. Q̇ is in watts, q̇ in W/m², ė_gen in W/m³.
      </footer>
    </div>
  );
}
