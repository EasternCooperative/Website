// Migration 0021 and the loader: "led something, details unknown" roles are counted but their
// placeholder types never reach a type list, so no column or filter can show "Unspecified".
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { sqliteD1 } from './d1-sqlite';
import { bootstrap as loadAll } from '../../functions/_lib/leadership.js';
import { summarizeByType, groupActivities, isUnspecifiedType, typeLabel } from '../components/leadership/model';

const seed = readFileSync(path.resolve(__dirname, '../../migrations/0021_details_unknown.sql'), 'utf8');

describe('details-unknown placeholders', () => {
  it('seeds both placeholders once, even if the migration runs again', () => {
    const db = sqliteD1();
    db.raw.exec(seed);
    const again = readFileSync(path.resolve(__dirname, '../../migrations/0021_details_unknown.sql'), 'utf8');
    db.raw.exec(again);
    const rows = db.raw
      .prepare("SELECT name, scope, type FROM activity WHERE type LIKE 'Unspecified%' ORDER BY id")
      .all();
    expect(rows).toEqual([
      { name: 'Led something (details unknown)', scope: 'activity', type: 'Unspecified' },
      { name: 'Coordinated a program (details unknown)', scope: 'coordination', type: 'Unspecified program' },
    ]);
  });

  it('keeps the placeholder types out of every type list but counts the roles', async () => {
    const db = sqliteD1();
    db.raw.exec(seed);
    db.raw.exec(`
      INSERT INTO person (id, name) VALUES (1, 'Ann');
      INSERT INTO event (id, name, event_type, year) VALUES (1, 'Camp', 'weekend', 2026);
      INSERT INTO role (person_id, activity_id, event_id, leadership_type)
        SELECT 1, id, 1, 'solo' FROM activity WHERE type LIKE 'Unspecified%';
    `);
    const data = await loadAll(db.d1);
    const all = [...data.activityTypes, ...data.staffTypes, ...data.coordinationTypes];
    expect(all.some((t: string) => t.startsWith('Unspecified'))).toBe(false);
    expect(data.roles).toHaveLength(2);
  });

  it('labels the group and leaves it out of per-type summaries', () => {
    expect(isUnspecifiedType('Unspecified program')).toBe(true);
    expect(typeLabel('Unspecified')).toBe('Details unknown');
    const activity = { id: 1, name: 'x', scope: 'activity', type: 'Unspecified' } as never;
    const role = { leadership_type: 'solo' } as never;
    expect(summarizeByType([{ role, activity }] as never)).toEqual([]);
    expect(groupActivities([activity])[0].type).toBe('Unspecified');
  });
});
