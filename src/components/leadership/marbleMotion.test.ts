import { describe, expect, it } from 'vitest';
import { DEAD_ZONE, FULL_TILT, MAX_SIDEWAYS, gravityX, shakeStrength } from './marbleMotion';

describe('gravityX', () => {
  it('ignores a phone held roughly straight and bad readings', () => {
    expect(gravityX(0)).toBe(0);
    expect(gravityX(DEAD_ZONE)).toBe(0);
    expect(gravityX(null)).toBe(0);
    expect(gravityX(Number.NaN)).toBe(0);
  });
  it('leans with the phone, either way, up to a ceiling', () => {
    expect(gravityX(20)).toBeGreaterThan(0);
    expect(gravityX(-20)).toBe(-gravityX(20));
    expect(gravityX(FULL_TILT)).toBeCloseTo(MAX_SIDEWAYS);
    expect(gravityX(179)).toBeCloseTo(MAX_SIDEWAYS);
  });
});

describe('shakeStrength', () => {
  it('is zero for carrying the phone around', () => {
    expect(shakeStrength({ acceleration: { x: 1, y: 2, z: 1 } })).toBe(0);
    expect(shakeStrength({})).toBe(0);
  });
  it('grows with the shake and caps at 1', () => {
    const hard = shakeStrength({ acceleration: { x: 20, y: 0, z: 0 } });
    expect(hard).toBeGreaterThan(shakeStrength({ acceleration: { x: 12, y: 0, z: 0 } }));
    expect(shakeStrength({ acceleration: { x: 99, y: 0, z: 0 } })).toBe(1);
  });
  it('falls back to the reading that includes gravity', () => {
    expect(shakeStrength({ acceleration: null, accelerationIncludingGravity: { x: 9.8, y: 0, z: 0 } })).toBe(0);
    expect(shakeStrength({ acceleration: null, accelerationIncludingGravity: { x: 0, y: 0, z: 35 } })).toBeGreaterThan(
      0
    );
  });
});
