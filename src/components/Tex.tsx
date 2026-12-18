import katex from 'katex';

export function Tex({ math, display = false }: { math: string; display?: boolean }) {
  const html = katex.renderToString(math, {
    throwOnError: false,
    displayMode: display,
    output: 'html',
    strict: 'ignore',
    trust: false,
  });
  return <span className={display ? 'tex tex-display' : 'tex'} dangerouslySetInnerHTML={{ __html: html }} />;
}

export function MathBlock({ math }: { math: string }) {
  return (
    <div className="math-line">
      <Tex math={math} display />
    </div>
  );
}

/** Plain sentences with `$...$` spans rendered as inline KaTeX. */
export function Prose({ text }: { text: string }) {
  const parts = text.split(/(\$[^$]+\$)/g);
  return (
    <>
      {parts.map((part, index) => {
        if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
          return <Tex key={index} math={part.slice(1, -1)} />;
        }
        return <span key={index}>{part}</span>;
      })}
    </>
  );
}
