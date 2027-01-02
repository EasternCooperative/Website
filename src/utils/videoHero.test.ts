// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// initVideoHeroPage() registers a persistent 'astro:page-load' listener on the shared
// jsdom `document`. Without removing it, listeners from earlier tests would keep firing
// (each closing over its own now-stale module instance) and contaminate later tests.
let addedDocListeners: [string, EventListenerOrEventListenerObject][] = [];

function mockReducedMotion(matches: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches,
    media: query,
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }));
}

beforeEach(() => {
  document.body.innerHTML = '';
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2024-01-01T00:00:00Z'));
  mockReducedMotion(false);
  HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
  HTMLMediaElement.prototype.pause = vi.fn();
  addedDocListeners = [];
  const originalAddEventListener = document.addEventListener.bind(document);
  vi.spyOn(document, 'addEventListener').mockImplementation((type, listener, options) => {
    addedDocListeners.push([type, listener as EventListenerOrEventListenerObject]);
    return originalAddEventListener(type, listener, options);
  });
});

afterEach(() => {
  addedDocListeners.forEach(([type, listener]) => document.removeEventListener(type, listener));
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function loadAndTrigger() {
  const { initVideoHeroPage } = await import('./videoHero');
  initVideoHeroPage();
  document.dispatchEvent(new Event('astro:page-load'));
  // Let any play() promise microtasks settle.
  await vi.advanceTimersByTimeAsync(0);
}

describe('initVideoHero — header offset', () => {
  function buildHeaderFixture(headerHeight: number) {
    document.body.innerHTML = `
      <header id="header"></header>
      <section data-video-hero>
        <div data-video-hero-content></div>
      </section>
    `;
    const header = document.getElementById('header')!;
    header.getBoundingClientRect = vi.fn(() => ({ height: headerHeight }) as DOMRect);
  }

  it('offsets the section and content padding by the header height', async () => {
    buildHeaderFixture(80);
    await loadAndTrigger();

    const section = document.querySelector('[data-video-hero]') as HTMLElement;
    const content = document.querySelector('[data-video-hero-content]') as HTMLElement;

    expect(section.style.marginTop).toBe('-80px');
    expect(content.style.paddingTop).toBe('112px');
  });

  it('does nothing when there is no [data-video-hero] section', async () => {
    document.body.innerHTML = `<header id="header"></header>`;
    await expect(loadAndTrigger()).resolves.not.toThrow();
  });

  it('recalculates the offset on window resize', async () => {
    buildHeaderFixture(80);
    await loadAndTrigger();

    const header = document.getElementById('header')!;
    header.getBoundingClientRect = vi.fn(() => ({ height: 120 }) as DOMRect);
    window.dispatchEvent(new Event('resize'));

    const section = document.querySelector('[data-video-hero]') as HTMLElement;
    expect(section.style.marginTop).toBe('-120px');
  });

  it('stops recalculating after astro:before-preparation aborts the resize listener', async () => {
    buildHeaderFixture(80);
    await loadAndTrigger();

    document.dispatchEvent(new Event('astro:before-preparation'));

    const header = document.getElementById('header')!;
    header.getBoundingClientRect = vi.fn(() => ({ height: 999 }) as DOMRect);
    window.dispatchEvent(new Event('resize'));

    const section = document.querySelector('[data-video-hero]') as HTMLElement;
    expect(section.style.marginTop).toBe('-80px');
  });
});

describe('initVideoHero — playback toggle', () => {
  function buildToggleFixture() {
    document.body.innerHTML = `
      <section data-video-hero>
        <video data-hero-video></video>
        <button data-video-toggle aria-label="Pause background video">
          <svg data-icon-pause></svg>
          <svg data-icon-play class="hidden"></svg>
          <span data-video-toggle-label class="hidden">Play video</span>
        </button>
      </section>
    `;
  }

  it('autoplays the single video and shows the pause icon', async () => {
    buildToggleFixture();
    await loadAndTrigger();

    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
    const toggle = document.querySelector('[data-video-toggle]')!;
    expect(toggle.getAttribute('aria-label')).toBe('Pause background video');
  });

  it('starts playback on DOMContentLoaded without waiting for astro:page-load', async () => {
    buildToggleFixture();
    Object.defineProperty(document, 'readyState', { value: 'loading', configurable: true });
    try {
      const { initVideoHeroPage } = await import('./videoHero');
      initVideoHeroPage();
      expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();

      // astro:page-load is wired to window 'load' on the initial page load, which can
      // lag DOMContentLoaded by seconds on a page with third-party scripts — playback
      // must not wait for it.
      document.dispatchEvent(new Event('DOMContentLoaded'));
      await vi.advanceTimersByTimeAsync(0);

      expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
    } finally {
      Object.defineProperty(document, 'readyState', { value: 'complete', configurable: true });
    }
  });

  it('does not double-register listeners when astro:page-load fires after DOMContentLoaded', async () => {
    buildToggleFixture();
    Object.defineProperty(document, 'readyState', { value: 'loading', configurable: true });
    try {
      const { initVideoHeroPage } = await import('./videoHero');
      initVideoHeroPage();
      document.dispatchEvent(new Event('DOMContentLoaded'));
      await vi.advanceTimersByTimeAsync(0);

      // Same document/elements — astro:page-load firing afterward (as it does on the
      // initial load, once window 'load' catches up) must not re-run init.
      document.dispatchEvent(new Event('astro:page-load'));
      await vi.advanceTimersByTimeAsync(0);

      const toggle = document.querySelector<HTMLButtonElement>('[data-video-toggle]')!;
      toggle.click();

      expect(HTMLMediaElement.prototype.pause).toHaveBeenCalledTimes(1);
      expect(toggle.getAttribute('aria-label')).toBe('Play background video');
    } finally {
      Object.defineProperty(document, 'readyState', { value: 'complete', configurable: true });
    }
  });

  it('pauses on toggle click and updates aria-label/icons', async () => {
    buildToggleFixture();
    await loadAndTrigger();

    const toggle = document.querySelector<HTMLButtonElement>('[data-video-toggle]')!;
    toggle.click();

    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
    expect(toggle.getAttribute('aria-label')).toBe('Play background video');
    expect(document.querySelector('[data-icon-pause]')!.classList.contains('hidden')).toBe(true);
    expect(document.querySelector('[data-icon-play]')!.classList.contains('hidden')).toBe(false);
  });

  it('resumes on a second toggle click', async () => {
    buildToggleFixture();
    await loadAndTrigger();

    const toggle = document.querySelector<HTMLButtonElement>('[data-video-toggle]')!;
    toggle.click();
    toggle.click();

    expect(toggle.getAttribute('aria-label')).toBe('Pause background video');
  });

  it('corrects the icon to "play" when autoplay is blocked by the browser', async () => {
    buildToggleFixture();
    HTMLMediaElement.prototype.play = vi.fn().mockRejectedValue(new Error('NotAllowedError'));
    await loadAndTrigger();

    expect(document.querySelector('[data-icon-play]')!.classList.contains('hidden')).toBe(false);
    expect(document.querySelector('[data-icon-pause]')!.classList.contains('hidden')).toBe(true);
  });

  it('flags the toggle for attention and reveals its label when autoplay is blocked', async () => {
    buildToggleFixture();
    HTMLMediaElement.prototype.play = vi.fn().mockRejectedValue(new Error('NotAllowedError'));
    await loadAndTrigger();

    const toggle = document.querySelector('[data-video-toggle]')!;
    expect(toggle.getAttribute('data-attention')).toBe('true');
    expect(document.querySelector('[data-video-toggle-label]')!.classList.contains('hidden')).toBe(false);
  });

  it('does not flag the toggle for attention when autoplay succeeds', async () => {
    buildToggleFixture();
    await loadAndTrigger();

    const toggle = document.querySelector('[data-video-toggle]')!;
    expect(toggle.getAttribute('data-attention')).toBeNull();
    expect(document.querySelector('[data-video-toggle-label]')!.classList.contains('hidden')).toBe(true);
  });

  it('clears the attention flag once the visitor manually clicks the toggle', async () => {
    buildToggleFixture();
    HTMLMediaElement.prototype.play = vi.fn().mockRejectedValue(new Error('NotAllowedError'));
    await loadAndTrigger();

    const toggle = document.querySelector<HTMLButtonElement>('[data-video-toggle]')!;
    expect(toggle.getAttribute('data-attention')).toBe('true');

    toggle.click();

    expect(toggle.getAttribute('data-attention')).toBeNull();
    expect(document.querySelector('[data-video-toggle-label]')!.classList.contains('hidden')).toBe(true);
  });

  it('flags the toggle for attention when autoplay is blocked in the multi-video crossfade branch', async () => {
    document.body.innerHTML = `
      <section data-video-hero>
        <video data-hero-video></video>
        <video data-hero-video></video>
        <button data-video-toggle aria-label="Pause background video">
          <svg data-icon-pause></svg>
          <svg data-icon-play class="hidden"></svg>
          <span data-video-toggle-label class="hidden">Play video</span>
        </button>
      </section>
    `;
    HTMLMediaElement.prototype.play = vi.fn().mockRejectedValue(new Error('NotAllowedError'));
    await loadAndTrigger();

    const toggle = document.querySelector('[data-video-toggle]')!;
    expect(toggle.getAttribute('data-attention')).toBe('true');
    expect(document.querySelector('[data-video-toggle-label]')!.classList.contains('hidden')).toBe(false);
  });
});

describe('initVideoHero — reduced motion', () => {
  it('never starts playback and hides the toggle button', async () => {
    document.body.innerHTML = `
      <section data-video-hero>
        <video data-hero-video></video>
        <button data-video-toggle></button>
      </section>
    `;
    mockReducedMotion(true);
    await loadAndTrigger();

    // There's no HTML autoplay attribute (preload="none" everywhere) and playback
    // is never kicked off under reduced motion, so nothing needs pausing.
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
    const toggle = document.querySelector<HTMLButtonElement>('[data-video-toggle]')!;
    expect(toggle.style.display).toBe('none');
  });
});

describe('initVideoHero — multi-video crossfade', () => {
  function buildCrossfadeFixture() {
    document.body.innerHTML = `
      <section data-video-hero>
        <video data-hero-video></video>
        <video data-hero-video></video>
      </section>
    `;
  }

  it('crossfades to the next video when the current one ends', async () => {
    buildCrossfadeFixture();
    await loadAndTrigger();

    const videos = document.querySelectorAll<HTMLVideoElement>('[data-hero-video]');
    videos[0].dispatchEvent(new Event('ended'));

    expect(videos[1].style.opacity).toBe('1');
    expect(videos[0].style.opacity).toBe('0');

    await vi.advanceTimersByTimeAsync(2100);

    // After the crossfade transition completes the outgoing clip is reset and paused.
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
  });

  it('queues a second requested transition until the in-flight one finishes', async () => {
    buildCrossfadeFixture();
    await loadAndTrigger();

    const videos = document.querySelectorAll<HTMLVideoElement>('[data-hero-video]');
    videos[0].dispatchEvent(new Event('ended'));
    // A second "ended" while still transitioning queues rather than re-entering.
    videos[0].dispatchEvent(new Event('ended'));

    await vi.advanceTimersByTimeAsync(2100);
    await vi.advanceTimersByTimeAsync(2100);

    expect(videos[1].style.opacity).toBe('1');
  });
});

describe('initVideoHero — deferred posters', () => {
  function buildPosterFixture() {
    document.body.innerHTML = `
      <section data-video-hero>
        <video data-hero-video poster="/videos/a-poster.webp"></video>
        <video data-hero-video data-poster="/videos/b-poster.webp"></video>
        <video data-hero-video data-poster="/videos/c-poster.webp"></video>
      </section>
    `;
    return [...document.querySelectorAll<HTMLVideoElement>('[data-hero-video]')];
  }
  const readyState = (value: DocumentReadyState) => vi.spyOn(document, 'readyState', 'get').mockReturnValue(value);

  it('leaves the other posters unset while the page is still loading', async () => {
    readyState('loading');
    const videos = buildPosterFixture();
    await loadAndTrigger();

    expect(videos[0].getAttribute('poster')).toBe('/videos/a-poster.webp');
    expect(videos[1].hasAttribute('poster')).toBe(false);
    expect(videos[1].dataset.poster).toBe('/videos/b-poster.webp');
  });

  it('applies them all once the page has loaded', async () => {
    readyState('loading');
    const videos = buildPosterFixture();
    await loadAndTrigger();

    window.dispatchEvent(new Event('load'));

    expect(videos[1].getAttribute('poster')).toBe('/videos/b-poster.webp');
    expect(videos[2].getAttribute('poster')).toBe('/videos/c-poster.webp');
    expect(videos[1].dataset.poster).toBeUndefined();
  });

  it('applies them straight away when the page had already loaded', async () => {
    readyState('complete');
    const videos = buildPosterFixture();
    await loadAndTrigger();

    expect(videos[1].getAttribute('poster')).toBe('/videos/b-poster.webp');
    expect(videos[2].getAttribute('poster')).toBe('/videos/c-poster.webp');
  });

  it('gives the next clip its poster when it is reached before the page has loaded', async () => {
    readyState('loading');
    const videos = buildPosterFixture();
    await loadAndTrigger();

    videos[0].dispatchEvent(new Event('ended'));

    expect(videos[1].getAttribute('poster')).toBe('/videos/b-poster.webp');
    expect(videos[2].hasAttribute('poster')).toBe(false);
  });

  it('applyDeferredPoster ignores a video with no deferred poster', async () => {
    const { applyDeferredPoster } = await import('./videoHero');
    const video = document.createElement('video');
    video.setAttribute('poster', '/videos/a-poster.webp');
    applyDeferredPoster(video);
    expect(video.getAttribute('poster')).toBe('/videos/a-poster.webp');
  });
});

describe('initVideoHero — auto-stop after repeated cycles', () => {
  it('auto-pauses a single video after two full ended-cycles', async () => {
    document.body.innerHTML = `
      <section data-video-hero>
        <video data-hero-video></video>
        <button data-video-toggle></button>
      </section>
    `;
    await loadAndTrigger();

    const video = document.querySelector<HTMLVideoElement>('[data-hero-video]')!;
    const pauseSpy = HTMLMediaElement.prototype.pause as unknown as ReturnType<typeof vi.fn>;
    pauseSpy.mockClear();

    video.dispatchEvent(new Event('ended')); // cycle 1 — replays
    video.dispatchEvent(new Event('ended')); // cycle 2 — hits MAX_CYCLES, auto-stops

    const toggle = document.querySelector('[data-video-toggle]')!;
    expect(toggle.getAttribute('aria-label')).toBe('Play background video');
    expect(video.currentTime).toBe(0);
  });

  it('ignores an ended event fired while playback is already paused', async () => {
    document.body.innerHTML = `
      <section data-video-hero>
        <video data-hero-video></video>
        <button data-video-toggle></button>
      </section>
    `;
    await loadAndTrigger();

    const toggle = document.querySelector<HTMLButtonElement>('[data-video-toggle]')!;
    toggle.click(); // user pauses manually
    const playSpy = HTMLMediaElement.prototype.play as unknown as ReturnType<typeof vi.fn>;
    playSpy.mockClear();

    document.querySelector<HTMLVideoElement>('[data-hero-video]')!.dispatchEvent(new Event('ended'));

    expect(playSpy).not.toHaveBeenCalled();
  });
});

describe('initCountdown', () => {
  function buildCountdownFixture(iso: string) {
    document.body.innerHTML = `<div data-countdown="${iso}"></div>`;
  }

  it('starts every countdown on the page, not just the first', async () => {
    const iso = new Date(Date.now() + 60_000).toISOString();
    document.body.innerHTML = `<div data-countdown="${iso}"></div><div data-countdown="${iso}"></div>`;
    await loadAndTrigger();

    const rendered = Array.from(document.querySelectorAll('[data-countdown]'), (el) => el.children.length);
    expect(rendered).toEqual([1, 1]);
  });

  it('does nothing when there is no [data-countdown] element', async () => {
    document.body.innerHTML = '';
    await expect(loadAndTrigger()).resolves.not.toThrow();
  });

  it('renders hrs/min/sec, zero-padded, for a sub-day countdown', async () => {
    buildCountdownFixture(new Date(Date.now() + 3 * 3_600_000 + 5 * 60_000 + 9_000).toISOString());
    await loadAndTrigger();

    const el = document.querySelector('[data-countdown]')!;
    const values = Array.from(el.querySelectorAll('span')).map((s) => s.textContent);
    expect(values).toEqual(['03', 'hrs', '05', 'min', '09', 'sec']);
  });

  it('renders day/hrs for a multi-day countdown', async () => {
    buildCountdownFixture(new Date(Date.now() + 2 * 86_400_000 + 3 * 3_600_000).toISOString());
    await loadAndTrigger();

    const el = document.querySelector('[data-countdown]')!;
    const values = Array.from(el.querySelectorAll('span')).map((s) => s.textContent);
    expect(values).toEqual(['2', 'days', '3', 'hrs']);
  });

  it('renders month/days for a multi-month countdown', async () => {
    buildCountdownFixture(new Date(Date.now() + 40 * 86_400_000).toISOString());
    await loadAndTrigger();

    const el = document.querySelector('[data-countdown]')!;
    const values = Array.from(el.querySelectorAll('span')).map((s) => s.textContent);
    expect(values).toEqual(['1', 'month', '10', 'days']);
  });

  it('renders year/mo for a multi-year countdown', async () => {
    buildCountdownFixture(new Date(Date.now() + 400 * 86_400_000).toISOString());
    await loadAndTrigger();

    const el = document.querySelector('[data-countdown]')!;
    const values = Array.from(el.querySelectorAll('span')).map((s) => s.textContent);
    expect(values).toEqual(['1', 'year', '1', 'mo']);
  });

  it('updates the ticking values on each interval without changing the label set', async () => {
    buildCountdownFixture(new Date(Date.now() + 10_000).toISOString());
    await loadAndTrigger();

    const el = document.querySelector('[data-countdown]')!;
    const before = Array.from(el.querySelectorAll('span')).map((s) => s.textContent);

    await vi.advanceTimersByTimeAsync(1000);

    const after = Array.from(el.querySelectorAll('span')).map((s) => s.textContent);
    const labels = (list: (string | null)[]) => list.filter((_, i) => i % 2 === 1);
    expect(labels(after)).toEqual(labels(before));
    expect(after).not.toEqual(before);
    expect(after[5]).toBe('sec');
  });

  it('hides the element and stops ticking once the target time passes', async () => {
    buildCountdownFixture(new Date(Date.now() + 1500).toISOString());
    await loadAndTrigger();

    const el = document.querySelector<HTMLElement>('[data-countdown]')!;
    await vi.advanceTimersByTimeAsync(2000);

    expect(el.hidden).toBe(true);
  });

  it('stops ticking after astro:before-preparation clears the interval', async () => {
    buildCountdownFixture(new Date(Date.now() + 60_000).toISOString());
    await loadAndTrigger();

    document.dispatchEvent(new Event('astro:before-preparation'));

    const el = document.querySelector('[data-countdown]')!;
    const before = el.innerHTML;
    await vi.advanceTimersByTimeAsync(5000);

    expect(el.innerHTML).toBe(before);
  });
});

describe('event state', () => {
  function buildHero(start: number, end: number) {
    document.body.innerHTML = `
      <section data-video-hero>
        <div data-hero-slot="0"><span data-event-badge-prefix></span></div>
        <div data-hero-slot="0" data-event-start="${start}" data-event-end="${end}">
          <p data-event-label></p>
          <div class="invisible" data-countdown="${new Date(start).toISOString()}"></div>
        </div>
      </section>`;
  }
  const label = () => document.querySelector('[data-event-label]')!.textContent;
  const countdown = () => document.querySelector<HTMLElement>('[data-countdown]')!;

  it('reveals the countdown before the event, then moves to Happening Now and Recent Event', async () => {
    buildHero(Date.now() + 2000, Date.now() + 6000);
    await loadAndTrigger();

    expect(label()).toBe('Upcoming Event');
    expect(countdown().classList.contains('invisible')).toBe(false);

    await vi.advanceTimersByTimeAsync(3000);
    expect(label()).toBe('Happening Now');
    expect(countdown().hidden).toBe(true);

    await vi.advanceTimersByTimeAsync(4000);
    expect(label()).toBe('Recent Event');
    expect(document.querySelector('[data-event-badge-prefix]')!.textContent).toBe('');
  });

  it('never shows the countdown for an event already under way', async () => {
    buildHero(Date.now() - 1000, Date.now() + 60_000);
    await loadAndTrigger();

    expect(countdown().hidden).toBe(true);
    expect(label()).toBe('Happening Now');
  });

  it('copes with a hero that has no badge or label to update', async () => {
    document.body.innerHTML = `<section data-video-hero><div data-hero-slot="0" data-event-end="1"></div></section>`;
    await expect(loadAndTrigger()).resolves.not.toThrow();
  });
});
