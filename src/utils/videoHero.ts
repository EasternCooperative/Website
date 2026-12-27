import { eventState } from './eventTiming';

function applyHeaderOffset(header: HTMLElement, section: HTMLElement, content: HTMLElement | null) {
  const h = header.getBoundingClientRect().height;
  section.style.marginTop = `-${h}px`;
  if (content) content.style.paddingTop = `${h + 32}px`;
}

/**
 * Moves a video's deferred poster (data-poster) onto the poster attribute. Only
 * the first hero video has its poster at load; see VideoHero.astro.
 */
export function applyDeferredPoster(video: HTMLVideoElement) {
  const poster = video.dataset.poster;
  if (!poster) return;
  video.poster = poster;
  delete video.dataset.poster;
}

/** Applies every deferred poster once the page (and so the visible poster) has finished loading. */
function applyDeferredPostersAfterLoad(videos: HTMLVideoElement[]) {
  const apply = () => videos.forEach(applyDeferredPoster);
  if (document.readyState === 'complete') apply();
  else window.addEventListener('load', apply, { once: true });
}

function initVideoHero() {
  const header = document.querySelector<HTMLElement>('#header');
  const section = document.querySelector<HTMLElement>('[data-video-hero]');
  const content = document.querySelector<HTMLElement>('[data-video-hero-content]');

  // Guards against double-init: on the initial page load this runs from both
  // DOMContentLoaded and astro:page-load (see initVideoHeroPage below), and
  // without this the resize/ended/click listeners and the countdown interval
  // would all be registered twice on the same elements.
  if (!section || section.dataset.heroInitialized === 'true') return;
  section.dataset.heroInitialized = 'true';

  if (header) {
    applyHeaderOffset(header, section, content);
    const resizeController = new AbortController();
    window.addEventListener('resize', () => applyHeaderOffset(header, section, content), {
      signal: resizeController.signal,
    });
    document.addEventListener('astro:before-preparation', () => resizeController.abort(), { once: true });
  }

  const videos = [...document.querySelectorAll<HTMLVideoElement>('[data-hero-video]')];
  const toggleBtn = document.querySelector<HTMLButtonElement>('[data-video-toggle]');
  const pauseIcon = toggleBtn?.querySelector<SVGElement>('[data-icon-pause]');
  const playIcon = toggleBtn?.querySelector<SVGElement>('[data-icon-play]');
  const toggleLabel = toggleBtn?.querySelector<HTMLElement>('[data-video-toggle-label]');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let isPlaying = false;

  // Makes the toggle bigger/higher-contrast/labeled when autoplay was actually
  // blocked by the browser — at that point it's the only way to start the video,
  // not just the WCAG pause affordance, so it shouldn't stay a subtle corner icon.
  function flagAutoplayBlocked() {
    toggleBtn?.setAttribute('data-attention', 'true');
    toggleLabel?.classList.remove('hidden');
  }
  function clearAutoplayBlocked() {
    toggleBtn?.removeAttribute('data-attention');
    toggleLabel?.classList.add('hidden');
  }

  // Icon reflects user intent (`isPlaying`), not raw per-video pause/play events — the
  // crossfade pauses the outgoing clip and plays the incoming one internally on every
  // transition, which isn't a play/pause the user asked for.
  function syncIcon(playing: boolean) {
    if (pauseIcon) pauseIcon.classList.toggle('hidden', !playing);
    if (playIcon) playIcon.classList.toggle('hidden', playing);
  }

  // Auto-pause once the video(s) have cycled through twice, or after 5 minutes,
  // whichever comes first — intentional behavior, not a stall. A manual replay
  // via the toggle button afterward is not subject to the limit again.
  let cycleCount = 0;
  let autoStopped = false;
  const startTime = Date.now();
  const MAX_CYCLES = 2;
  const MAX_MS = 5 * 60 * 1000;

  function maybeAutoStop(activeVideo: HTMLVideoElement): boolean {
    if (autoStopped) return false;
    if (cycleCount < MAX_CYCLES && Date.now() - startTime < MAX_MS) return false;
    autoStopped = true;
    activeVideo.currentTime = 0;
    setPaused(true);
    return true;
  }

  function setPaused(paused: boolean) {
    isPlaying = !paused;
    videos.forEach((v) => (paused ? v.pause() : v.play().catch(() => {})));
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-label', paused ? 'Play background video' : 'Pause background video');
    }
    // A manual click means the visitor found the control — the extra emphasis has done its job.
    clearAutoplayBlocked();
    syncIcon(!paused);
    // Hide button when no motion to toggle
    if (toggleBtn) toggleBtn.style.display = reducedMotion ? 'none' : '';
  }

  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => setPaused(isPlaying));
  }

  // The video is the hero's main visual, not decoration — it should start as
  // soon as possible. The one thing worth not competing with for bandwidth is
  // the small fetchpriority="high" event-card image rendered on top of it
  // (this is what Lighthouse actually measures as the LCP element, not the
  // video itself). astro:page-load, which wraps this whole function, already
  // fires at DOM-ready — gating on that alone, rather than waiting for window
  // 'load' (every image/font/script on the page), keeps that LCP image
  // unblocked without leaving the video sitting behind its poster for seconds
  // longer than necessary.
  function startHero() {
    if (videos.length === 0) return;
    videos[0].preload = 'metadata';
    if (videos.length > 1) {
      applyDeferredPostersAfterLoad(videos);
      let current = 0;
      let transitioning = false;
      let queued: number | null = null;

      function crossfadeTo(nextIndex: number) {
        if (nextIndex === current) return;
        if (transitioning) {
          queued = nextIndex;
          return;
        }
        transitioning = true;

        const prev = videos[current];
        const next = videos[nextIndex];

        // A slow page can reach the next clip before `load`; it needs its poster by now.
        applyDeferredPoster(next);
        videos[(nextIndex + 1) % videos.length].preload = 'auto';

        next.currentTime = 0;
        next.play().catch(() => {});
        next.style.opacity = '1';
        prev.style.opacity = '0';

        setTimeout(() => {
          prev.pause();
          prev.currentTime = 0;
          current = nextIndex;
          transitioning = false;
          if (queued !== null) {
            const q = queued;
            queued = null;
            crossfadeTo(q);
          }
        }, 2100);
      }

      videos.forEach((video, i) => {
        video.addEventListener('ended', () => {
          if (!isPlaying) return;
          const nextIndex = (i + 1) % videos.length;
          if (nextIndex === 0) cycleCount++;
          if (maybeAutoStop(video)) return;
          crossfadeTo(nextIndex);
        });
      });

      // Defer preloading subsequent videos until 5 seconds remain in the current
      // clip — enough runway even on slow mobile, without an upfront 2 MB download.
      const preloadNext = (afterIndex: number) => {
        const next = videos[(afterIndex + 1) % videos.length];
        if (next && next.preload !== 'auto') next.preload = 'auto';
      };
      videos[0]?.addEventListener('timeupdate', function onProgress(this: HTMLVideoElement) {
        if (this.duration && this.duration - this.currentTime <= 5) {
          preloadNext(0);
          this.removeEventListener('timeupdate', onProgress);
        }
      });
      // The icon's default markup already shows "pause" (assumes autoplay succeeds).
      // Only correct it if the browser actually blocks autoplay.
      videos[0]?.play().catch(() => {
        isPlaying = false;
        syncIcon(false);
        flagAutoplayBlocked();
      });
      isPlaying = true;
    } else if (videos.length === 1) {
      const v = videos[0];
      v.addEventListener('ended', () => {
        if (!isPlaying) return;
        cycleCount++;
        if (maybeAutoStop(v)) return;
        v.currentTime = 0;
        v.play().catch(() => {});
      });
      // The icon's default markup already shows "pause" (assumes autoplay succeeds).
      // Only correct it if the browser actually blocks autoplay.
      v.play().catch(() => {
        isPlaying = false;
        syncIcon(false);
        flagAutoplayBlocked();
      });
      isPlaying = true;
    }
  }

  if (!reducedMotion) {
    startHero();
  } else {
    // No HTML autoplay to pause (preload="none" everywhere) — just hide the toggle,
    // since there's no motion for it to control.
    if (toggleBtn) toggleBtn.style.display = 'none';
  }
}

const EVENT_LABELS = { upcoming: 'Upcoming Event', now: 'Happening Now', past: 'Recent Event' };
const EVENT_BADGES = { upcoming: 'Next Event · ', now: 'Happening Now · ', past: '' };

/** Picks the hero's wording from the visitor's clock, not the build's. */
function applyEventState() {
  const el = document.querySelector<HTMLElement>('[data-event-start]');
  if (!el) return;
  const state = eventState(Date.now(), Number(el.dataset.eventStart), Number(el.dataset.eventEnd));
  const label = el.querySelector('[data-event-label]');
  if (label) label.textContent = EVENT_LABELS[state];
  const prefix = el.querySelector('[data-event-badge-prefix]');
  if (prefix) prefix.textContent = EVENT_BADGES[state];
}

let eventStateTimer: ReturnType<typeof setInterval> | undefined;

function initEventState() {
  clearInterval(eventStateTimer);
  applyEventState();
  eventStateTimer = setInterval(applyEventState, 1000);
}

function initCountdown() {
  const el = document.querySelector<HTMLElement>('[data-countdown]');
  if (!el || el.dataset.countdownInitialized === 'true') return;
  el.dataset.countdownInitialized = 'true';

  const target = new Date(el.dataset.countdown!).getTime();

  // Cache the value <span>s so a normal tick only touches text nodes.
  // A full rebuild only happens when the set of labels changes (e.g. "days/hrs" → "hrs/min/sec").
  let currentLabels: string[] | null = null;
  let valueEls: HTMLElement[] = [];

  function unit(label: string) {
    const wrapper = document.createElement('div');
    wrapper.className = 'text-center';
    const value = document.createElement('span');
    value.className = 'font-mono text-3xl font-bold text-white leading-none';
    const labelEl = document.createElement('span');
    labelEl.className = 'block text-xs text-white/70 uppercase tracking-widest mt-1';
    labelEl.textContent = label;
    wrapper.append(value, labelEl);
    return { wrapper, value };
  }

  function computeUnits(diff: number): { value: string; label: string }[] {
    const totalDays = Math.floor(diff / 86_400_000);
    const hours = Math.floor((diff % 86_400_000) / 3_600_000);
    const minutes = Math.floor((diff % 3_600_000) / 60_000);
    const seconds = Math.floor((diff % 60_000) / 1_000);

    if (totalDays >= 365) {
      const years = Math.floor(totalDays / 365);
      const months = Math.floor((totalDays % 365) / 30);
      return [
        { value: String(years), label: years === 1 ? 'year' : 'years' },
        { value: String(months), label: 'mo' },
      ];
    } else if (totalDays >= 30) {
      const months = Math.floor(totalDays / 30);
      const days = totalDays % 30;
      return [
        { value: String(months), label: months === 1 ? 'month' : 'months' },
        { value: String(days), label: 'days' },
      ];
    } else if (totalDays >= 1) {
      return [
        { value: String(totalDays), label: totalDays === 1 ? 'day' : 'days' },
        { value: String(hours), label: 'hrs' },
      ];
    }
    return [
      { value: String(hours).padStart(2, '0'), label: 'hrs' },
      { value: String(minutes).padStart(2, '0'), label: 'min' },
      { value: String(seconds).padStart(2, '0'), label: 'sec' },
    ];
  }

  function render(diff: number) {
    const units = computeUnits(diff);
    const labels = units.map((u) => u.label);

    if (!currentLabels || labels.join() !== currentLabels.join()) {
      const row = document.createElement('div');
      row.className = 'flex gap-4 items-start';
      valueEls = units.map(({ label }) => {
        const { wrapper, value } = unit(label);
        row.append(wrapper);
        return value;
      });
      el!.replaceChildren(row);
      currentLabels = labels;
    }

    units.forEach(({ value }, i) => {
      if (valueEls[i].textContent !== value) valueEls[i].textContent = value;
    });
  }

  function tick() {
    const diff = target - Date.now();
    if (diff <= 0) {
      el!.hidden = true;
      clearInterval(intervalId);
      return;
    }
    render(diff);
  }

  const intervalId = setInterval(tick, 1000);
  tick();
  // The build leaves it invisible so that its out-of-date numbers never show.
  el.classList.remove('invisible');
  document.addEventListener('astro:before-preparation', () => clearInterval(intervalId), { once: true });
}

export function initVideoHeroPage(): void {
  function run() {
    initVideoHero();
    initCountdown();
    initEventState();
  }

  // astro:page-load is wired to the browser's native `load` event for the
  // initial hard page load (see astro/dist/transitions/router.js), which can
  // be seconds behind DOMContentLoaded on a page with third-party analytics/
  // ad scripts. Run once the DOM itself is ready instead, so the hero video
  // doesn't wait on unrelated network activity. astro:page-load still drives
  // every subsequent view-transition navigation, which has no DOMContentLoaded
  // of its own. initVideoHero/initCountdown each guard against being run
  // twice on the same elements.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', run, { once: true });
  } else {
    run();
  }
  document.addEventListener('astro:page-load', run);
}
