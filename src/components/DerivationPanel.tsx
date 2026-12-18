import type { Derivation, StruckTerm } from '../physics/derive';
import { MathBlock, Prose, Tex } from './Tex';

function StruckEquation({ terms }: { terms: StruckTerm[] }) {
  return (
    <div className="term-row struck-equation" role="img" aria-label="Full heat equation with dropped terms struck through">
      {terms.map((term, index) => (
        <span key={`${term.tex}-${index}`} className={term.dropped ? 'term is-dropped' : 'term'}>
          {term.joiner && <span className="joiner">{term.joiner === '-' ? '−' : term.joiner}</span>}
          <span className="term-math">
            <span className={term.dropped ? 'term-tex is-faded' : 'term-tex'}>
              <Tex math={term.tex} />
            </span>
            {term.dropped && (
              <svg className="term-slash" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <line x1="6" y1="10" x2="94" y2="90" />
              </svg>
            )}
          </span>
          {term.dropped && <span className="to-zero">→ 0</span>}
        </span>
      ))}
    </div>
  );
}

export function DerivationPanel({ derivation }: { derivation: Derivation }) {
  return (
    <section className="card derivation">
      <header className="card-head">
        <p className="kicker">Integration</p>
        <h2>Step-by-step T({derivation.variable})</h2>
        <p className="lede">
          {derivation.variable.includes('t')
            ? 'From the full heat equation, with dropped terms struck through, to the transient temperature. The initial condition and each surface condition are written in mathematical form, and the method is the one Çengel uses for that case.'
            : derivation.variable === 'x, y, z'
            ? 'From the full heat equation, with dropped terms struck through, to the double series for T(x, y, z). Each face is written as a function of the two coordinates on that face, with the Fourier sign of that face.'
            : derivation.variable === 'x, y'
              ? 'From the full heat equation, with dropped terms struck through, to the series for T(x, y). Each edge is written as a function of the coordinate along that edge, with the Fourier sign of that face.'
              : derivation.variable === 'r'
              ? 'Five steps from the reduced ODE to the temperature and the heat flux. Signs are the same ones on the boundary cards.'
              : `From the full heat equation, with dropped terms struck through, to the series for T(${derivation.variable}). Each surface is written with the Fourier sign of that face.`}
        </p>
      </header>
      {!derivation.available && <p className="banner note">{derivation.reason}</p>}
      {derivation.available && (
        <ol className="steps">
          {derivation.steps.map((step) => (
            <li key={step.id}>
              <span className="step-index">{step.index}</span>
              <div>
                <h3>{step.title}</h3>
                <p><Prose text={step.prose} /></p>
                {step.struck && <StruckEquation terms={step.struck} />}
                {step.math.map((math, index) => (
                  <MathBlock key={`${step.id}-${index}`} math={math} />
                ))}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
