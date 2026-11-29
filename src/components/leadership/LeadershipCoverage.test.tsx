// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { buttonWithText, click, cleanup, render, settle } from '../../__tests__/react';
import LeadershipApp from './LeadershipApp';
import type { Data, Offer } from './model';

// Placeholder names only.
const person = (id: number, name: string, over = {}) => ({
  id,
  name,
  email: null,
  leader_slug: null,
  status: 'active' as const,
  mentor: 0,
  notes: null,
  ...over,
});
const offer = (id: number, over: Partial<Offer> = {}): Offer => ({
  id,
  event_id: 3,
  person_id: 1,
  leader_name: 'Ana Placeholder',
  title: 'Waltz Workshop',
  genre: 'Dance',
  length: '4-Days',
  status: 'offered',
  source_ref: `form:${id}`,
  ...over,
});
const base = (): Data => ({
  me: 'me@example.org',
  level: 'standard',
  isAdmin: false,
  people: [person(1, 'Ana Placeholder'), person(2, 'Bo Placeholder', { status: 'hiatus' })],
  activities: [{ id: 1, name: 'Waltz', scope: 'class', type: 'Dancing', subtype: null }],
  events: [
    { id: 1, name: 'Past 2024', event_type: 'weekend', year: 2024, start_date: '2024-12-20', site_id: 'camp-onas' },
    { id: 2, name: 'Past 2025', event_type: 'weekend', year: 2025, start_date: '2025-12-20', site_id: 'camp-onas' },
    {
      id: 3,
      name: 'Winter Adventure 2027',
      event_type: 'extended',
      year: 2027,
      start_date: '2027-12-27',
      site_id: 'the-y-at-watson-woods',
    },
  ],
  roles: [
    { id: 1, person_id: 1, activity_id: 1, event_id: 1, leadership_type: 'solo', how_it_went: null },
    { id: 2, person_id: 1, activity_id: 1, event_id: 2, leadership_type: 'partner', how_it_went: null },
  ],
  notes: [],
  service: [],
  volunteers: [],
  outreach: [],
  offers: [
    offer(1),
    offer(2, { person_id: 2, leader_name: 'Bo Placeholder', title: 'Beginner Games', genre: 'Games' }),
    offer(3, { person_id: null, leader_name: 'Cy Placeholder', title: 'The Write Stuff', genre: 'Creative Writing' }),
  ],
  genreMap: [],
  activityTypes: ['Dancing', 'Drama', 'Games', 'Other'],
});

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
let current: Data;
let writes: { path: string; method: string; body?: Record<string, unknown> }[];
let fail: string | null;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-20T12:00:00Z') });
  current = base();
  writes = [];
  fail = null;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const path = url.replace('/api/internal/engagement', '');
      const method = init?.method ?? 'GET';
      if (path === '/bootstrap') return json(current);
      writes.push({ path, method, body: init?.body ? JSON.parse(init.body as string) : undefined });
      return fail ? json({ error: fail }, 409) : json({ id: 77 });
    })
  );
});
afterEach(async () => {
  vi.useRealTimers();
  await cleanup();
});

const open = async (hash = '#/staff?event=3') => {
  window.history.replaceState(null, '', `/${hash}`);
  const c = await render(<LeadershipApp />);
  await settle();
  return c.container;
};
const choose = (el: Element, value: string) =>
  act(async () => {
    (el as HTMLSelectElement).value = value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
const panel = (c: Element) => c.querySelector('section[aria-label="Event coverage"]')!;

describe('event coverage', () => {
  it('says so when nothing has been offered, and shows nothing to choose', async () => {
    current.offers = [];
    const c = await open('#/staff');
    expect(panel(c).textContent).toContain('Nothing has been offered yet');
    expect(panel(c).querySelector('select')).toBeNull();
  });

  it('asks for an event first, listing only events that have offers', async () => {
    const c = await open('#/staff');
    expect(panel(c).textContent).toContain('Choose an event to see what is covered');
    const options = [...panel(c).querySelectorAll('select option')].map((o) => o.textContent);
    expect(options).toEqual(['Choose an event', 'Winter Adventure 2027']);
    await choose(panel(c).querySelector('select')!, '3');
    expect(window.location.hash).toBe('#/staff?event=3');
    expect(panel(c).textContent).toContain('Games');
  });

  it('puts the types nobody offered first, and shows each leader with facts, not verdicts', async () => {
    const c = await open();
    const heads = [...panel(c).querySelectorAll('h3')].map((h) => h.textContent);
    expect(heads.slice(0, 2).join('|')).toContain('Drama'); // gaps first
    expect(panel(c).textContent).toContain('nobody has offered this');
    const text = panel(c).textContent ?? '';
    expect(text).toContain('Has led Dancing 2 times, last in 2025.');
    expect(text).toContain('On hiatus. Has not led Games before.');
    expect(text).not.toMatch(/ready|qualified|enough experience|needs checking/i);
  });

  it('keeps an offer it cannot place visible, and remembers the type you choose for its genre', async () => {
    const c = await open();
    expect(panel(c).textContent).toContain('1 offer has no type yet');
    expect(panel(c).textContent).toContain('The Write Stuff');
    await choose(panel(c).querySelector('select[aria-label="Type for Creative Writing"]')!, 'Other');
    expect(writes.at(-1)).toEqual({
      path: '/genre_map',
      method: 'POST',
      body: { genre: 'Creative Writing', type: 'Other' },
    });
  });

  it('changes a saved choice instead of adding another, and says which choices are guesses', async () => {
    current.genreMap = [{ id: 9, genre: 'Dance', type: 'Dancing' }];
    const c = await open();
    const row = (genre: string) =>
      [...panel(c).querySelectorAll('details li')].find((l) => l.textContent?.startsWith(genre))!;
    expect(row('Dance').textContent).toContain('your choice');
    expect(row('Games').textContent).toContain('a guess, change it if wrong');
    expect(row('Creative Writing').textContent).toContain('no guess');
    await choose(panel(c).querySelector('select[aria-label="Type for Dance"]')!, 'Drama');
    expect(writes.at(-1)).toEqual({ path: '/genre_map/9', method: 'PUT', body: { genre: 'Dance', type: 'Drama' } });
  });

  it('fills the finder from the event when you ask to find someone for a gap', async () => {
    const c = await open();
    await click(
      [...panel(c).querySelectorAll('h3')]
        .find((h) => h.textContent?.startsWith('Drama'))!
        .parentElement!.querySelector('button')
    );
    expect(window.location.hash).toContain('type=Drama');
    expect(window.location.hash).toContain('venue=the-y-at-watson-woods');
    expect(window.location.hash).toContain('date=2027-12-27');
    expect(window.location.hash).toContain('event=3');
  });

  it('confirms and withdraws an offer without losing where it came from', async () => {
    const c = await open();
    await click(buttonWithText(panel(c), 'Confirm'));
    expect(writes.at(-1)).toMatchObject({
      path: '/offer/1',
      method: 'PUT',
      body: { status: 'confirmed', source_ref: 'form:1', leader_name: 'Ana Placeholder', person_id: 1 },
    });
    await click(buttonWithText(panel(c), 'Withdraw'));
    expect(writes.at(-1)).toMatchObject({ method: 'PUT', body: { status: 'withdrawn' } });
  });

  it('removes an offer, and shows why when that fails', async () => {
    const c = await open();
    await click(panel(c).querySelector('[aria-label="Remove Waltz Workshop by Ana Placeholder"]'));
    expect(writes.at(-1)).toEqual({ path: '/offer/1', method: 'DELETE', body: undefined });
    fail = 'nope';
    await click(buttonWithText(panel(c), 'Confirm'));
    expect(panel(c).textContent).toContain('nope');
  });

  it('opens the person from their offer', async () => {
    const c = await open();
    await click(buttonWithText(panel(c), 'Ana Placeholder'));
    await settle();
    expect(window.location.hash).toBe('#/people/1');
  });

  it('leaves withdrawn offers out, and says when someone is not matched to a person', async () => {
    current.offers = [
      offer(1, { status: 'withdrawn' }),
      offer(3, { person_id: null, genre: 'Games', title: 'Open Games' }),
    ];
    const c = await open();
    expect(panel(c).textContent).not.toContain('Waltz Workshop');
    expect(panel(c).textContent).toContain('Not matched to a person yet');
  });
});
