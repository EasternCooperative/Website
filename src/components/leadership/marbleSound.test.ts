import { describe, expect, it } from 'vitest';
import { MAX_SPEED, MIN_SPEED, NOTES, loudness, noteFor } from './marbleSound';

describe('marble sound', () => {
  it('stays silent for resting contact and bad input', () => {
    expect(loudness(0)).toBe(0);
    expect(loudness(MIN_SPEED - 0.1)).toBe(0);
    expect(loudness(Number.NaN)).toBe(0);
  });

  it('gets louder with speed, up to a ceiling of 1', () => {
    expect(loudness(MIN_SPEED + 1)).toBeGreaterThan(0);
    expect(loudness(5)).toBeGreaterThan(loudness(3));
    expect(loudness(MAX_SPEED)).toBe(1);
    expect(loudness(MAX_SPEED * 10)).toBe(1);
  });

  it('always picks a note from the scale', () => {
    for (const seed of [0, 1, 9, 10, 12345, -7, 3.9]) expect(NOTES).toContain(noteFor(seed));
  });
});
