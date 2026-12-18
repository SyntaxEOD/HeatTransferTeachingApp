import type { Assumptions, EquationMode } from '../types';
import { controlVolumeTerms, differentialTerms, formNote, fourierLine, reducedTex, reductionSteps, type EquationTerm } from '../physics/equation';
import { MathBlock, Tex } from './Tex';

const COLOR: Record<EquationTerm['color'], string> = {
  x: 'x',
  y: 'y',
  z: 'z',
  gen: 'gen',
  time: 'time',
};

interface EquationCardProps {
  mode: EquationMode;
  assumptions: Assumptions;
  selectedTerm: string | null;
  onSelectTerm: (id: string | null) => void;
}

export function EquationCard({ mode, assumptions, selectedTerm, onSelectTerm }: EquationCardProps) {
  const terms = mode === 'differential' ? differentialTerms(assumptions) : controlVolumeTerms(assumptions);
  const active = terms.find((term) => term.id === selectedTerm) ?? null;
  const reduced = reducedTex(assumptions);
  const fourier = fourierLine(assumptions);

  return (
    <section className="card equation-card">
      <header className="card-head">
        <p className="kicker">{mode === 'differential' ? 'Differential heat equation' : 'Control-volume energy balance'}</p>
        <h2>{mode === 'differential' ? 'Which terms survive' : 'From the element to the PDE'}</h2>
        <p className="lede">
          Struck terms are the ones the assumptions remove. Tap any term to read why it stays or drops. The reduced equation is what you actually integrate.
        </p>
      </header>
      <p className="fourier-line">
        <Tex math={fourier.math} />
        <span>{fourier.note}</span>
      </p>
      <div className="term-row" role="group" aria-label="Equation terms">
        {terms.map((term) => (
          <button
            key={term.id}
            type="button"
            className={term.dropped ? 'term is-dropped' : 'term'}
            data-color={COLOR[term.color]}
            aria-pressed={selectedTerm === term.id}
            onClick={() => onSelectTerm(selectedTerm === term.id ? null : term.id)}
          >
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
          </button>
        ))}
      </div>
      {active && (
        <div className="term-explain" data-color={COLOR[active.color]}>
          <p className="kicker">{active.dropped ? 'Why this term drops' : 'Why this term stays'}</p>
          <h3>{active.title}</h3>
          <p>{active.reason}</p>
        </div>
      )}
      <div className="reduced">
        <p className="kicker">Reduced equation</p>
        <MathBlock math={reduced} />
        <p className="form-note">{formNote(assumptions)}</p>
      </div>
      {mode === 'control-volume' && (
        <ol className="reduction">
          {reductionSteps(assumptions).map((step, index) => (
            <li key={step.title}>
              <span>{index + 1}</span>
              <div>
                <h3>{step.title}</h3>
                <p>{step.prose}</p>
                <MathBlock math={step.tex} />
              </div>
            </li>
          ))}
        </ol>
      )}
      {mode === 'differential' && (
        <p className="form-note">
          This is the PDE after the control-volume limit and Fourier’s law. Switch to Control-volume energy balance to see the Taylor expansion that produces it.
        </p>
      )}
    </section>
  );
}
