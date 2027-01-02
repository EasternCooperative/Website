// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { applyHeroEvents } from './heroEvents';

/** Builds the home page's hero and grid for events given as [start, end] pairs. */
function build(events: [number, number][]) {
  const slots = events.slice(0, 3);
  document.body.innerHTML = `
    ${slots.map((_, i) => `<div data-hero-slot="${i}" id="badge${i}"><span data-event-badge-prefix></span></div>`).join('')}
    ${slots
      .map(
        ([start, end], i) =>
          `<div data-hero-slot="${i}" id="card${i}" data-event-start="${start}" data-event-end="${end}"><p data-event-label></p></div>
           <div data-hero-slot="${i}" id="next${i}" data-hero-next></div>`
      )
      .join('')}
    <section><ul>
      ${events
        .slice(1)
        .map(([, end], i) => `<li data-more-event="${i + 1}" data-event-end="${end}"></li>`)
        .join('')}
    </ul></section>`;
}

const visible = (selector: string) =>
  Array.from(document.querySelectorAll<HTMLElement>(selector))
    .filter((el) => !el.hidden)
    .map((el) => el.id || el.dataset.moreEvent);
const heroShown = () => visible('[data-hero-slot]');
const gridShown = () => visible('[data-more-event]');
const label = (i: number) => document.querySelector(`#card${i} [data-event-label]`)!.textContent;

const SIX: [number, number][] = [
  [100, 200],
  [300, 400],
  [500, 600],
  [700, 800],
  [900, 1000],
  [1100, 1200],
];

describe('applyHeroEvents', () => {
  it('shows the first event and the three after it', () => {
    build(SIX);
    applyHeroEvents(150);

    expect(heroShown()).toEqual(['badge0', 'card0', 'next0']);
    expect(label(0)).toBe('Happening Now');
    expect(gridShown()).toEqual(['1', '2', '3']);
  });

  it('moves everything on the instant the featured event ends', () => {
    build(SIX);
    applyHeroEvents(150);
    applyHeroEvents(200);

    expect(heroShown()).toEqual(['badge1', 'card1', 'next1']);
    expect(label(1)).toBe('Upcoming Event');
    expect(document.querySelector('#badge1')!.textContent).toBe('Next Event · ');
    expect(gridShown()).toEqual(['2', '3', '4']);
  });

  it('skips a later event that ended before an earlier one', () => {
    build([
      [100, 900],
      [200, 300],
      [400, 1000],
    ]);
    applyHeroEvents(950);

    expect(heroShown()).toEqual(['badge2', 'card2', 'next2']);
    expect(gridShown()).toEqual([]);
  });

  it('hides the grid section when no other event is left', () => {
    build(SIX.slice(0, 2));
    applyHeroEvents(250);

    expect(document.querySelector('section')!.hidden).toBe(true);
  });

  it('keeps the last card as the Recent Event once all have ended', () => {
    build(SIX.slice(0, 3));
    applyHeroEvents(5000);

    expect(heroShown()).toEqual(['badge2', 'card2']);
    expect(label(2)).toBe('Recent Event');
    expect(document.querySelector('section')!.hidden).toBe(true);
  });
});
