// Migration 0020 against rows shaped the way 0019 left them: old program scope, the staff
// "Program" type, and the views that read them.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { sqliteD1 } from './d1-sqlite';

const migration = readFileSync(path.resolve(__dirname, '../../migrations/0020_program_coordination.sql'), 'utf8');

function before() {
  const db = sqliteD1('0019_program_scope.sql');
  db.raw.exec(`
    INSERT INTO person (id, name) VALUES (1, 'Ann'), (2, 'Bo');
    INSERT INTO event (id, name, event_type, year) VALUES (1, 'Camp 2024', 'weekend', 2024);
    INSERT INTO activity (id, name, scope, type) VALUES
      (1, 'Rounds', 'class', 'Music'),
      (2, 'Sing Along', 'program', 'Music'),
      (3, 'Evening Sing Coordinator', 'staff', 'Program'),
      (4, 'Late Night Coordinator', 'staff', 'Program'),
      (5, 'Registrar', 'staff', 'Registration');
    INSERT INTO role (person_id, activity_id, event_id, leadership_type) VALUES
      (1, 2, 1, 'solo'), (1, 3, 1, 'solo'), (2, 4, 1, 'partner'), (2, 5, 1, 'solo');
  `);
  return db;
}

describe('migration 0020', () => {
  it('turns program roles into activities and program coordinators into coordination', () => {
    const db = before();
    db.raw.exec(migration);
    const rows = db.raw.prepare('SELECT name, scope, type FROM activity ORDER BY id').all();
    expect(rows).toEqual([
      { name: 'Rounds', scope: 'class', type: 'Music' },
      { name: 'Sing Along', scope: 'activity', type: 'Music' },
      { name: 'Evening Sing Coordinator', scope: 'coordination', type: 'Evening Sing' },
      { name: 'Late Night Coordinator', scope: 'coordination', type: 'Late Night' },
      { name: 'Registrar', scope: 'staff', type: 'Registration' },
    ]);
  });

  it('types the coordinators by program, adds only the types it needs, and drops the old Program type', () => {
    const db = before();
    db.raw.exec(migration);
    const types = db.raw.prepare("SELECT DISTINCT type FROM activity WHERE scope = 'coordination' ORDER BY type").all();
    expect(types.map((t) => t.type)).toEqual(['Evening Sing', 'Late Night']);
    // A program with no activity yet has no type, so it never shows up as an empty staff column.
    expect(db.raw.prepare("SELECT 1 FROM activity_type WHERE name = 'Closing Program'").all()).toEqual([]);
    expect(db.raw.prepare("SELECT 1 FROM activity_type WHERE name = 'Program'").all()).toEqual([]);
    expect(db.raw.prepare("SELECT kind FROM activity_type WHERE name = 'Registration'").get()).toEqual({
      kind: 'staff',
    });
  });

  it('keeps the old Program type when a coordinator has a name it does not know', () => {
    const db = before();
    db.raw.exec("INSERT INTO activity (name, scope, type) VALUES ('Mystery Coordinator', 'staff', 'Program');");
    db.raw.exec(migration);
    expect(db.raw.prepare("SELECT scope, type FROM activity WHERE name = 'Mystery Coordinator'").get()).toEqual({
      scope: 'coordination',
      type: 'Program',
    });
    expect(db.raw.prepare("SELECT 1 FROM activity_type WHERE name = 'Program'").all()).toHaveLength(1);
  });

  it('counts coordination as staff in the views, and a converted program role as an activity', () => {
    const db = before();
    db.raw.exec(migration);
    const journey = db.raw.prepare(
      'SELECT activities_led, staff_led, first_staff_year FROM person_journey WHERE person_id = ?'
    );
    expect(journey.get(1)).toMatchObject({ activities_led: 1, staff_led: 1, first_staff_year: 2024 });
    const engagement = db.raw.prepare('SELECT roles_led, staff_roles FROM person_engagement WHERE person_id = ?');
    expect(engagement.get(1)).toMatchObject({ roles_led: 1, staff_roles: 1 });
    expect(engagement.get(2)).toMatchObject({ roles_led: 0, staff_roles: 2 });
  });

  it('refuses the old scope afterward', () => {
    const db = before();
    db.raw.exec(migration);
    expect(() => db.raw.exec("INSERT INTO activity (name, scope, type) VALUES ('X', 'program', 'Music');")).toThrow();
  });
});
