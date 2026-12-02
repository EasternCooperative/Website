import { describe, expect, it } from 'vitest';
import { PROGRAMS, programFor } from '../../scripts/lib/program-mapping.mjs';

describe('program mapping', () => {
  it.each([
    ['Evening Sing', 'Evening Sing Coordinator'],
    ['Evening Program and Evening Sing', 'Evening Sing Coordinator'], // really two roles: a person reviews it
    ['Late Night Dances', 'Late Night Coordinator'],
    ['Closing Program', 'Closing Program Coordinator'],
    ['Programs for All', 'Programs for All Coordinator'],
    ['Live Music', 'Live Music Coordinator'],
  ])('%s is a program', (name, coordinator) => {
    expect(programFor(name)?.name).toBe(coordinator);
  });

  it('leaves ordinary classes alone', () => {
    for (const name of ['Rounds and Canons', 'Contra Dance', 'Improv Games', '', undefined]) {
      expect(programFor(name)).toBeNull();
    }
  });

  it('only lists coordination activities', () => {
    expect(PROGRAMS.length).toBeGreaterThan(4);
    expect(PROGRAMS.every((p: { scope: string }) => p.scope === 'coordination')).toBe(true);
  });
});
