import type { Derivation } from '../physics/derive';
import { MathBlock, Prose } from './Tex';

export function DerivationPanel({ derivation }: { derivation: Derivation }) {
  return (
    <section className="card derivation">
      <header className="card-head">
        <p className="kicker">Integration</p>
        <h2>Step-by-step T({derivation.variable})</h2>
        <p className="lede">
          {derivation.variable === 'x, y'
            ? 'From the reduced equation to the series for T(x, y). Signs are the same ones on the boundary cards.'
            : 'Five steps from the reduced ODE to the temperature and the heat flux. Signs are the same ones on the boundary cards.'}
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
