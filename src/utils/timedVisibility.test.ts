// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { applyTimedVisibility } from './timedVisibility';

describe('applyTimedVisibility', () => {
  it('swaps content at the stated instant and not before', () => {
    document.body.innerHTML =
      '<span id="a" data-hide-at="100">Open</span><span id="b" data-show-at="100" hidden></span>';
    const a = document.getElementById('a')!;
    const b = document.getElementById('b')!;

    applyTimedVisibility(99);
    expect([a.hidden, b.hidden]).toEqual([false, true]);

    applyTimedVisibility(100);
    expect([a.hidden, b.hidden]).toEqual([true, false]);
  });
});
