function trimZeros(value: string): string {
  if (!value.includes('.')) return value;
  return value.replace(/\.?0+$/, '');
}

/** Plain readout for inputs and labels. */
export function formatPlain(value: number, decimals?: number): string {
  if (!Number.isFinite(value)) return '—';
  if (Math.abs(value) < 1e-12) return '0';
  if (decimals !== undefined) return trimZeros(value.toFixed(decimals));
  const abs = Math.abs(value);
  if (abs >= 10000) {
    return value.toExponential(2).replace('e+', 'e');
  }
  if (abs >= 100) return trimZeros(value.toFixed(1));
  if (abs >= 1) return trimZeros(value.toFixed(2));
  if (abs >= 0.01) return trimZeros(value.toFixed(3));
  return value.toExponential(2);
}

/** KaTeX-ready number. Large magnitudes use scientific notation. */
export function formatKatex(value: number): string {
  if (!Number.isFinite(value)) return '\\text{—}';
  if (Math.abs(value) < 1e-9) return '0';
  const negative = value < 0;
  const abs = Math.abs(value);
  const sign = negative ? '-' : '';
  if (abs >= 10000 || abs < 0.01) {
    const exp = Math.floor(Math.log10(abs));
    const mant = abs / 10 ** exp;
    return `${sign}${trimZeros(mant.toFixed(3))}\\times 10^{${exp}}`;
  }
  const digits = abs >= 100 ? 2 : abs >= 1 ? 3 : 4;
  return sign + trimZeros(abs.toFixed(digits));
}

export function polynomialTex(terms: { coef: number; basis: string }[]): string {
  const pieces: string[] = [];
  for (const { coef, basis } of terms) {
    if (!Number.isFinite(coef) || Math.abs(coef) < 1e-8) continue;
    const negative = coef < 0;
    const mag = Math.abs(coef);
    const magTex = formatKatex(mag);
    const core = basis === '' ? magTex : Math.abs(mag - 1) < 1e-8 ? basis : `${magTex}\\,${basis}`;
    if (pieces.length === 0) {
      pieces.push(negative ? `-${core}` : core);
    } else if (negative) {
      pieces.push(`- ${core}`);
    } else {
      pieces.push(`+ ${core}`);
    }
  }
  return pieces.join(' ') || '0';
}
