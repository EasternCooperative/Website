import { describe, expect, it } from 'vitest';
import { sqliteD1 } from './d1-sqlite';
import { matchLeaders, offerStatements, proposalsFrom } from '../../scripts/lib/offers-import.mjs';

// Placeholder names only.
const entry = (n: number, name: string, email: string, classes: object[], other: object[] = []) => ({
  Entry: { Number: n },
  Name: { FirstAndLast: name },
  Email: email,
  _ClassProposal: classes,
  _StaffProposal: other,
});
const cls = (id: string, leader: string, title: string, genre = 'Dance', length = '4-Days') => ({
  Id: id,
  LeaderName: leader,
  ClassTitle: title,
  ClassGenre: genre,
  ClassLength: length,
});
const cache = {
  formId: '126',
  complete: true,
  misses: [],
  entries: {
    1: entry(1, 'Ana Placeholder', 'Ana@Example.org', [
      cls('a1', 'Ana Placeholder', 'Waltz'),
      cls('a2', 'Ana Placeholder', "O'Games", 'Games'),
    ]),
    2: entry(
      2,
      'Bo Placeholder',
      'bo@example.org',
      [cls('b1', 'Bo Placeholder', 'Crafts Hour', 'Crafts')],
      [{ Id: 's1', PriorExperience: '4 years' }]
    ),
    3: entry(3, 'Cy Stranger', 'cy@example.org', [cls('c1', 'Cy Stranger', 'Unknown Class', 'Creative Writing')]),
  },
};
const people = [
  { id: 1, name: 'Ana Placeholder', emails: ['ana@example.org'] },
  { id: 2, name: 'Bo Q. Placeholder', emails: ['bo@example.org'] }, // name differs, email matches
];

describe('proposalsFrom', () => {
  it('finds every class in any repeating section, and ignores staff sections', () => {
    const p = proposalsFrom(cache);
    expect(p.map((x: { title: string }) => x.title)).toEqual(['Waltz', "O'Games", 'Crafts Hour', 'Unknown Class']);
    expect(p[0]).toMatchObject({
      sourceRef: '126:1:a1',
      name: 'Ana Placeholder',
      email: 'ana@example.org',
      genre: 'Dance',
      length: '4-Days',
    });
  });
});

describe('matchLeaders', () => {
  it('matches by email first, then by name, and keeps the unmatched for review', () => {
    const { rows, review } = matchLeaders(proposalsFrom(cache), people);
    expect(rows.map((r: { personId: number | null }) => r.personId)).toEqual([1, 1, 2, null]);
    expect(review).toEqual([{ name: 'Cy Stranger', email: 'cy@example.org', decision: '' }]);
  });

  it('applies a decision to match or skip, whatever the name casing', () => {
    const p = proposalsFrom(cache);
    expect(matchLeaders(p, people, { 'cy stranger': 'match:2' }).rows.at(-1)?.personId).toBe(2);
    const skipped = matchLeaders(p, people, { 'cy stranger': 'skip' });
    expect(skipped.rows).toHaveLength(3);
    expect(skipped.review).toEqual([]);
  });

  it('does not guess between two people with the same name', () => {
    const twins = [
      { id: 7, name: 'Cy Stranger', emails: [] },
      { id: 8, name: 'Cy Stranger', emails: [] },
    ];
    expect(matchLeaders(proposalsFrom(cache), twins).rows.at(-1)?.personId).toBeNull();
  });
});

describe('offerStatements', () => {
  it('writes SQL that loads, quotes safely, and adds nothing on a second run', () => {
    const db = sqliteD1();
    db.raw.exec(`INSERT INTO person (id, name) VALUES (1, 'Ana Placeholder'), (2, 'Bo Placeholder');
      INSERT INTO event (id, name, event_type, year) VALUES (4, 'Winter 2027', 'extended', 2027);`);
    const { rows } = matchLeaders(proposalsFrom(cache), people);
    const statements = offerStatements(4, rows);
    for (let run = 0; run < 2; run++) for (const s of statements) db.raw.exec(s);
    expect(db.raw.prepare('SELECT COUNT(*) n FROM offer').get()).toEqual({ n: 4 });
    expect(db.raw.prepare("SELECT title, person_id, status FROM offer WHERE title LIKE 'O%'").get()).toEqual({
      title: "O'Games",
      person_id: 1,
      status: 'offered',
    });
    expect(db.raw.prepare('SELECT person_id FROM offer WHERE title = ?').get('Unknown Class')).toEqual({
      person_id: null,
    });
  });
});
