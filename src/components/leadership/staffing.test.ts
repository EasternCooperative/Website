import { describe, expect, it } from 'vitest';
import {
  DEFAULT_STAFF_FILTERS,
  DEFAULT_STAFF_WEIGHTS,
  benchDepth,
  candidatesFor,
  milesBetween,
  milesTo,
  slotLabel,
  type Brief,
} from './staffing';
import type { Data, Person, Role } from './model';

// Placeholder names only.
const person = (id: number, name: string, over: Partial<Person> = {}): Person => ({
  id,
  name,
  email: null,
  leader_slug: null,
  status: 'active',
  mentor: 0,
  notes: null,
  ...over,
});
const role = (
  id: number,
  person_id: number,
  activity_id: number,
  event_id: number,
  leadership_type: Role['leadership_type'] = 'solo'
): Role => ({
  id,
  person_id,
  activity_id,
  event_id,
  leadership_type,
  how_it_went: null,
});
const data: Data = {
  people: [
    person(1, 'Ana Expert', { mentor: 1 }),
    person(2, 'Bo Newer'),
    person(3, 'Cy Away', { status: 'hiatus' }),
    person(4, 'Di Gone', { status: 'inactive' }),
    person(5, 'Ed Blocked'),
    person(6, 'Flo Busy'),
    person(7, 'Gus Nobody'),
  ],
  activities: [
    { id: 1, name: 'Tag', scope: 'activity', type: 'Games', subtype: null },
    { id: 2, name: 'Games Class', scope: 'class', type: 'Games', subtype: null },
    { id: 3, name: 'Waltz', scope: 'class', type: 'Dancing', subtype: null },
  ],
  events: [
    { id: 1, name: 'Camp 2024', event_type: 'weekend', year: 2024, start_date: '2024-06-15', site_id: 'camp-onas' },
    { id: 2, name: 'Winter 2025', event_type: 'extended', year: 2025, start_date: '2025-12-27', site_id: 'watson' },
    { id: 3, name: 'Camp 2026', event_type: 'weekend', year: 2026, start_date: '2026-06-20', site_id: 'camp-onas' },
    { id: 4, name: 'Winter 2027', event_type: 'extended', year: 2027, start_date: '2027-01-05', site_id: 'watson' },
  ],
  roles: [
    role(1, 1, 2, 1),
    role(2, 1, 2, 2),
    role(3, 1, 1, 3),
    role(4, 2, 1, 2, 'assisting'),
    role(5, 3, 2, 1),
    role(6, 4, 2, 1),
    role(7, 5, 2, 1),
    role(8, 6, 2, 1),
    role(9, 6, 3, 3), // Flo already leads Waltz at Camp 2026
  ],
  notes: [
    {
      id: 1,
      person_id: 2,
      kind: 'ready',
      focus: 'games class',
      body: 'Wants to lead',
      author: 'x',
      created_at: '2026-01-01',
    },
    { id: 2, person_id: 7, kind: 'ready', focus: 'puppets', body: '', author: 'x', created_at: '2026-01-01' },
    { id: 3, person_id: 7, kind: 'note', focus: null, body: 'not a ready note', author: 'x', created_at: '2026-01-01' },
    { id: 4, person_id: 3, kind: 'ready', focus: null, body: '', author: 'x', created_at: '2026-01-01' },
  ],
  outreach: [
    {
      id: 1,
      person_id: 5,
      goal: 'invite_back',
      status: 'do_not_contact',
      contacted_on: null,
      snooze_until: null,
      note: null,
    },
    {
      id: 2,
      person_id: 1,
      goal: 'staff_slot',
      status: 'contacted',
      contacted_on: '2026-11-10',
      snooze_until: null,
      note: null,
      venue_id: 'camp-onas',
      plan_date: '2026-06-20',
      slot: 'Games',
    },
    {
      id: 3,
      person_id: 2,
      goal: 'invite_back',
      status: 'contacted',
      contacted_on: '2025-01-01',
      snooze_until: null,
      note: null,
    },
  ],
  activityTypes: ['Dancing', 'Games', 'Music'],
};
const brief: Brief = {
  venue: 'camp-onas',
  date: '2026-06-20',
  type: 'Games',
};
const everyone = { ...DEFAULT_STAFF_FILTERS, showEveryone: true };
const run = (b: Brief = brief, f = DEFAULT_STAFF_FILTERS, miles?: Map<number, number>) =>
  candidatesFor(data, b, DEFAULT_STAFF_WEIGHTS, f, '2026-11-20', miles);
const seg = (name: string, key: string) =>
  run()
    .find((c) => c.person.name === name)!
    .segments.find((s) => s.key === key)!;

describe('slotLabel', () => {
  it('names the slot from its parts', () => {
    expect(slotLabel(brief)).toBe('Games');
    expect(slotLabel({ ...brief, type: '' })).toBe('');
  });
});

describe('candidatesFor', () => {
  it('ranks by experience first, and keeps away and blocked people out unless asked', () => {
    const names = run().map((c) => c.person.name);
    expect(names[0]).toBe('Ana Expert');
    expect(names).not.toContain('Cy Away');
    expect(names).not.toContain('Di Gone');
    expect(names).not.toContain('Ed Blocked'); // asked not to be contacted
    expect(run(brief, { ...DEFAULT_STAFF_FILTERS, includeAway: true }).map((c) => c.person.name)).toEqual(
      expect.arrayContaining(['Cy Away', 'Di Gone'])
    );
  });

  it('explains experience in words, counting helping at half and a specific activity extra', () => {
    const ana = seg('Ana Expert', 'experience');
    expect(ana.detail).toBe('Led Games 3 times, last in 2026');
    expect(ana.value).toBeCloseTo(1 - Math.exp(-2.5 / 6), 5); // two classes and an activity worth half
    expect(seg('Bo Newer', 'experience').detail).toBe('Helped with Games');
    const helpedBo = run().find((c) => c.person.name === 'Bo Newer')!.segments[0];
    expect(helpedBo.detail).toBe('Helped with Games');
    expect(helpedBo.value).toBeCloseTo(1 - Math.exp(-0.25 / 6), 5); // helping with an activity is a quarter
    expect(helpedBo.value).toBeLessThan(ana.value);
  });

  it('reads availability from status, with mentors a little higher', () => {
    expect(seg('Ana Expert', 'availability')).toEqual({ key: 'availability', value: 1, detail: 'Mentor' });
    const away = candidatesFor(
      data,
      brief,
      DEFAULT_STAFF_WEIGHTS,
      { ...DEFAULT_STAFF_FILTERS, includeAway: true },
      '2026-11-20'
    );
    expect(away.find((c) => c.person.name === 'Cy Away')!.segments[1]).toMatchObject({
      value: 0.3,
      detail: 'On hiatus',
    });
    expect(away.find((c) => c.person.name === 'Di Gone')!.segments[1]).toMatchObject({
      value: 0.1,
      detail: 'Inactive',
    });
  });

  it('counts leading at the same venue and near the same time of year, and uses distance when known', () => {
    expect(seg('Ana Expert', 'nearness')).toMatchObject({ detail: 'Led here 2 times' });
    expect(seg('Ana Expert', 'nearness').value).toBeCloseTo(1 - Math.exp(-1), 5);
    expect(seg('Ana Expert', 'timing')).toMatchObject({ detail: 'Led 2 times near this time of year' });
    const withMiles = run(brief, everyone, new Map([[7, 30]]));
    expect(withMiles.find((c) => c.person.name === 'Gus Nobody')!.segments[2]).toMatchObject({
      value: 0.8,
      detail: 'About 30 miles away',
    });
    // Winter wraps the new year: Dec 27 is near Jan 5
    const winter = candidatesFor(
      data,
      { ...brief, venue: 'watson', date: '2027-01-05' },
      DEFAULT_STAFF_WEIGHTS,
      DEFAULT_STAFF_FILTERS,
      '2026-11-20'
    );
    expect(winter.find((c) => c.person.name === 'Ana Expert')!.segments[3].detail).toBe(
      'Led 1 time near this time of year'
    );
  });

  it('leaves out people with no history in the type unless asked to show everyone', () => {
    expect(run().map((c) => c.person.name)).toEqual(['Ana Expert', 'Flo Busy', 'Bo Newer']);
    expect(run(brief, everyone).map((c) => c.person.name)).toContain('Gus Nobody');
    expect(run({ ...brief, type: 'Music' }).map((c) => c.person.name)).toEqual([]);
  });

  it('keeps someone marked an expert in the type even with no history in it', () => {
    const d: Data = { ...data, expertise: [{ id: 1, person_id: 7, type: 'Games', note: null }] };
    const r = candidatesFor(d, brief, DEFAULT_STAFF_WEIGHTS, DEFAULT_STAFF_FILTERS, '2026-11-20');
    expect(r.map((c) => c.person.name)).toContain('Gus Nobody');
  });

  it('filters to people who led at the venue, or who mentor', () => {
    expect(run(brief, { ...DEFAULT_STAFF_FILTERS, ledHere: true }).map((c) => c.person.name)).toEqual([
      'Ana Expert',
      'Flo Busy',
    ]);
    expect(run(brief, { ...DEFAULT_STAFF_FILTERS, mentorsOnly: true }).map((c) => c.person.name)).toEqual([
      'Ana Expert',
    ]);
  });

  it('finds the ask for this venue, date, and slot, and anyone contacted lately', () => {
    const ana = run().find((c) => c.person.name === 'Ana Expert')!;
    expect(ana.ask).toMatchObject({ id: 2, status: 'contacted' });
    expect(ana.lastContacted).toBe('2026-11-10');
    const bo = run().find((c) => c.person.name === 'Bo Newer')!;
    expect(bo.ask).toBeNull();
    expect(bo.lastContacted).toBeNull(); // contacted a year and a half ago
    expect(run({ ...brief, type: 'Dancing' }, everyone).find((c) => c.person.name === 'Ana Expert')!.ask).toBeNull(); // another type
  });

  it('matches an ask on whatever is set, and lets what is left open match anything', () => {
    const ana = (b: Brief) => run(b, everyone).find((c) => c.person.name === 'Ana Expert')!.ask;
    expect(ana({ venue: null, date: null, type: 'Games' })).toMatchObject({ id: 2 }); // asked about Games, anywhere
    expect(ana({ venue: 'camp-onas', date: '2026-06-20', type: 'Games' })).toMatchObject({ id: 2 });
    expect(ana({ venue: 'camp-onas', date: null, type: '' })).toMatchObject({ id: 2 }); // any type, this venue
    expect(ana({ venue: 'watson', date: null, type: 'Games' })).toBeNull(); // asked for another venue
    expect(ana({ venue: null, date: '2027-01-05', type: 'Games' })).toBeNull(); // asked for another date
    expect(ana({ venue: null, date: null, type: 'Dancing' })).toBeNull(); // asked about another type
  });

  it('copes with no event yet, and with a type nobody has led', () => {
    const none = candidatesFor(
      data,
      { venue: null, date: null, type: 'Music' },
      DEFAULT_STAFF_WEIGHTS,
      everyone,
      '2026-11-20'
    );
    expect(none.every((c) => c.total >= 0)).toBe(true);
    // No venue and no date: those parts are not scored, so no card shows an empty bar for them.
    expect(none[0].segments.map((s) => s.key)).toEqual(['experience', 'availability']);
  });

  it('copes with a role whose activity or event is missing', () => {
    const odd: Data = { ...data, roles: [...data.roles, role(99, 1, 99, 1), role(98, 1, 1, 99)] };
    expect(candidatesFor(odd, brief, DEFAULT_STAFF_WEIGHTS, DEFAULT_STAFF_FILTERS, '2026-11-20')).toHaveLength(3);
  });

  it('treats a data set with no outreach at all', () => {
    const bare: Data = { ...data, outreach: undefined };
    expect(
      candidatesFor(bare, brief, DEFAULT_STAFF_WEIGHTS, DEFAULT_STAFF_FILTERS, '2026-11-20').length
    ).toBeGreaterThan(0);
  });

  it('zero weights do not divide by zero', () => {
    const zero = { experience: 0, availability: 0, nearness: 0, timing: 0 };
    expect(candidatesFor(data, brief, zero, DEFAULT_STAFF_FILTERS, '2026-11-20')[0].total).toBe(0);
  });
});

describe('benchDepth', () => {
  it('counts active people who led each type lately, thinnest first', () => {
    const d = benchDepth(data, '2026-11-20');
    expect(d.map((x) => x.type)).toEqual(['Music', 'Dancing', 'Games']);
    expect(d.find((x) => x.type === 'Games')).toEqual({ type: 'Games', ready: 3, ever: 5, mentors: 1 });
    expect(d.find((x) => x.type === 'Music')).toEqual({ type: 'Music', ready: 0, ever: 0, mentors: 0 });
  });
});

describe('distance', () => {
  const venue = { lat: 40.3124, lng: -75.1046 }; // Camp Onas
  const near = { person_id: 1, city: 'Ottsville', state: 'PA', lat: 40.31, lng: -75.1 };
  const far = { person_id: 2, city: 'Boston', state: 'MA', lat: 42.36, lng: -71.06 };

  it('measures straight-line miles', () => {
    expect(milesBetween(venue, venue)).toBe(0);
    expect(milesBetween({ lat: 39.95, lng: -75.17 }, { lat: 40.71, lng: -74.0 })).toBeGreaterThan(75);
    expect(milesBetween({ lat: 39.95, lng: -75.17 }, { lat: 40.71, lng: -74.0 })).toBeLessThan(85);
  });

  it('gives a distance for each located person, and none without a venue', () => {
    expect([...milesTo([near, far], venue).keys()]).toEqual([1, 2]);
    expect(milesTo([near], undefined).size).toBe(0);
    expect(milesTo(undefined, venue).size).toBe(0);
  });

  it('says where someone is near, uses distance in the nearness score, and can limit by miles', () => {
    const located: Data = { ...data, locations: [near, far] };
    const miles = milesTo(located.locations, venue);
    const run2 = (f = everyone) => candidatesFor(located, brief, DEFAULT_STAFF_WEIGHTS, f, '2026-11-20', miles);
    const ana = run2().find((c) => c.person.name === 'Ana Expert')!;
    expect(ana.place).toBe('Ottsville, PA');
    expect(ana.segments[2].detail).toBe('About 0 miles away (Ottsville), Led here 2 times');
    expect(ana.segments[2].value).toBeGreaterThan(0.9);
    expect(run2().find((c) => c.person.name === 'Bo Newer')!.segments[2].detail).toMatch(
      /About 2\d\d miles away \(Boston\)/
    );
    const within = run2({ ...everyone, maxMiles: 50 }).map((c) => c.person.name);
    expect(within).toContain('Ana Expert');
    expect(within).not.toContain('Bo Newer'); // known to live too far away
    expect(within).toContain('Gus Nobody'); // no known location: stays in
    expect(run2().find((c) => c.person.name === 'Gus Nobody')!.place).toBeNull();
  });

  it('names a place with only a state, and no place when neither is known', () => {
    const odd: Data = {
      ...data,
      locations: [
        { person_id: 1, city: null, state: 'PA', lat: 40, lng: -75 },
        { person_id: 2, city: null, state: null, lat: 40, lng: -75 },
      ],
    };
    const r = candidatesFor(odd, brief, DEFAULT_STAFF_WEIGHTS, DEFAULT_STAFF_FILTERS, '2026-11-20');
    expect(r.find((c) => c.person.name === 'Ana Expert')!.place).toBe('PA');
    expect(r.find((c) => c.person.name === 'Bo Newer')!.place).toBeNull();
  });
});

describe('expert marks and a long record', () => {
  const marked = (type: string): Data => ({
    ...data,
    expertise: [{ id: 1, person_id: 2, type, note: null }],
  });
  const exp = (d: Data, name: string) =>
    candidatesFor(d, brief, DEFAULT_STAFF_WEIGHTS, DEFAULT_STAFF_FILTERS, '2026-11-20').find(
      (c) => c.person.name === name
    )!;

  it('fills the experience bar for an expert, whatever the records say', () => {
    const bo = exp(marked('Games'), 'Bo Newer');
    expect(bo.segments[0]).toEqual({ key: 'experience', value: 1, detail: 'Marked an expert in Games' });
    expect(bo.expert).toMatchObject({ id: 1 });
    expect(exp(data, 'Bo Newer').expert).toBeNull();
  });

  it('keeps the records in the explanation when an expert also has them', () => {
    const d = { ...marked('Games'), expertise: [{ id: 1, person_id: 1, type: 'Games', note: null }] };
    expect(exp(d, 'Ana Expert').segments[0].detail).toBe('Marked an expert in Games. Led Games 3 times, last in 2026');
  });

  it('only counts a mark for the type being staffed', () => {
    expect(exp(marked('Dancing'), 'Bo Newer').segments[0].value).toBeLessThan(1);
    expect(exp(marked('Dancing'), 'Bo Newer').expert).toBeNull();
  });

  it('keeps rising with every time led, and breaks a tie by who has done more', () => {
    const times = (n: number): Data => ({
      ...data,
      roles: Array.from({ length: n }, (_, i) => role(100 + i, 7, 2, (i % 2) + 1)),
    });
    const value = (n: number) =>
      candidatesFor(times(n), brief, DEFAULT_STAFF_WEIGHTS, everyone, '2026-11-20').find(
        (c) => c.person.name === 'Gus Nobody'
      )!.segments[0].value;
    expect(value(10)).toBeGreaterThan(value(6));
    expect(value(6)).toBeGreaterThan(value(5));
    expect(value(10)).toBeLessThan(1);
    const tie: Data = {
      ...data,
      roles: [...times(8).roles, ...Array.from({ length: 10 }, (_, i) => role(200 + i, 1, 2, (i % 2) + 1))],
    };
    const order = candidatesFor(
      tie,
      brief,
      { experience: 4, availability: 0, nearness: 0, timing: 0 },
      everyone,
      '2026-11-20'
    ).map((c) => c.person.name);
    expect(order.indexOf('Ana Expert')).toBeLessThan(order.indexOf('Gus Nobody')); // Ana has done more
  });

  it('plans for an event that is not on the calendar yet, from its date and venue', () => {
    const b: Brief = {
      venue: 'camp-onas',
      date: '2027-06-18',
      type: 'Games',
    };
    const r = candidatesFor(data, b, DEFAULT_STAFF_WEIGHTS, DEFAULT_STAFF_FILTERS, '2026-11-20');
    const ana = r.find((c) => c.person.name === 'Ana Expert')!;
    expect(ana.segments[2].detail).toBe('Led here 2 times');
    expect(ana.segments[3].detail).toBe('Led 2 times near this time of year');
    expect(ana.ask).toBeNull(); // asked about Games, but for another date
  });
});

describe('ranking with any one of venue, date, and type', () => {
  // Both led Dance, one lots in May, the other less and only in September.
  const dance: Data = {
    people: [person(1, 'May Regular'), person(2, 'September Only')],
    activities: [{ id: 1, name: 'Contra', scope: 'class', type: 'Dance', subtype: null }],
    events: [
      ...Array.from({ length: 10 }, (_, i) => ({
        id: 100 + i,
        name: `May ${i}`,
        event_type: 'weekend',
        year: 2010 + i,
        start_date: `${2010 + i}-05-15`,
        site_id: 'camp-onas',
      })),
      ...Array.from({ length: 6 }, (_, i) => ({
        id: 200 + i,
        name: `Sep ${i}`,
        event_type: 'weekend',
        year: 2010 + i,
        start_date: `${2010 + i}-09-15`,
        site_id: 'camp-onas',
      })),
    ],
    roles: [
      ...Array.from({ length: 10 }, (_, i) => role(i + 1, 1, 1, 100 + i)),
      ...Array.from({ length: 5 }, (_, i) => role(20 + i, 2, 1, 200 + i)),
      role(30, 2, 1, 205, 'assisting'),
    ],
    notes: [],
    activityTypes: ['Dance'],
  };
  const rank = (b: Brief) =>
    candidatesFor(dance, b, DEFAULT_STAFF_WEIGHTS, DEFAULT_STAFF_FILTERS, '2026-11-20').map((c) => c.person.name);

  it('ranks who has led a type most often in that season first, for a May date', () => {
    expect(rank({ venue: null, date: '2027-05-14', type: 'Dance' })).toEqual(['May Regular', 'September Only']);
  });

  it('works with only a type, only a venue, or only a date', () => {
    expect(rank({ venue: null, date: null, type: 'Dance' })).toEqual(['May Regular', 'September Only']);
    expect(rank({ venue: 'camp-onas', date: null, type: '' })).toEqual(['May Regular', 'September Only']);
    expect(rank({ venue: null, date: '2027-05-14', type: '' })).toEqual(['May Regular', 'September Only']);
    const only = candidatesFor(
      dance,
      { venue: 'camp-onas', date: null, type: '' },
      DEFAULT_STAFF_WEIGHTS,
      DEFAULT_STAFF_FILTERS,
      '2026-11-20'
    );
    expect(only[0].segments.map((s) => s.key)).toEqual(['experience', 'availability', 'nearness']);
    expect(only[0].segments.find((s) => s.key === 'nearness')!.detail).toBe('Led here 10 times');
    expect(only[0].segments[0].detail).toBe('Led 10 times, last in 2019'); // no type to name
    const helper = candidatesFor(
      { ...dance, roles: [role(40, 2, 1, 200, 'assisting')] },
      { venue: 'camp-onas', date: null, type: '' },
      DEFAULT_STAFF_WEIGHTS,
      DEFAULT_STAFF_FILTERS,
      '2026-11-20'
    ).find((c) => c.person.name === 'September Only')!;
    expect(helper.segments[0].detail).toBe('Helped, never led');
    const dateOnly = candidatesFor(
      dance,
      { venue: null, date: '2027-05-14', type: '' },
      DEFAULT_STAFF_WEIGHTS,
      DEFAULT_STAFF_FILTERS,
      '2026-11-20'
    );
    expect(dateOnly[0].segments.map((s) => s.key)).toEqual(['experience', 'availability', 'timing']);
  });

  it('lists everyone, best first, with nothing chosen', () => {
    expect(rank({ venue: null, date: null, type: '' })).toEqual(['May Regular', 'September Only']);
  });

  it('does not let a missing part drag the score down', () => {
    const one = candidatesFor(
      dance,
      { venue: null, date: null, type: 'Dance' },
      DEFAULT_STAFF_WEIGHTS,
      DEFAULT_STAFF_FILTERS,
      '2026-11-20'
    )[0];
    const all = candidatesFor(
      dance,
      { venue: 'camp-onas', date: '2027-05-14', type: 'Dance' },
      DEFAULT_STAFF_WEIGHTS,
      DEFAULT_STAFF_FILTERS,
      '2026-11-20'
    )[0];
    expect(one.total).toBeGreaterThan(70); // 81 percent experience, a full availability score, nothing blank
    expect(all.total).toBeGreaterThan(70);
  });
});

describe('what someone has led', () => {
  const ana = () => run().find((c) => c.person.name === 'Ana Expert')!;

  it('lists each title with how often and when last, the type being staffed first, then newest', () => {
    expect(ana().history).toEqual([
      {
        title: 'Tag',
        type: 'Games',
        scope: 'activity',
        led: 1,
        assisted: 0,
        last: 2026,
        sameType: true,
      },
      {
        title: 'Games Class',
        type: 'Games',
        scope: 'class',
        led: 2,
        assisted: 0,
        last: 2025,
        sameType: true,
      },
    ]);
  });

  it('puts other types after, counts helping separately, and skips roles it cannot place', () => {
    const d: Data = {
      ...data,
      roles: [
        ...data.roles,
        role(50, 1, 3, 3, 'assisting'),
        role(51, 1, 3, 4, 'assisting'),
        role(98, 1, 99, 1),
        role(99, 1, 1, 99),
      ],
    };
    const h = candidatesFor(d, brief, DEFAULT_STAFF_WEIGHTS, DEFAULT_STAFF_FILTERS, '2026-11-20').find(
      (c) => c.person.name === 'Ana Expert'
    )!.history;
    expect(h.map((x) => x.title)).toEqual(['Tag', 'Games Class', 'Waltz']);
    expect(h[2]).toMatchObject({ led: 0, assisted: 2, last: 2027, sameType: false });
  });

  it('orders by title when the year ties, and is empty for someone with no roles', () => {
    const d: Data = { ...data, roles: [role(60, 7, 1, 1), role(61, 7, 2, 1)] };
    const h = candidatesFor(d, brief, DEFAULT_STAFF_WEIGHTS, DEFAULT_STAFF_FILTERS, '2026-11-20').find(
      (c) => c.person.name === 'Gus Nobody'
    )!.history;
    expect(h.map((x) => x.title)).toEqual(['Games Class', 'Tag']);
    expect(
      run()
        .find((c) => c.person.name === 'Bo Newer')!
        .history.map((x) => x.title)
    ).toEqual(['Tag']);
  });
});

describe('event staff in the finder', () => {
  const base = { ...data };
  const withStaff = (extra: Role[]): Data => ({
    ...base,
    activities: [
      ...base.activities,
      { id: 99, name: 'Registrar', scope: 'staff', type: 'Registration', subtype: null },
    ],
    roles: [...base.roles, ...extra],
  });
  const brief: Brief = { venue: null, date: null, type: 'Games' };
  const total = (d: Data, id: number, b: Brief = brief) =>
    candidatesFor(d, b, DEFAULT_STAFF_WEIGHTS, { ...DEFAULT_STAFF_FILTERS, showEveryone: true }, '2026-06-01').find(
      (c) => c.person.id === id
    )!;

  it('is a small plus when people are otherwise alike, and never more than three points', () => {
    const plain = total(data, 2);
    const staffed = total(withStaff([1, 2, 3, 4, 5, 6].map((n) => role(900 + n, 2, 99, 1))), 2);
    expect(staffed.total).toBeGreaterThan(plain.total);
    expect(staffed.total - plain.total).toBeLessThanOrEqual(3);
    expect(staffed.staffNote).toBe('Staffed 6 event roles');
    expect(plain.staffNote).toBe('');
  });

  it('never counts as experience in the type being staffed', () => {
    const staffed = total(withStaff([role(901, 2, 99, 1)]), 2);
    expect(staffed.experience).toBe(total(data, 2).experience);
  });

  it('does not let a staff role stand in for history when a type is searched', () => {
    const only = withStaff([role(901, 7, 99, 1)]);
    const out = candidatesFor(only, brief, DEFAULT_STAFF_WEIGHTS, DEFAULT_STAFF_FILTERS, '2026-06-01');
    expect(out.find((c) => c.person.id === 7)).toBeUndefined();
  });

  it('counts an assistant on staff for half a lead', () => {
    const lead = total(withStaff([role(901, 2, 99, 1, 'solo')]), 2);
    const helper = total(withStaff([role(901, 2, 99, 1, 'assisting')]), 2);
    expect(helper.staffNote).toBe('Staffed 1 event role');
    expect(helper.total).toBeLessThanOrEqual(lead.total);
    expect(helper.total).toBeGreaterThanOrEqual(total(data, 2).total);
  });

  it('counts for less than leading when no type is chosen', () => {
    const open: Brief = { venue: null, date: null, type: '' };
    const staffOnly = total(withStaff([1, 2, 3, 4, 5, 6].map((n) => role(900 + n, 7, 99, 1))), 7, open);
    const lead = total(data, 2, open);
    expect(staffOnly.experience).toBe(0);
    expect(lead.experience).toBeGreaterThan(0);
  });
});

describe('kind of slot', () => {
  // Cass led a singing class, Pip coordinated the Evening Sing, Both did each, Dot led a dance class.
  const sing: Data = {
    ...data,
    people: [person(21, 'Cass Class'), person(22, 'Pip Program'), person(23, 'Both Kinds'), person(24, 'Dot Dancer')],
    activities: [
      { id: 31, name: 'Rounds', scope: 'class', type: 'Music', subtype: 'Singing' },
      { id: 32, name: 'Evening Sing Coordinator', scope: 'coordination', type: 'Evening Sing', subtype: null },
      { id: 33, name: 'Waltz', scope: 'class', type: 'Dancing', subtype: null },
      { id: 34, name: 'Closing Program Coordinator', scope: 'coordination', type: 'Closing Program', subtype: null },
    ],
    roles: [
      role(41, 21, 31, 1),
      role(42, 22, 32, 1),
      role(43, 23, 31, 1),
      role(44, 23, 32, 2),
      role(45, 24, 33, 1),
      role(46, 21, 34, 1),
    ],
    outreach: [],
    activityTypes: ['Music', 'Dancing'],
    coordinationTypes: ['Evening Sing', 'Closing Program'],
  };
  const rank = (type: string, kind?: Brief['kind']) =>
    candidatesFor(
      sing,
      { venue: null, date: null, type, kind },
      DEFAULT_STAFF_WEIGHTS,
      DEFAULT_STAFF_FILTERS,
      '2026-11-20'
    );
  const find = (type: string, kind: Brief['kind'], name: string) =>
    rank(type, kind).find((c) => c.person.name === name)!;
  const detail = (c: ReturnType<typeof find>) => c.segments.find((x) => x.key === 'experience')!.detail;

  it('brings up class leaders for the Evening Sing, below those who coordinated it', () => {
    const names = rank('Evening Sing', 'coordination').map((c) => c.person.name);
    expect(names).toEqual(expect.arrayContaining(['Pip Program', 'Cass Class', 'Both Kinds']));
    expect(names).not.toContain('Dot Dancer'); // dancing is not related to the Sing
    const total = (n: string) => find('Evening Sing', 'coordination', n).total;
    expect(total('Pip Program')).toBeGreaterThan(total('Cass Class'));
    expect(total('Both Kinds')).toBeGreaterThanOrEqual(total('Pip Program'));
  });

  it('gives coordinating no credit toward leading a class', () => {
    const names = rank('Music', 'class').map((c) => c.person.name);
    expect(names).toEqual(expect.arrayContaining(['Cass Class', 'Both Kinds']));
    expect(names).not.toContain('Pip Program');
  });

  it('treats a program type as coordination even when the kind was left out', () => {
    expect(rank('Evening Sing').map((c) => c.person.name)).toContain('Pip Program');
  });

  it('gives programs that mix everything no credit from class leading', () => {
    // The closing program is related to no one subject, so only those who coordinated it come up.
    expect(rank('Closing Program', 'coordination').map((c) => c.person.name)).toEqual(['Cass Class']);
  });

  it('says what the experience is, and when it is counted for less', () => {
    expect(detail(find('Evening Sing', 'coordination', 'Pip Program'))).toBe(
      'Coordinated Evening Sing 1 time, last in 2024'
    );
    expect(detail(find('Evening Sing', 'coordination', 'Cass Class'))).toBe(
      'Never coordinated Evening Sing. Led Music 1 time, counted for less'
    );
    expect(detail(find('Evening Sing', 'coordination', 'Both Kinds'))).toContain(', and led Music 1 time');
  });

  it('gives coordination no experience in a class search, only the small staff plus', () => {
    const pip = rank('', 'class').find((c) => c.person.name === 'Pip Program');
    expect(pip?.experience).toBe(0);
    expect(pip?.staffNote).toBe('Held 1 program coordination role');
  });

  it('weighs a class or an activity by the kind chosen, and as usual when none is', () => {
    const asActivity: Data = {
      ...sing,
      activities: sing.activities.map((x) => (x.id === 31 ? { ...x, scope: 'activity' } : x)),
    };
    const exp = (d: Data, kind?: Brief['kind']) =>
      candidatesFor(
        d,
        { venue: null, date: null, type: 'Music', kind },
        DEFAULT_STAFF_WEIGHTS,
        everyone,
        '2026-11-20'
      ).find((c) => c.person.name === 'Cass Class')!.experience;
    expect(exp(sing)).toBe(1);
    expect(exp(asActivity)).toBe(0.5);
    expect(exp(asActivity, 'activity')).toBe(1);
    expect(exp(asActivity, 'class')).toBeCloseTo(0.3, 5);
  });
});
