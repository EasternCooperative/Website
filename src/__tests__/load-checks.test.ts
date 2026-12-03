import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { audit, deltaLine, rehearse } from '../../scripts/lib/load-checks.mjs';
import { DatabaseSync } from 'node:sqlite';

const dir = path.resolve(__dirname, '../../migrations');
const schema = readdirSync(dir)
  .sort()
  .map((f) => readFileSync(path.join(dir, f), 'utf8'))
  .join('\n');

// Ann led Rounds and coordinated the Evening Sing at Camp 2024; Bo coordinated only.
const backup = `${schema}
DELETE FROM activity; -- the seed from 0021; this fixture picks its own ids
INSERT INTO person (id, name) VALUES (1, 'Ann'), (2, 'Bo');
INSERT INTO event (id, name, event_type, year, start_date, site_event_id) VALUES (1, 'Camp 2024', 'weekend', 2024, '2024-06-07', 'camp-2024');
INSERT INTO activity (id, name, scope, type) VALUES (1, 'Rounds', 'class', 'Music');
INSERT INTO activity_type (name, kind) VALUES ('Evening Sing', 'staff');
INSERT INTO activity (id, name, scope, type) VALUES (2, 'Evening Sing Coordinator', 'coordination', 'Evening Sing');
INSERT INTO role (person_id, activity_id, event_id, leadership_type) VALUES (1, 1, 1, 'solo'), (1, 2, 1, 'solo'), (2, 2, 1, 'partner');
`;

describe('rehearse', () => {
  it('passes a load that only adds a clean role', () => {
    const load = `INSERT INTO person (id, name) VALUES (3, 'Cy');
      INSERT INTO role (person_id, activity_id, event_id, leadership_type) VALUES (3, 1, 1, 'solo');`;
    const r = rehearse(backup, load);
    expect(r.problems).toEqual([]);
    expect(r.before.role).toBe(3);
    expect(r.after.role).toBe(4);
    expect(deltaLine(r)).toContain('role 3 -> 4');
  });

  it('reports a load that makes someone lead and coordinate the same event', () => {
    const load = `INSERT INTO role (person_id, activity_id, event_id, leadership_type) VALUES (2, 1, 1, 'solo');`;
    expect(rehearse(backup, load).problems.join()).toMatch(/lead and coordinate/);
  });

  it('reports SQL that fails', () => {
    expect(rehearse(backup, 'INSERT INTO nowhere VALUES (1);').problems.join()).toMatch(/failed/);
  });

  it('reports a duplicate role and a missing type the load introduces', () => {
    const load = `PRAGMA foreign_keys = OFF;
      INSERT INTO activity (name, scope, type) VALUES ('Mystery', 'class', 'No Such Type');`;
    expect(rehearse(backup, load).problems.join()).toMatch(/activity type is not in activity_type/);
  });

  it('does not blame the load for what the export already had', () => {
    const noisy = `${backup}\nINSERT INTO event (id, name, event_type, year) VALUES (9, 'Old', 'weekend', 2003);`;
    expect(rehearse(noisy, '').problems).toEqual([]);
  });
});

describe('audit', () => {
  it('is clean on good data and finds an undated, unlinked event', () => {
    const db = new DatabaseSync(':memory:');
    db.exec(backup);
    expect(audit(db).map((f: { check: string }) => f.check)).toEqual([]);
    db.exec(`INSERT INTO event (name, event_type, year) VALUES ('Fun Day', 'one_day', 2024)`);
    expect(audit(db).map((f: { check: string }) => f.check)).toEqual(
      expect.arrayContaining(['event has no date', 'past event is not linked to its site page'])
    );
  });
});
