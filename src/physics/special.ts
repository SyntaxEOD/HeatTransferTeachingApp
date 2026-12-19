/**
 * Bessel functions, modified Bessel functions, and Legendre polynomials.
 * These are the radial and angular factors that appear after the heat
 * equation is separated in cylindrical or spherical coordinates.
 *
 * Series are used for moderate arguments. Large arguments use the standard
 * asymptotic forms so a teaching plot stays finite.
 */

const EULER = 0.5772156649015329;

function factorial(n: number): number {
  let value = 1;
  for (let i = 2; i <= n; i++) value *= i;
  return value;
}

function besselJSeries(order: number, x: number): number {
  const half = x / 2;
  let term = 1;
  for (let i = 1; i <= order; i++) term *= half / i;
  let sum = term;
  for (let k = 1; k < 80; k++) {
    term *= (-half * half) / (k * (k + order));
    sum += term;
    if (Math.abs(term) < 1e-16 * Math.abs(sum)) break;
  }
  return sum;
}

function besselY0Series(x: number): number {
  const j0 = besselJSeries(0, x);
  const half = x / 2;
  let term = 1;
  let harmonic = 0;
  let sum = 0;
  for (let k = 1; k < 80; k++) {
    harmonic += 1 / k;
    term *= (-half * half) / (k * k);
    sum += harmonic * term;
    if (Math.abs(term) < 1e-16) break;
  }
  return (2 / Math.PI) * ((Math.log(x / 2) + EULER) * j0 - sum);
}

function besselY1Series(x: number): number {
  // Recurrence from the Wronskian is unstable at small x; use the series.
  const half = x / 2;
  let harmonic0 = 0;
  let harmonic1 = 1;
  let sum = 0;
  // Y1(x) = (2/π) J1(x) ln(x/2) − (1/π)(2/x) − (1/π) Σ ...
  // Direct power series:
  // Y1(x) = (2/π) J1(x) ln(x/2) − (2/(π x)) − (x/(2π)) Σ_{k=0} (−1)^k (H_k + H_{k+1}) (x/2)^{2k} / (k! (k+1)!)
  const j1 = besselJSeries(1, x);
  let poch = 1; // k! (k+1)!
  let power = 1;
  let sign = 1;
  for (let k = 0; k < 80; k++) {
    if (k > 0) {
      poch *= k * (k + 1);
      power *= half * half;
      sign = -sign;
      harmonic0 += 1 / k;
      harmonic1 += 1 / (k + 1);
    }
    const piece = sign * (harmonic0 + harmonic1) * power / poch;
    sum += piece;
    if (k > 2 && Math.abs(piece) < 1e-16) break;
  }
  return (2 / Math.PI) * j1 * Math.log(x / 2) - 2 / (Math.PI * x) - (x / (2 * Math.PI)) * sum;
}

function asymptoticJ(order: number, x: number): number {
  const mu = 4 * order * order;
  const chi = x - (order / 2 + 0.25) * Math.PI;
  const p =
    1 -
    ((mu - 1) * (mu - 9)) / (2 * (8 * x) * (8 * x)) +
    ((mu - 1) * (mu - 9) * (mu - 25) * (mu - 49)) / (24 * Math.pow(8 * x, 4));
  const q = (mu - 1) / (8 * x) - ((mu - 1) * (mu - 9) * (mu - 25)) / (6 * Math.pow(8 * x, 3));
  return Math.sqrt(2 / (Math.PI * x)) * (p * Math.cos(chi) - q * Math.sin(chi));
}

function asymptoticY(order: number, x: number): number {
  const mu = 4 * order * order;
  const chi = x - (order / 2 + 0.25) * Math.PI;
  const p =
    1 -
    ((mu - 1) * (mu - 9)) / (2 * (8 * x) * (8 * x)) +
    ((mu - 1) * (mu - 9) * (mu - 25) * (mu - 49)) / (24 * Math.pow(8 * x, 4));
  const q = (mu - 1) / (8 * x) - ((mu - 1) * (mu - 9) * (mu - 25)) / (6 * Math.pow(8 * x, 3));
  return Math.sqrt(2 / (Math.PI * x)) * (p * Math.sin(chi) + q * Math.cos(chi));
}

function logGamma(z: number): number {
  const cof = [
    76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155,
    0.1208650973866179e-2, -0.5395239384953e-5,
  ];
  let x = z;
  let y = z;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (const c of cof) {
    y += 1;
    ser += c / y;
  }
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

function gamma(z: number): number {
  if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
  return Math.exp(logGamma(z));
}

function besselJSeriesNu(order: number, x: number): number {
  const half = x / 2;
  let term = half ** order / gamma(order + 1);
  let sum = term;
  for (let k = 1; k < 90; k++) {
    term *= (-half * half) / (k * (k + order));
    sum += term;
    if (Math.abs(term) < 1e-15 * (Math.abs(sum) + 1e-30)) break;
  }
  return sum;
}

/** Bessel function of the first kind for a real order, including a sector order nπ/Φ. */
export function besselJnu(order: number, x: number): number {
  if (Math.abs(order - Math.round(order)) < 1e-12) return besselJ(Math.round(order), x);
  if (x === 0) return order > 0 ? 0 : order === 0 ? 1 : Number.POSITIVE_INFINITY;
  if (x < 0) return Number.NaN;
  if (x > 18 + Math.abs(order)) return asymptoticJ(order, x);
  return besselJSeriesNu(order, x);
}

/** Bessel function of the second kind for a real order. */
export function besselYnu(order: number, x: number): number {
  if (Math.abs(order - Math.round(order)) < 1e-10) return besselY(Math.round(order), x);
  if (!(x > 0)) return Number.NEGATIVE_INFINITY;
  if (x > 18 + Math.abs(order)) return asymptoticY(order, x);
  const sine = Math.sin(order * Math.PI);
  return (besselJnu(order, x) * Math.cos(order * Math.PI) - besselJnu(-order, x)) / sine;
}

function modifiedISeriesNu(order: number, x: number): number {
  const half = x / 2;
  let term = half ** order / gamma(order + 1);
  let sum = term;
  for (let k = 1; k < 90; k++) {
    term *= (half * half) / (k * (k + order));
    sum += term;
    if (Math.abs(term) < 1e-15 * (Math.abs(sum) + 1e-30)) break;
  }
  return sum;
}

/** Modified Bessel I_ν. scaled returns e^(−x) I_ν(x). */
export function besselInu(order: number, x: number, scaled = false): number {
  if (Math.abs(order - Math.round(order)) < 1e-12) return besselI(Math.round(order), x, scaled);
  const ax = Math.abs(x);
  if (ax === 0) return order === 0 ? 1 : 0;
  let value: number;
  if (ax < 22 + Math.abs(order)) {
    value = modifiedISeriesNu(order, ax);
    if (scaled) value *= Math.exp(-ax);
  } else {
    const mu = 4 * order * order;
    let term = 1;
    let sum = 1;
    for (let k = 1; k < 12; k++) {
      term *= -(mu - (2 * k - 1) * (2 * k - 1)) / (k * 8 * ax);
      sum += term;
    }
    const scaledValue = sum / Math.sqrt(2 * Math.PI * ax);
    value = scaled ? scaledValue : scaledValue * Math.exp(ax);
  }
  return value;
}

/** Modified Bessel K_ν. scaled returns e^x K_ν(x). */
export function besselKnu(order: number, x: number, scaled = false): number {
  const nu = Math.abs(order);
  if (Math.abs(nu - Math.round(nu)) < 1e-10) return besselK(Math.round(nu), x, scaled);
  order = nu;
  if (!(x > 0)) return Number.POSITIVE_INFINITY;
  let value: number;
  if (x < 16 + Math.abs(order)) {
    const sine = Math.sin(order * Math.PI);
    value = (Math.PI / 2) * (besselInu(-order, x) - besselInu(order, x)) / sine;
    if (scaled) value *= Math.exp(x);
  } else {
    const mu = 4 * order * order;
    let term = 1;
    let sum = 1;
    for (let k = 1; k < 12; k++) {
      term *= (mu - (2 * k - 1) * (2 * k - 1)) / (k * 8 * x);
      sum += term;
    }
    const scaledValue = sum * Math.sqrt(Math.PI / (2 * x));
    value = scaled ? scaledValue : scaledValue * Math.exp(-x);
  }
  return value;
}

/** Bessel function of the first kind, integer order. */
export function besselJ(order: number, x: number): number {
  const n = Math.abs(Math.round(order));
  if (x === 0) return n === 0 ? 1 : 0;
  const sign = x < 0 ? (n % 2 === 0 ? 1 : -1) : 1;
  const ax = Math.abs(x);
  if (ax > 18 + n) return sign * asymptoticJ(n, ax);
  if (n === 0) return sign * besselJSeries(0, ax);
  if (n === 1) return sign * besselJSeries(1, ax);
  // Upward recurrence is unstable; use Miller downward recurrence.
  const start = n + Math.floor(Math.sqrt(40 * n) + 12);
  let jp = 0;
  let j = 1e-30;
  let saved = 0;
  for (let m = start; m >= 0; m--) {
    const jm = (2 * (m + 1) * j) / ax - jp;
    jp = j;
    j = jm;
    if (m === n) saved = j;
    if (Math.abs(j) > 1e12) {
      j *= 1e-12;
      jp *= 1e-12;
      saved *= 1e-12;
    }
  }
  const scale = besselJSeries(0, ax) / j;
  return sign * saved * scale;
}

/** Bessel function of the second kind, integer order. x must be positive. */
export function besselY(order: number, x: number): number {
  const n = Math.abs(Math.round(order));
  if (!(x > 0)) return Number.NEGATIVE_INFINITY;
  if (x > 18 + n) return asymptoticY(n, x);
  let y0 = besselY0Series(x);
  if (n === 0) return y0;
  // Wronskian: J1 Y0 − J0 Y1 = 2/(π x). Use it when J0 is not near a zero.
  const j0 = besselJ(0, x);
  let y1 =
    Math.abs(j0) > 0.05
      ? (besselJ(1, x) * y0 - 2 / (Math.PI * x)) / j0
      : besselY1Series(x);
  if (n === 1) return y1;
  for (let m = 1; m < n; m++) {
    const y2 = (2 * m * y1) / x - y0;
    y0 = y1;
    y1 = y2;
  }
  return y1;
}

function besselISeries(order: number, x: number): number {
  const half = x / 2;
  let term = 1;
  for (let i = 1; i <= order; i++) term *= half / i;
  let sum = term;
  for (let k = 1; k < 80; k++) {
    term *= (half * half) / (k * (k + order));
    sum += term;
    if (Math.abs(term) < 1e-16 * Math.abs(sum)) break;
  }
  return sum;
}

/** Modified Bessel function of the first kind. Returns exp(-|x|) I_n(x) when scaled. */
export function besselI(order: number, x: number, scaled = false): number {
  const n = Math.abs(Math.round(order));
  const ax = Math.abs(x);
  if (ax === 0) return n === 0 ? 1 : 0;
  let value: number;
  if (ax < 18 + n) {
    value = besselISeries(n, ax);
    if (scaled) value *= Math.exp(-ax);
  } else {
    // Asymptotic expansion of exp(-x) I_n(x)
    const mu = 4 * n * n;
    let term = 1;
    let sum = 1;
    for (let k = 1; k < 12; k++) {
      term *= -(mu - (2 * k - 1) * (2 * k - 1)) / (k * 8 * ax);
      sum += term;
    }
    const scaledValue = sum / Math.sqrt(2 * Math.PI * ax);
    value = scaled ? scaledValue : scaledValue * Math.exp(ax);
  }
  if (x < 0 && n % 2 === 1) value = -value;
  return value;
}

function besselK0Series(x: number): number {
  const i0 = besselISeries(0, x);
  const half = x / 2;
  let term = 1;
  let harmonic = 0;
  let sum = 0;
  for (let k = 1; k < 80; k++) {
    harmonic += 1 / k;
    term *= (half * half) / (k * k);
    sum += harmonic * term;
    if (term < 1e-16 * (Math.abs(sum) + 1)) break;
  }
  return -(Math.log(x / 2) + EULER) * i0 + sum;
}

/** Modified Bessel function of the second kind. Returns exp(x) K_n(x) when scaled. */
export function besselK(order: number, x: number, scaled = false): number {
  const n = Math.abs(Math.round(order));
  if (!(x > 0)) return Number.POSITIVE_INFINITY;
  let value: number;
  if (x < 12 + n) {
    let k0 = besselK0Series(x);
    if (n === 0) value = k0;
    else {
      const i0 = besselISeries(0, x);
      // Wronskian: I0 K1 + I1 K0 = 1/x.
      let k1 = (1 / x - besselISeries(1, x) * k0) / i0;
      if (n === 1) value = k1;
      else {
        for (let m = 1; m < n; m++) {
          const k2 = k0 + (2 * m * k1) / x;
          k0 = k1;
          k1 = k2;
        }
        value = k1;
      }
    }
    if (scaled) value *= Math.exp(x);
  } else {
    const mu = 4 * n * n;
    let term = 1;
    let sum = 1;
    for (let k = 1; k < 12; k++) {
      term *= (mu - (2 * k - 1) * (2 * k - 1)) / (k * 8 * x);
      sum += term;
    }
    const scaledValue = (sum * Math.sqrt(Math.PI / (2 * x)));
    value = scaled ? scaledValue : scaledValue * Math.exp(-x);
  }
  return value;
}

/** Legendre polynomial P_n(x) by Bonnet's recurrence. */
export function legendreP(n: number, x: number): number {
  if (n <= 0) return 1;
  if (n === 1) return x;
  let p0 = 1;
  let p1 = x;
  for (let k = 1; k < n; k++) {
    const p2 = ((2 * k + 1) * x * p1 - k * p0) / (k + 1);
    p0 = p1;
    p1 = p2;
  }
  return p1;
}

/** Derivative dP_n/dx. */
export function legendreDp(n: number, x: number): number {
  if (n <= 0) return 0;
  if (Math.abs(Math.abs(x) - 1) < 1e-14) {
    const sign = x > 0 ? 1 : n % 2 === 0 ? -1 : 1;
    return sign * (n * (n + 1)) / 2 * (x > 0 || n % 2 === 1 ? 1 : 1);
  }
  return (n * (legendreP(n - 1, x) - x * legendreP(n, x))) / (1 - x * x);
}

/**
 * Associated Legendre function P_n^m(x), Condon–Shortley phase included,
 * matching the usual spherical-harmonic convention.
 */
export function assocLegendre(n: number, m: number, x: number): number {
  const order = Math.abs(m);
  if (order > n) return 0;
  let pmm = 1;
  if (order > 0) {
    const somx2 = Math.sqrt(Math.max(0, (1 - x) * (1 + x)));
    let fact = 1;
    for (let i = 1; i <= order; i++) {
      pmm *= -fact * somx2;
      fact += 2;
    }
  }
  if (n === order) return m < 0 ? signedNegativeM(n, order, pmm) : pmm;
  let pmmp1 = x * (2 * order + 1) * pmm;
  if (n === order + 1) return m < 0 ? signedNegativeM(n, order, pmmp1) : pmmp1;
  let pll = 0;
  for (let ell = order + 2; ell <= n; ell++) {
    pll = (x * (2 * ell - 1) * pmmp1 - (ell + order - 1) * pmm) / (ell - order);
    pmm = pmmp1;
    pmmp1 = pll;
  }
  return m < 0 ? signedNegativeM(n, order, pll) : pll;
}

function signedNegativeM(n: number, m: number, positive: number): number {
  const sign = m % 2 === 0 ? 1 : -1;
  return (sign * factorial(n - m) * positive) / factorial(n + m);
}

/** Real spherical harmonic factor without the 1/√(2π) azimuthal normalisation; uses P_n^m. */
export function sphericalHarmonic(n: number, m: number, theta: number, phi: number): number {
  const absM = Math.abs(m);
  const norm = Math.sqrt(((2 * n + 1) * factorial(n - absM)) / (4 * Math.PI * factorial(n + absM)));
  const angular = norm * assocLegendre(n, absM, Math.cos(theta));
  if (m > 0) return Math.SQRT2 * angular * Math.cos(m * phi);
  if (m < 0) return Math.SQRT2 * angular * Math.sin(absM * phi);
  return angular;
}
