import { describe, expect, it } from 'vitest';
import { coverageFor, guessType, type GenreMapping, type Offer } from './offers';
import type { Data } from './model';

const TYPES = [
  'Crafts',
  'Dancing',
  'Drama',
  'Games',
  'Movement',
  'Music',
  'Other',
  'Personal Development',
  'Play Parties',
  'Theory',
];

describe('guessType', () => {
  it.each([
    ['Games', 'Games'],
    ['Crafts', 'Crafts'],
    ['Dance', 'Dancing'],
    ['Singing/Music', 'Music'],
    ['Drama/Small Scenes', 'Drama'],
    ['Informal Dramatics/Improv', 'Drama'],
    ['Leadership/Theory', 'Theory'],
    ['movement', 'Movement'],
  ])('guesses %s as %s', (genre, type) => {
    expect(guessType(genre, TYPES, [])).toEqual({ type, how: 'guessed' });
  });

  it('has no guess for a genre it cannot place, rather than forcing one', () => {
    expect(guessType('Creative Writing', TYPES, [])).toEqual({ type: null, how: 'none' });
    expect(guessType(null, TYPES, [])).toEqual({ type: null, how: 'none' });
    expect(guessType('  ', TYPES, [])).toEqual({ type: null, how: 'none' });
  });

  it('uses what someone chose before, over any guess, whatever the case', () => {
    const saved: GenreMapping[] = [
      { id: 1, genre: 'creative writing', type: 'Other' },
      { id: 2, genre: 'Dance', type: 'Play Parties' },
    ];
    expect(guessType('Creative Writing', TYPES, saved)).toEqual({ type: 'Other', how: 'saved' });
    expect(guessType('Dance', TYPES, saved)).toEqual({ type: 'Play Parties', how: 'saved' });
  });

  it('ignores a saved choice whose type no longer exists', () => {
    expect(guessType('Dance', TYPES, [{ id: 1, genre: 'Dance', type: 'Retired' }])).toEqual({
      type: 'Dancing',
      how: 'guessed',
    });
  });
});

const person = (id: number, name: string, status: 'active' | 'hiatus' | 'inactive' = 'active') => ({
  id,
  name,
  email: null,
  leader_slug: null,
  status,
  mentor: 0,
  notes: null,
});
const data = {
  people: [person(1, 'Ana Placeholder'), person(2, 'Bo Placeholder', 'hiatus')],
  activities: [{ id: 1, name: 'Waltz', scope: 'class', type: 'Dancing', subtype: null }],
  events: [
    { id: 1, name: 'Past 2024', event_type: 'weekend', year: 2024 },
    { id: 2, name: 'Past 2025', event_type: 'weekend', year: 2025 },
    { id: 3, name: 'Next 2027', event_type: 'weekend', year: 2027 },
  ],
  roles: [
    { id: 1, person_id: 1, activity_id: 1, event_id: 1, leadership_type: 'solo', how_it_went: null },
    { id: 2, person_id: 1, activity_id: 1, event_id: 2, leadership_type: 'partner', how_it_went: null },
    { id: 3, person_id: 2, activity_id: 1, event_id: 2, leadership_type: 'assisting', how_it_went: null },
  ],
  notes: [],
  activityTypes: TYPES,
} as unknown as Data;
const offer = (id: number, over: Partial<Offer> = {}): Offer => ({
  id,
  event_id: 3,
  person_id: 1,
  leader_name: 'Ana Placeholder',
  title: 'Class',
  genre: 'Dance',
  length: '4-Days',
  status: 'offered',
  ...over,
});

describe('coverageFor', () => {
  it('lists every type, shows the gaps, and puts the most experienced first', () => {
    const { byType, unmapped } = coverageFor(
      data,
      [
        offer(1, { title: 'Newer', person_id: 2 }),
        offer(2, { title: 'Seasoned' }),
        offer(3, { genre: 'Games', person_id: null }),
      ],
      [],
      3
    );
    expect(byType.map((c) => c.type)).toEqual(TYPES);
    expect(byType.find((c) => c.type === 'Drama')!.rows).toEqual([]); // nobody offered Drama
    const dance = byType.find((c) => c.type === 'Dancing')!.rows;
    expect(dance.map((r) => r.offer.title)).toEqual(['Seasoned', 'Newer']);
    expect(dance[0]).toMatchObject({ led: 2, last: 2025, status: 'active' });
    expect(dance[1]).toMatchObject({ led: 0, last: null, status: 'hiatus' }); // helped, never led
    expect(unmapped).toEqual([]);
  });

  it('says nothing about experience for a leader who is not matched to a person yet', () => {
    const games = coverageFor(data, [offer(1, { genre: 'Games', person_id: null })], [], 3).byType.find(
      (c) => c.type === 'Games'
    )!.rows[0];
    expect(games).toMatchObject({ led: null, last: null, status: null });
  });

  it('keeps offers it cannot place visible, and uses a saved choice to place them', () => {
    const odd = offer(1, { genre: 'Creative Writing' });
    expect(coverageFor(data, [odd], [], 3).unmapped.map((r) => r.offer.id)).toEqual([1]);
    const placed = coverageFor(data, [odd], [{ id: 1, genre: 'Creative Writing', type: 'Other' }], 3);
    expect(placed.unmapped).toEqual([]);
    expect(placed.byType.find((c) => c.type === 'Other')!.rows).toHaveLength(1);
  });

  it('only counts offers for this event, and not withdrawn ones', () => {
    const { byType } = coverageFor(
      data,
      [offer(1, { event_id: 2 }), offer(2, { status: 'withdrawn' }), offer(3, { status: 'confirmed' })],
      [],
      3
    );
    expect(byType.find((c) => c.type === 'Dancing')!.rows.map((r) => r.offer.id)).toEqual([3]);
  });
});
