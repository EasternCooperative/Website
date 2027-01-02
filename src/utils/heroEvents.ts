/**
 * Keeps the home page current between rebuilds. The build renders the next few
 * events, and this picks among them by the visitor's clock: the hero shows the
 * first that hasn't ended, and "More Upcoming Events" the three after it.
 */
import { eventState } from './eventTiming';

export const EVENT_LABELS = { upcoming: 'Upcoming Event', now: 'Happening Now', past: 'Recent Event' };
export const EVENT_BADGES = { upcoming: 'Next Event · ', now: 'Happening Now · ', past: '' };

const GRID_SIZE = 3;

function setText(el: Element | null, text: string) {
  if (el && el.textContent !== text) el.textContent = text;
}

export function applyHeroEvents(now = Date.now()): void {
  const cards = Array.from(document.querySelectorAll<HTMLElement>('[data-hero-slot][data-event-end]'));
  if (cards.length === 0) return;

  // With every event over, the last one stays up as the "Recent Event".
  const live = cards.find((card) => now < Number(card.dataset.eventEnd));
  const current = (live ?? cards[cards.length - 1]).dataset.heroSlot;

  document.querySelectorAll<HTMLElement>('[data-hero-slot]').forEach((el) => {
    // An "Also coming up" link has nothing to point at once everything is over.
    el.hidden = el.dataset.heroSlot !== current || (!live && el.hasAttribute('data-hero-next'));
  });

  cards.forEach((card) => {
    const state = eventState(now, Number(card.dataset.eventStart), Number(card.dataset.eventEnd));
    setText(card.querySelector('[data-event-label]'), EVENT_LABELS[state]);
    const badge = `[data-hero-slot="${card.dataset.heroSlot}"] [data-event-badge-prefix]`;
    setText(document.querySelector(badge), EVENT_BADGES[state]);
  });

  let shown = 0;
  const items = document.querySelectorAll<HTMLElement>('[data-more-event]');
  items.forEach((item) => {
    const show = item.dataset.moreEvent !== current && now < Number(item.dataset.eventEnd) && shown < GRID_SIZE;
    if (show) shown++;
    item.hidden = !show;
  });
  const section = items[0]?.closest('section');
  if (section) section.hidden = shown === 0;
}
