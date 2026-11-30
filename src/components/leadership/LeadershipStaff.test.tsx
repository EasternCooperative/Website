// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { buttonWithText, click, cleanup, render, settle } from '../../__tests__/react';
import LeadershipApp from './LeadershipApp';
import { briefFromQuery, briefToQuery } from './StaffView';
import type { Data } from './model';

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
const base = (): Data => ({
  me: 'me@example.org',
  level: 'standard',
  isAdmin: false,
  people: [person(1, 'Ana Expert', { mentor: 1 }), person(2, 'Bo Newer'), person(3, 'Cy Away', { status: 'hiatus' })],
  activities: [
    { id: 1, name: 'Tag', scope: 'activity', type: 'Games', subtype: null },
    { id: 2, name: 'Games Class', scope: 'class', type: 'Games', subtype: null },
  ],
  events: [
    {
      id: 1,
      name: 'Camping Weekend 2025',
      event_type: 'weekend',
      year: 2025,
      start_date: '2025-06-14',
      site_id: 'camp-onas',
    },
    {
      id: 2,
      name: 'Camping Weekend 2026',
      event_type: 'weekend',
      year: 2026,
      start_date: '2026-12-20',
      site_id: 'camp-onas',
    },
    {
      id: 3,
      name: 'Winter Adventure 2025',
      event_type: 'extended',
      year: 2025,
      start_date: '2025-12-27',
      site_id: 'the-y-at-watson-woods',
    },
  ],
  roles: [
    { id: 1, person_id: 1, activity_id: 2, event_id: 1, leadership_type: 'solo', how_it_went: null },
    { id: 2, person_id: 3, activity_id: 2, event_id: 1, leadership_type: 'partner', how_it_went: null },
    { id: 3, person_id: 1, activity_id: 1, event_id: 2, leadership_type: 'solo', how_it_went: null },
  ],
  notes: [],
  service: [],
  volunteers: [],
  outreach: [],
  activityTypes: ['Dancing', 'Games'],
});

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
let current: Data;
let writes: { path: string; method: string; body?: Record<string, unknown> }[];
let fail: string | null;
let failPath: string | null;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-20T12:00:00Z') });
  current = base();
  writes = [];
  fail = null;
  failPath = null;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const path = url.replace('/api/internal/engagement', '');
      const method = init?.method ?? 'GET';
      if (path === '/bootstrap') return json(current);
      writes.push({ path, method, body: init?.body ? JSON.parse(init.body as string) : undefined });
      return fail && (!failPath || path.startsWith(failPath)) ? json({ error: fail }, 409) : json({ id: 77 });
    })
  );
});
afterEach(async () => {
  vi.useRealTimers();
  await cleanup();
});

const open = async (hash = '#/staff?venue=camp-onas&type=Games') => {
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
const select = (c: Element, label: string) =>
  [...c.querySelectorAll('label')].find((l) => l.textContent?.startsWith(label))!.querySelector('select')!;
const input = (c: Element, label: string) =>
  [...c.querySelectorAll('label')].find((l) => l.textContent?.startsWith(label))!.querySelector('input')!;
const names = (c: Element) => [...c.querySelectorAll('ul > li > div > div > p > button')].map((b) => b.textContent);

describe('the brief in the address', () => {
  it('reads and writes the venue, date, kind, and type', () => {
    const full = {
      venue: 'camp-onas',
      date: '2026-12-20',
      type: 'Games',
    };
    const query = 'venue=camp-onas&date=2026-12-20&type=Games';
    expect(briefFromQuery(query)).toEqual(full);
    expect(briefToQuery(full)).toBe(query);
    expect(briefFromQuery(`${query}&event=3`)).toEqual({ ...full, event: 3 });
    expect(briefToQuery({ ...full, event: 3 })).toBe(`${query}&event=3`);
    expect(briefFromQuery('event=abc')).not.toHaveProperty('event');
    expect(briefFromQuery('foo=2&date=soon')).toEqual({
      venue: null,
      date: null,
      type: '',
    });
    expect(briefToQuery(briefFromQuery(''))).toBe('');
  });
});

describe('Staff an event', () => {
  it('opens here, guides you to start with anything, and shows bench depth meanwhile', async () => {
    const c = await open('');
    expect(c.querySelector('nav [aria-current="page"]')?.textContent).toBe('Staff an event');
    expect(c.querySelector('#staff-type')).not.toBeNull();
    expect(c.textContent).toContain('Who has led it');
    expect(c.querySelector('li > div > div > p > button')).toBeNull(); // no list until something is chosen
    expect(c.querySelector('section[aria-label="Bench depth"]')!.textContent).toContain('Dancing');
    await click(buttonWithText(c.querySelector('section[aria-label="Bench depth"]')!, /^Games/));
    expect(window.location.hash).toBe('#/staff?type=Games');
    await choose(select(c, 'Venue'), 'camp-onas');
    expect(window.location.hash).toBe('#/staff?venue=camp-onas&type=Games');
    expect(c.textContent).toContain('1 person for Games at Camp Onas'); // Bo is new to Games, Cy on hiatus
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(c, 'Date'), '2026-12-20');
      input(c, 'Date').dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(window.location.hash).toBe('#/staff?venue=camp-onas&date=2026-12-20&type=Games');
    expect(c.textContent).toContain('for Games at Camp Onas on 2026-12-20');
  });

  it('ranks people with reasons, from the venue and the date', async () => {
    const c = await open();
    expect(names(c)).toEqual(['Ana Expert']); // Bo has no Games history, so is left out
    expect(c.textContent).toContain('Show 1 more with no history in Games');
    const text = c.textContent ?? '';
    expect(text).toContain('Led Games 2 times, last in 2026');
    expect(text).not.toContain('ready to lead');
    expect(c.textContent).not.toContain('Interest');
    expect(text).toContain('Led here 2 times');
    expect(c.querySelector('label select option[value="__new"]')).not.toBeNull(); // a venue can be added
    expect(select(c, 'Venue').value).toBe('camp-onas');
    expect(c.textContent).not.toContain('recurring');
  });

  it('says when someone has also run event staff roles, as a small plus', async () => {
    current.activities.push({ id: 9, name: 'Registrar', scope: 'staff', type: 'Registration', subtype: null });
    current.roles.push({
      id: 9,
      person_id: 1,
      activity_id: 9,
      event_id: 1,
      leadership_type: 'solo',
      how_it_went: null,
    });
    const c = await open();
    expect(c.textContent).toContain('Staffed 1 event role. A small plus when people are otherwise alike.');
  });

  it('filters, includes people away, and edits the weights', async () => {
    const c = await open();
    await click(buttonWithText(c, /^Include unavailable people/));
    expect(names(c)).toContain('Cy Away');
    await click(buttonWithText(c, 'Mentors only'));
    expect(names(c)).toEqual(['Ana Expert']);
    await click(buttonWithText(c, 'Mentors only'));
    expect(names(c)).not.toContain('Bo Newer'); // no history in Games
    await click(buttonWithText(c, 'Include people new to Games'));
    expect(names(c)).toContain('Bo Newer');
    await click(buttonWithText(c, 'Has led at this venue'));
    const input = c.querySelector('details input[type="range"]') as HTMLInputElement;
    const before = c.textContent;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '0');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(c.textContent).not.toBe(before);
    expect(input.value).toBe('0');
  });

  it('marks someone as having said no, or as unavailable, and brings them back', async () => {
    const c = await open();
    const card = (name: string) => [...c.querySelectorAll('li')].find((li) => li.textContent?.includes(name))!;
    await click(buttonWithText(card('Ana Expert'), 'Said no'));
    expect(writes.at(-1)).toMatchObject({
      path: '/outreach',
      method: 'POST',
      body: { person_id: 1, goal: 'staff_slot', status: 'declined', venue_id: 'camp-onas', slot: 'Games' },
    });
    await click(buttonWithText(card('Ana Expert'), 'For 6 months'));
    expect(writes.at(-1)).toMatchObject({
      path: '/outreach',
      body: { person_id: 1, goal: 'invite_lead', status: 'snoozed', snooze_until: '2027-05-20' },
    });
  });

  it('keeps a no to the event it was given for, not to other venues', async () => {
    current.outreach = [
      {
        id: 7,
        person_id: 1,
        goal: 'staff_slot',
        status: 'declined',
        contacted_on: '2026-11-01',
        snooze_until: null,
        note: null,
        venue_id: 'pendle-hill',
        slot: 'Games',
      },
    ];
    const c = await open('#/staff?venue=pendle-hill&type=Games');
    expect(names(c)).not.toContain('Ana Expert'); // said no for this very event
    await cleanup();
    const d = await open('#/staff?venue=camp-onas&type=Games');
    expect(names(d)).toContain('Ana Expert'); // free to say yes elsewhere
    expect(d.textContent).toContain('Said no for');
    await click(buttonWithText(d, 'Said no'));
    expect(writes.at(-1)).toMatchObject({ path: '/outreach', method: 'POST', body: { venue_id: 'camp-onas' } });
    await cleanup();
    const e = await open('#/staff?type=Games');
    expect(names(e)).toContain('Ana Expert'); // a type alone says nothing about which event
  });

  it('names what someone is unavailable until, and lets them back in', async () => {
    const snooze = (id: number, person_id: number, snooze_until: string | null) => ({
      id,
      person_id,
      goal: 'invite_lead',
      status: 'snoozed',
      contacted_on: null,
      snooze_until,
      note: null,
    });
    current.outreach = [snooze(20, 1, '2027-03-01'), snooze(21, 2, null)];
    const c = await open('#/staff?venue=camp-onas&type=Games');
    await click(buttonWithText(c, /^Include unavailable people/));
    expect(c.textContent).toContain('Unavailable until 2027-03-01');
    await click(buttonWithText(c, 'Back in play'));
    expect(writes.at(-1)).toMatchObject({ path: '/outreach/20', method: 'DELETE' });
    await cleanup();
    current.outreach = [snooze(21, 2, null)];
    const d = await open('#/staff?venue=camp-onas&type=Games');
    await click(buttonWithText(d, /^Include unavailable people/));
    await click(buttonWithText(d, /^Include people new to/));
    expect(d.textContent).toContain('Unavailable');
    expect(d.textContent).not.toContain('Unavailable until 2027');
  });

  it('focuses the field from a start tile', async () => {
    const c = await open('');
    await click(buttonWithText(c, /^Venue/));
    expect(document.activeElement?.id).toBe('staff-venue');
  });

  it('turns a shortlisted ask for this very search into a no, and matches asks with no slot or date', async () => {
    const ask = (id: number, over = {}) => ({
      id,
      person_id: 1,
      goal: 'staff_slot',
      status: 'suggested',
      contacted_on: null,
      snooze_until: null,
      note: null,
      venue_id: 'camp-onas',
      slot: 'Games',
      plan_date: '2026-12-20',
      ...over,
    });
    current.outreach = [ask(9)];
    const c = await open('#/staff?venue=camp-onas&type=Games&date=2026-12-20');
    await click(buttonWithText(c, 'Said no'));
    expect(writes.at(-1)).toMatchObject({ path: '/outreach/9', method: 'PUT', body: { status: 'declined' } });
    await cleanup();
    current.outreach = [ask(10, { status: 'declined', slot: null, plan_date: null, venue_id: 'pendle-hill' })];
    const d = await open('#/staff?date=2026-12-20');
    expect(names(d)).toContain('Ana Expert'); // a no with no slot or date is for another event
    await cleanup();
    current.outreach = [ask(11, { slot: null, plan_date: null })];
    const e = await open('#/staff?venue=camp-onas');
    expect(names(e)).toContain('Ana Expert');
    await cleanup();
    current.outreach = [
      ask(12, { status: 'declined', slot: 'Dance' }), // another type
      ask(13, { venue_id: 'pendle-hill' }), // another venue
      ask(14, { plan_date: '2027-01-01' }), // another date
      ask(15, { status: 'declined', slot: null, venue_id: null, plan_date: null }), // no details at all
    ];
    const f = await open('#/staff?venue=camp-onas&type=Games&date=2026-12-20');
    expect(names(f)).toContain('Ana Expert');
    expect(f.textContent).not.toContain('Said no for');
    await cleanup();
    current.outreach = [ask(16, { status: 'declined', venue_id: null, plan_date: '2027-01-01' })];
    const g = await open('#/staff?venue=camp-onas&type=Games');
    expect(g.textContent).toContain('Said no for 2027-01-01, Games');
  });

  it('hides those who said no or are unavailable until asked, and says so', async () => {
    current.outreach = [
      {
        id: 7,
        person_id: 1,
        goal: 'staff_slot',
        status: 'declined',
        contacted_on: '2026-11-01',
        snooze_until: null,
        note: null,
        venue_id: 'camp-onas',
        slot: 'Games',
      },
      {
        id: 8,
        person_id: 2,
        goal: 'invite_lead',
        status: 'snoozed',
        contacted_on: null,
        snooze_until: '2027-03-01',
        note: null,
      },
    ];
    const c = await open('#/staff?venue=camp-onas&type=Games');
    expect(names(c)).not.toContain('Ana Expert');
    expect(buttonWithText(c, /^Include unavailable people/)?.textContent).toContain('+2');
    await click(buttonWithText(c, /^Include unavailable people/));
    expect(names(c)).toContain('Ana Expert');
    expect(c.textContent).toContain('Said no');
    await click(buttonWithText(c, 'Back in play'));
    expect(writes.at(-1)).toMatchObject({ path: '/outreach/7', method: 'DELETE' });
  });

  it('says when no one matches, and offers all of a long list', async () => {
    const c = await open('#/staff?venue=camp-onas&type=Dancing');
    expect(c.textContent).toContain('No one matches');
    expect(c.textContent).toContain('Show 2 more with no history in Dancing');
    await cleanup();
    const many = base();
    many.people = Array.from({ length: 20 }, (_, i) => person(i + 1, `Person ${String(i + 1).padStart(2, '0')}`));
    many.roles = [];
    many.notes = [];
    current = many;
    const d = await open('#/staff?venue=camp-onas');
    expect(d.querySelectorAll('ul > li > div > div > p > button')).toHaveLength(15);
    await click(buttonWithText(d, 'Show all 20'));
    expect(d.querySelectorAll('ul > li > div > div > p > button')).toHaveLength(20);
  });
});

describe('the slate', () => {
  it('shortlists someone for this slot, and shows a person already shortlisted', async () => {
    const c = await open();
    await click([...c.querySelectorAll('button')].find((b) => b.textContent === 'Shortlist') ?? null);
    expect(writes.at(-1)).toEqual({
      path: '/outreach',
      method: 'POST',
      body: {
        person_id: 1,
        goal: 'staff_slot',
        status: 'suggested',
        venue_id: 'camp-onas',
        plan_date: null,
        slot: 'Games',
      },
    });
    current.outreach = [
      {
        id: 5,
        person_id: 1,
        goal: 'staff_slot',
        status: 'suggested',
        contacted_on: null,
        snooze_until: null,
        note: null,
        venue_id: 'camp-onas',
        slot: 'Games',
      },
    ];
    await cleanup();
    const d = await open();
    expect(d.querySelector('section[aria-label="Asks"]')!.textContent).toContain('Ana Expert');
    expect(d.textContent).toContain('On the shortlist');
  });

  it('moves an ask along: asked, yes, no, and removes it', async () => {
    current.outreach = [
      {
        id: 5,
        person_id: 1,
        goal: 'staff_slot',
        status: 'suggested',
        contacted_on: null,
        snooze_until: null,
        note: null,
        venue_id: 'camp-onas',
        slot: 'Games',
      },
      {
        id: 6,
        person_id: 2,
        goal: 'staff_slot',
        status: 'contacted',
        contacted_on: '2026-11-10',
        snooze_until: null,
        note: null,
        venue_id: 'camp-onas',
        slot: 'Games',
      },
      {
        id: 7,
        person_id: 3,
        goal: 'staff_slot',
        status: 'accepted',
        contacted_on: '2026-11-01',
        snooze_until: null,
        note: null,
        venue_id: 'camp-onas',
        slot: 'Games',
      },
      {
        id: 8,
        person_id: 99,
        goal: 'staff_slot',
        status: 'declined',
        contacted_on: null,
        snooze_until: null,
        note: null,
        venue_id: 'camp-onas',
        slot: 'Games',
      },
      {
        id: 9,
        person_id: 1,
        goal: 'staff_slot',
        status: 'suggested',
        contacted_on: null,
        snooze_until: null,
        note: null,
        venue_id: 'camp-onas',
        slot: 'Dance',
      }, // another slot
    ];
    const c = await open();
    const slate = c.querySelector('section[aria-label="Asks"]')!;
    await choose(select(slate, 'Show'), 'all');
    expect(slate.textContent).toContain('Someone'); // a person no longer in the list
    expect(slate.textContent).toContain('Dance'); // every ask is listed, whatever it was for
    await click(buttonWithText(slate, 'Mark asked'));
    expect(writes.at(-1)).toMatchObject({
      path: '/outreach/5',
      method: 'PUT',
      body: { status: 'contacted', contacted_on: '2026-11-20', slot: 'Games' },
    });
    await click(buttonWithText(slate, 'Said yes'));
    expect(writes.at(-1)).toMatchObject({
      path: '/outreach/6',
      body: { status: 'accepted', contacted_on: '2026-11-10' },
    });
    await click(buttonWithText(slate, 'Said no'));
    expect(writes.at(-1)).toMatchObject({ path: '/outreach/6', body: { status: 'declined' } });
    await click(slate.querySelector('[aria-label="Remove Ana Expert from the list"]'));
    expect(writes.at(-1)).toMatchObject({ path: '/outreach/5', method: 'DELETE' });
    await click(buttonWithText(slate, 'Record the role'));
    await settle();
    expect(window.location.hash).toBe('#/events');
  });

  it('shows asks still waiting by default, and filters by answer', async () => {
    const ask = (id: number, person_id: number, status: string) => ({
      id,
      person_id,
      goal: 'staff_slot',
      status,
      contacted_on: null,
      snooze_until: null,
      note: null,
      venue_id: 'camp-onas',
      slot: 'Games',
    });
    current.outreach = [ask(1, 1, 'suggested'), ask(2, 2, 'accepted'), ask(3, 3, 'declined')];
    const c = await open();
    const panel = c.querySelector('section[aria-label="Asks"]')!;
    expect(panel.textContent).toContain('Ana Expert');
    expect(panel.textContent).not.toContain('Bo Newer');
    expect(panel.textContent).not.toContain('Cy Away');
    await choose(select(panel, 'Show'), 'accepted');
    expect(panel.textContent).toContain('Bo Newer');
    expect(panel.textContent).not.toContain('Ana Expert');
    await choose(select(panel, 'Show'), 'declined');
    expect(panel.textContent).toContain('Cy Away');
    await choose(select(panel, 'Show'), 'all');
    expect(['Ana Expert', 'Bo Newer', 'Cy Away'].every((n) => panel.textContent?.includes(n))).toBe(true);
  });

  it('shows why an ask failed', async () => {
    const c = await open();
    fail = 'already exists';
    await click([...c.querySelectorAll('button')].find((b) => b.textContent === 'Shortlist') ?? null);
    expect(c.textContent).toContain('already exists');
  });

  it('opens a person, and tells who was contacted lately', async () => {
    current.outreach = [
      {
        id: 3,
        person_id: 2,
        goal: 'invite_back',
        status: 'contacted',
        contacted_on: '2026-11-02',
        snooze_until: null,
        note: null,
      },
    ];
    const c = await open('#/staff?venue=camp-onas');
    expect(c.textContent).toContain('Contacted 2026-11-02');
    await click(buttonWithText(c, 'Bo Newer'));
    await settle();
    expect(window.location.hash).toBe('#/people/2');
  });
});

describe('bench depth', () => {
  it('flags thin types and counts mentors', async () => {
    const c = await open();
    const bench = c.querySelector('section[aria-label="Bench depth"]')!.textContent;
    expect(bench).toContain('1 of 2, 1 mentor');
    expect(bench).toContain('thin');
  });
});

describe('odd data', () => {
  it('names an ask with an unusual status', async () => {
    current.outreach = [
      {
        id: 5,
        person_id: 1,
        goal: 'staff_slot',
        status: 'snoozed',
        contacted_on: null,
        snooze_until: null,
        note: null,
        venue_id: 'camp-onas',
        slot: 'Games',
      },
    ];
    const c = await open();
    expect(c.textContent).toContain('snoozed');
  });

  it('copes with no outreach list, an unknown venue, and no venue at all', async () => {
    current.outreach = undefined;
    current.events = [
      {
        id: 2,
        name: 'Mystery Weekend 2026',
        event_type: 'weekend',
        year: 2026,
        start_date: '2026-12-01',
        site_id: 'unknown-place',
      },
    ];
    const c = await open('#/staff?venue=unknown-place&type=Games');
    expect([...select(c, 'Venue').options].map((o) => o.textContent)).toContain('Unknown Place');
    expect(c.textContent).toContain('for Games at Unknown Place');
    await cleanup();
    const d = await open('#/staff?type=Games');
    expect(d.textContent).not.toContain('Who has led it'); // a type alone is enough
    expect(d.textContent).toContain('for Games');
  });

  it('can step back from a venue', async () => {
    const c = await open('#/staff?venue=camp-onas&type=Games');
    await choose(select(c, 'Venue'), '');
    expect(window.location.hash).not.toContain('venue=');
  });

  it('shows a healthy bench in the normal color and pluralizes mentors', async () => {
    current.people = Array.from({ length: 4 }, (_, i) => person(i + 1, `Leader ${i + 1}`, { mentor: i < 2 ? 1 : 0 }));
    current.roles = current.people.map((p, i) => ({
      id: i + 1,
      person_id: p.id,
      activity_id: 2,
      event_id: 1,
      leadership_type: 'solo' as const,
      how_it_went: null,
    }));
    const c = await open();
    const bench = c.querySelector('section[aria-label="Bench depth"]')!;
    expect(bench.textContent).toContain('4 of 4, 2 mentors');
    expect(bench.innerHTML).not.toContain('bg-amber-500" style="width: 100%');
  });
});

describe('distance', () => {
  beforeEach(() => {
    current.locations = [
      { person_id: 1, city: 'Ottsville', state: 'PA', lat: 40.31, lng: -75.1 },
      { person_id: 2, city: 'Boston', state: 'MA', lat: 42.36, lng: -71.06 },
    ];
  });
  it('shows where people are near, and limits the list by miles', async () => {
    const c = await open();
    expect(c.textContent).toContain('Near Ottsville, PA');
    expect(c.textContent).toContain('About 0 miles away (Ottsville)');
    expect(c.textContent).toContain('of Camp Onas. People with no known location stay in.');
    await click(buttonWithText(c, 'Include people new to Games'));
    expect(names(c)).toContain('Bo Newer');
    await choose(select(c, 'Live within'), '50');
    expect(names(c)).not.toContain('Bo Newer');
    expect(names(c)).toContain('Ana Expert');
    await choose(select(c, 'Live within'), '0');
    expect(names(c)).toContain('Bo Newer');
  });
  it('offers no distance when nobody is located or the venue is unknown', async () => {
    current.locations = [];
    const c = await open();
    expect(c.textContent).not.toContain('Live within');
    await cleanup();
    current.locations = [{ person_id: 1, city: 'Ottsville', state: 'PA', lat: 40.31, lng: -75.1 }];
    const d = await open('#/staff?venue=unknown-place&type=Games');
    expect(d.textContent).not.toContain('Live within');
  });
});

describe('any one of type, venue, and date', () => {
  it('lists people with only a type', async () => {
    const c = await open('#/staff?type=Games');
    expect(names(c)).toEqual(['Ana Expert']);
    expect(c.textContent).toContain('1 person for Games');
    expect(c.querySelectorAll('dl > div')).toHaveLength(2); // experience and availability only
  });

  it('lists everyone with only a venue, and scores nearness but not timing', async () => {
    const c = await open('#/staff?venue=camp-onas');
    expect(names(c)).toEqual(['Ana Expert', 'Bo Newer']);
    expect(c.textContent).toContain('2 people at Camp Onas');
    expect(c.textContent).toContain('Led here 2 times');
    expect(c.textContent).not.toContain('Include people new to'); // only offered once a type is chosen
    expect(c.textContent).not.toContain('Timing');
    expect(c.textContent).toContain('Near');
  });

  it('lists everyone with only a date, and scores timing but not nearness', async () => {
    const c = await open('#/staff?date=2026-12-20');
    expect(names(c)).toEqual(['Ana Expert', 'Bo Newer']);
    expect(c.textContent).toContain('2 people on 2026-12-20');
    expect(c.textContent).toContain('near this time of year');
    expect(c.textContent).not.toContain('Has led at this venue');
    expect(c.textContent).not.toContain('Near63');
  });

  it('shortlists from a partial search, leaving out what was not chosen', async () => {
    const c = await open('#/staff?date=2026-12-20');
    await click([...c.querySelectorAll('button')].find((b) => b.textContent === 'Shortlist') ?? null);
    expect(writes.at(-1)).toEqual({
      path: '/outreach',
      method: 'POST',
      body: {
        person_id: 1,
        goal: 'staff_slot',
        status: 'suggested',
        venue_id: null,
        plan_date: '2026-12-20',
        slot: null,
      },
    });
  });

  it('clears the choices, and returns to the guide', async () => {
    const c = await open('#/staff?venue=camp-onas&type=Games');
    await click(buttonWithText(c, 'Clear'));
    expect(c.querySelector('#staff-type')).not.toBeNull();
    expect(c.textContent).toContain('Who has led it');
  });
});

describe('planning for a venue', () => {
  const pickWatson = async (c: Element) => {
    await choose(select(c, 'Venue'), 'the-y-at-watson-woods');
    await choose(select(c, 'Type'), 'Games');
  };
  const shortlistFirst = (c: Element) =>
    click([...c.querySelectorAll('button')].find((b) => b.textContent === 'Shortlist') ?? null);
  const setDate = async (c: Element, value: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(c, 'Date'), value);
      input(c, 'Date').dispatchEvent(new Event('input', { bubbles: true }));
    });

  it('needs only a venue and a type, and no event is involved', async () => {
    const c = await open('#/staff');
    await pickWatson(c);
    expect(names(c).length).toBeGreaterThan(0);
    expect(c.textContent).not.toContain('calendar');
    expect(window.location.hash).toBe('#/staff?venue=the-y-at-watson-woods&type=Games');
  });

  it('shortlists by venue and slot, without creating an event', async () => {
    const c = await open('#/staff');
    await pickWatson(c);
    await shortlistFirst(c);
    expect(writes.filter((w) => w.path === '/event')).toEqual([]);
    expect(writes.at(-1)).toEqual({
      path: '/outreach',
      method: 'POST',
      body: {
        person_id: expect.any(Number),
        goal: 'staff_slot',
        status: 'suggested',
        venue_id: 'the-y-at-watson-woods',
        plan_date: null,
        slot: 'Games',
      },
    });
  });

  it('keeps the planned date on the ask, and lists every ask with its venue and date', async () => {
    current.outreach = [
      {
        id: 5,
        person_id: 2,
        goal: 'staff_slot',
        status: 'suggested',
        contacted_on: null,
        snooze_until: null,
        note: null,
        venue_id: 'the-y-at-watson-woods',
        plan_date: '2027-01-02',
        slot: 'Games',
      },
      {
        id: 6,
        person_id: 1,
        goal: 'staff_slot',
        status: 'suggested',
        contacted_on: null,
        snooze_until: null,
        note: null,
        venue_id: 'the-y-at-watson-woods',
        plan_date: null,
        slot: 'Games',
      },
    ];
    const c = await open('#/staff');
    await pickWatson(c);
    await setDate(c, '2027-01-02');
    const slate = c.querySelector('section[aria-label="Asks"]')!.textContent;
    expect(slate).toContain('Bo Newer');
    expect(slate).toContain('Ana Expert');
    expect(slate).toContain('Games · The Y at Watson Woods · 2027-01-02');
    await shortlistFirst(c);
    expect(writes.at(-1)!.body).toMatchObject({ plan_date: '2027-01-02' });
  });

  it('reports why a shortlist failed', async () => {
    const c = await open('#/staff');
    await pickWatson(c);
    fail = 'already exists';
    await shortlistFirst(c);
    expect(c.textContent).toContain('already exists');
  });

  it('follows a change of date or venue', async () => {
    const c = await open('#/staff?venue=camp-onas&type=Games');
    await choose(select(c, 'Venue'), 'the-y-at-watson-woods');
    expect(window.location.hash).toContain('venue=the-y-at-watson-woods');
    await setDate(c, '2027-01-02');
    expect(window.location.hash).toContain('date=2027-01-02');
    await setDate(c, '');
    expect(window.location.hash).not.toContain('date=');
  });
});

describe('adding a venue', () => {
  const fill = async (c: Element, name: string, address: string) => {
    const [n, z] = [...c.querySelectorAll('form input')] as HTMLInputElement[];
    for (const [el, v] of [
      [n, name],
      [z, address],
    ] as const)
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
  };

  it('adds a venue from a name and an address, then chooses it', async () => {
    const c = await open();
    await choose(select(c, 'Venue'), '__new');
    expect(buttonWithText(c, 'Add venue')!.disabled).toBe(true);
    await fill(c, ' New Place ', ' 609 Geigel Hill Rd, Ottsville, PA ');
    await click(buttonWithText(c, 'Add venue'));
    expect(writes.at(-1)).toEqual({
      path: '/venue',
      method: 'POST',
      body: { name: 'New Place', address: '609 Geigel Hill Rd, Ottsville, PA' },
    });
    await settle();
    expect(c.querySelector('form')).toBeNull();
    expect(window.location.hash).toContain('venue=77');
  });

  it('shows why it could not be added, and can be cancelled', async () => {
    const c = await open();
    await choose(select(c, 'Venue'), '__new');
    await fill(c, 'X', 'Nowhere Lane');
    fail = 'That address could not be found.';
    await click(buttonWithText(c, 'Add venue'));
    expect(c.textContent).toContain('address could not be found');
    expect(c.querySelector('form')).not.toBeNull();
    await click(buttonWithText(c, 'Cancel'));
    expect(c.querySelector('form')).toBeNull();
  });

  it('lists venues added in the tool, and uses their place for distance', async () => {
    current.venues = [{ id: 'my-place', name: 'My Place', city: 'Ottsville', state: 'PA', lat: 40.3, lng: -75.1 }];
    current.locations = [{ person_id: 1, city: 'Ottsville', state: 'PA', lat: 40.31, lng: -75.1 }];
    const c = await open('#/staff?venue=my-place&date=2027-06-18&type=Games');
    expect([...select(c, 'Venue').options].map((o) => o.textContent)).toContain('My Place');
    expect(c.textContent).toContain('Live within');
    expect(c.textContent).toContain('of My Place.');
  });
});

describe('experts', () => {
  it('marks someone an expert in the type, and takes the mark back', async () => {
    const c = await open();
    await click(buttonWithText(c, 'Mark as an expert in Games'));
    expect(writes.at(-1)).toEqual({ path: '/expertise', method: 'POST', body: { person_id: 1, type: 'Games' } });
    current.expertise = [{ id: 4, person_id: 1, type: 'Games', note: null }];
    await cleanup();
    const d = await open();
    expect(d.textContent).toContain('Marked an expert in Games');
    await click(buttonWithText(d, 'Remove expert mark for Games'));
    expect(writes.at(-1)).toMatchObject({ path: '/expertise/4', method: 'DELETE' });
  });
});

describe('odd links', () => {
  it('copes with a venue no one knows', async () => {
    const c = await open('#/staff?venue=nowhere&date=2027-03-01&type=Games');
    expect(window.location.hash).toContain('venue=nowhere');
    await click([...c.querySelectorAll('button')].find((b) => b.textContent === 'Shortlist') ?? null);
    expect(writes.at(-1)!.body).toMatchObject({ venue_id: 'nowhere', plan_date: '2027-03-01' });
  });
});

describe('what someone has led, on the card', () => {
  it('opens a list of titles for the type, and can show everything they led', async () => {
    current.roles.push({
      id: 9,
      person_id: 1,
      activity_id: 3,
      event_id: 1,
      leadership_type: 'assisting',
      how_it_went: null,
    });
    current.roles.push({
      id: 10,
      person_id: 1,
      activity_id: 3,
      event_id: 2,
      leadership_type: 'assisting',
      how_it_went: null,
    });
    current.roles.push({
      id: 11,
      person_id: 1,
      activity_id: 4,
      event_id: 1,
      leadership_type: 'solo',
      how_it_went: null,
    });
    current.roles.push({
      id: 12,
      person_id: 1,
      activity_id: 4,
      event_id: 2,
      leadership_type: 'partner',
      how_it_went: null,
    });
    current.activities.push({ id: 3, name: 'Waltz', scope: 'class', type: 'Dancing', subtype: null });
    current.activities.push({ id: 4, name: 'Foxtrot', scope: 'class', type: 'Dancing', subtype: null });
    const c = await open();
    const ana = [...c.querySelectorAll('li')].find((l) => l.textContent?.includes('Ana Expert'))!;
    const summary = ana.querySelector('details summary')!;
    expect(summary.textContent).toContain('What they have led (2 in Games, 4 in all)');
    expect(ana.textContent).toContain('Games Class');
    expect(ana.textContent).toContain('led once, last in 2025');
    expect(ana.textContent).not.toContain('Waltz');
    await click(buttonWithText(ana, 'Show all 4'));
    expect(ana.textContent).toContain('Waltz');
    expect(ana.textContent).toContain('Dancing');
    expect(ana.textContent).toContain('helped 2 times, last in 2026');
    expect(ana.textContent).toContain('Foxtrot');
    expect(ana.textContent).toContain('led 2 times, last in 2026');
    await click(buttonWithText(ana, 'Only Games'));
    expect(ana.textContent).not.toContain('Waltz');
  });

  it('says so when someone has nothing in the type, and shows nothing for someone with no history', async () => {
    const c = await open('#/staff?venue=camp-onas&type=Dancing');
    await click(buttonWithText(c, /^Include unavailable people/));
    await click(buttonWithText(c, 'Include people new to Dancing'));
    const cy = [...c.querySelectorAll('li')].find((l) => l.textContent?.includes('Cy Away'))!;
    expect(cy.querySelector('details')!.textContent).toContain('Nothing in Dancing');
    await cleanup();
    current.roles = [];
    const d = await open();
    expect(d.querySelector('li details')).toBeNull();
  });
});
