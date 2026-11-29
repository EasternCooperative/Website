import { describe, expect, it } from 'vitest';
import { MAX_SPEED, MIN_SPEED, NOTES, RESOLVE_DEPTH, loudness, noteFor } from './marbleSound';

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

  it('climbs the major scale as marbles fall, one step at a time', () => {
    const heard = [0, 0.12, 0.23, 0.34, 0.45, 0.56, 0.67, 0.78].map(noteFor);
    expect(heard).toEqual(NOTES);
    for (let i = 1; i < NOTES.length; i++) expect(NOTES[i]).toBeGreaterThan(NOTES[i - 1]);
  });

  it('resolves on the high do for everything at the bottom', () => {
    for (const d of [RESOLVE_DEPTH, 0.9, 1, 5]) expect(noteFor(d)).toBe(NOTES[7]);
    expect(NOTES[7]).toBeCloseTo(NOTES[0] * 2, 0);
  });

  it('copes with bad depths', () => {
    expect(noteFor(Number.NaN)).toBe(NOTES[0]);
    expect(noteFor(-1)).toBe(NOTES[0]);
  });
});
