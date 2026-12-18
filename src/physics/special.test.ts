import { describe, expect, it } from 'vitest';
import { assocLegendre, besselI, besselJ, besselK, besselY, legendreP } from './special';

describe('special functions used by the radial series', () => {
  it('matches known Bessel values', () => {
    expect(besselJ(0, 0)).toBeCloseTo(1, 8);
    expect(besselJ(1, 0)).toBeCloseTo(0, 8);
    expect(besselJ(0, 1)).toBeCloseTo(0.7651976866, 6);
    expect(besselJ(1, 1)).toBeCloseTo(0.4400505857, 6);
    expect(besselJ(0, 2.4048255577)).toBeCloseTo(0, 5);
    expect(besselY(0, 1)).toBeCloseTo(0.0882569642, 5);
    expect(besselY(1, 1)).toBeCloseTo(-0.7812128213, 5);
  });

  it('matches known modified Bessel values', () => {
    expect(besselI(0, 0)).toBeCloseTo(1, 8);
    expect(besselI(0, 1)).toBeCloseTo(1.2660658778, 6);
    expect(besselI(1, 1)).toBeCloseTo(0.565159104, 6);
    expect(besselK(0, 1)).toBeCloseTo(0.4210244382, 5);
    expect(besselK(1, 1)).toBeCloseTo(0.6019072302, 5);
  });

  it('matches Legendre polynomials on the axis and the equator', () => {
    expect(legendreP(0, 0.3)).toBeCloseTo(1, 10);
    expect(legendreP(1, 0.3)).toBeCloseTo(0.3, 10);
    expect(legendreP(2, 0)).toBeCloseTo(-0.5, 10);
    expect(legendreP(3, 0)).toBeCloseTo(0, 10);
    expect(assocLegendre(1, 1, 0)).toBeCloseTo(-1, 8);
  });
});
