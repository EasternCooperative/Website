// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { applyTimedVisibility, initTimedVisibility } from './timedVisibility';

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

describe('initTimedVisibility', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('applies on start, on an interval, and after navigation, and only sets up once', () => {
    vi.useFakeTimers();
    const render = (at: number) => {
      document.body.innerHTML = `<span data-hide-at="${at}"></span>`;
      return document.querySelector('span')!;
    };
    const timers = vi.spyOn(globalThis, 'setInterval');

    const first = render(Date.now());
    initTimedVisibility();
    initTimedVisibility();
    expect(first.hidden).toBe(true);
    expect(timers).toHaveBeenCalledTimes(1);

    const later = render(Date.now() + 10_000);
    expect(later.hidden).toBe(false);
    vi.advanceTimersByTime(30_000);
    expect(later.hidden).toBe(true);

    const swapped = render(Date.now());
    document.dispatchEvent(new Event('astro:page-load'));
    expect(swapped.hidden).toBe(true);
  });
});
