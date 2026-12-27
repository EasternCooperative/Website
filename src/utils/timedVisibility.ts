/**
 * Flips content that goes out of date between builds: `data-hide-at` elements are
 * hidden once that instant passes, and `data-show-at` elements (rendered with
 * `hidden`) are revealed.
 */
export function applyTimedVisibility(now = Date.now()): void {
  document.querySelectorAll<HTMLElement>('[data-hide-at]').forEach((el) => {
    if (now >= Number(el.dataset.hideAt)) el.hidden = true;
  });
  document.querySelectorAll<HTMLElement>('[data-show-at]').forEach((el) => {
    if (now >= Number(el.dataset.showAt)) el.hidden = false;
  });
}

let started = false;

export function initTimedVisibility(): void {
  if (started) return;
  started = true;
  applyTimedVisibility();
  document.addEventListener('astro:page-load', () => applyTimedVisibility());
  setInterval(() => applyTimedVisibility(), 30_000);
}
