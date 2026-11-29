import { describe, expect, it } from 'vitest';
import { gravityFrom, shakeStrength } from './marbleMotion';

describe('gravityFrom', () => {
  it('falls straight down when the phone is held upright', () => {
    expect(gravityFrom(70, 0)).toEqual({ x: 0, y: 1 });
  });
  it('falls toward the top when the phone is turned upside down', () => {
    expect(gravityFrom(-70, 0)).toEqual({ x: 0, y: -1 });
  });
  it('slides toward the low side when the phone is leant', () => {
    // Rolled so the right edge is low: gravity points right on the screen.
    const right = gravityFrom(60, 45) as { x: number; y: number };
    const left = gravityFrom(60, -45) as { x: number; y: number };
    expect(right.x).toBeGreaterThan(0);
    expect(left.x).toBe(-right.x);
    expect(Math.hypot(right.x, right.y)).toBeCloseTo(1);
  });
  it('turns with the screen in landscape', () => {
    // Phone on its left edge (landscape, angle 90): down on the page is the phone's -x.
    expect(gravityFrom(0, -80, 90)).toEqual({ x: 0, y: 1 });
    expect(gravityFrom(0, 80, 270)).toEqual({ x: 0, y: 1 });
  });
  it('has no opinion when the phone is flat or the reading is bad', () => {
    expect(gravityFrom(5, 3)).toBeNull();
    expect(gravityFrom(null, 0)).toBeNull();
    expect(gravityFrom(Number.NaN, 0)).toBeNull();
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
