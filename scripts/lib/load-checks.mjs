// Checks that run on a throwaway copy of the database before a load is trusted. Rehearse the
// load SQL on the latest export, and refuse it if it breaks an invariant or double counts.
// No remote access here. src/__tests__/load-checks.test.ts covers this file.

import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const LIVE = 'deleted_at IS NULL';

/** Each finding of the audit, as { check, count, detail }. Only checks with findings are returned. */
export function auditQueries() {
  return [
    {
      check: 'role points at a missing or deleted person, activity, or event',
      sql: `SELECT r.id FROM role r
              LEFT JOIN person p ON p.id = r.person_id LEFT JOIN activity a ON a.id = r.activity_id LEFT JOIN event e ON e.id = r.event_id
             WHERE r.${LIVE} AND (p.id IS NULL OR p.deleted_at IS NOT NULL
                OR a.id IS NULL OR a.deleted_at IS NOT NULL OR e.id IS NULL OR e.deleted_at IS NOT NULL)`,
    },
    {
      check: 'person holds the same activity twice at one event',
      sql: `SELECT person_id FROM role WHERE ${LIVE} GROUP BY person_id, activity_id, event_id HAVING COUNT(*) > 1`,
    },
    {
      check: 'activity type is not in activity_type',
      sql: `SELECT a.id FROM activity a WHERE a.${LIVE} AND a.type NOT IN (SELECT name FROM activity_type)`,
    },
    {
      check: 'same activity name with a different scope or type',
      sql: `SELECT name FROM activity WHERE ${LIVE} GROUP BY LOWER(name) HAVING COUNT(DISTINCT scope || type) > 1`,
    },
    {
      check: 'event has no date',
      sql: `SELECT id FROM event WHERE ${LIVE} AND (start_date IS NULL OR start_date = '')`,
    },
    {
      check: 'past event is not linked to its site page',
      sql: `SELECT id FROM event WHERE ${LIVE} AND site_event_id IS NULL`,
    },
    {
      check: 'live activity has no live roles',
      sql: `SELECT a.id FROM activity a WHERE a.${LIVE} AND NOT EXISTS (SELECT 1 FROM role r WHERE r.activity_id = a.id AND r.${LIVE})`,
    },
  ];
}

/** Person and event pairs that both lead and coordinate. Some are real; the count must not grow. */
export const overlapCount = (db) =>
  db
    .prepare(
      `SELECT COUNT(*) AS n FROM (
         SELECT r.person_id, r.event_id FROM role r JOIN activity a ON a.id = r.activity_id
          WHERE r.${LIVE} GROUP BY 1, 2
         HAVING SUM(a.scope IN ('class', 'activity')) > 0 AND SUM(a.scope = 'coordination') > 0)`
    )
    .get().n;

const counts = (db) =>
  Object.fromEntries(
    ['person', 'activity', 'event', 'role'].map((t) => [
      t,
      db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE ${LIVE}`).get().n,
    ])
  );

/** Runs the audit on an open database. */
export function audit(db) {
  return auditQueries()
    .map(({ check, sql }) => ({ check, count: db.prepare(sql).all().length }))
    .filter((f) => f.count > 0);
}

/**
 * Loads `backupSql` (an export) into memory, applies `loadSql`, and reports row counts and
 * anything the load breaks. Findings that the export already had are not blamed on the load.
 * @returns {{ before: Record<string, number>, after: Record<string, number>, problems: string[] }}
 */
export function rehearse(backupSql, loadSql) {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(backupSql);
    const before = counts(db);
    const overlapBefore = overlapCount(db);
    const auditBefore = new Map(audit(db).map((f) => [f.check, f.count]));
    const problems = [];
    try {
      db.exec(loadSql);
    } catch (e) {
      return { before, after: before, problems: [`the load SQL failed: ${e.message}`] };
    }
    const after = counts(db);
    for (const f of audit(db)) {
      if (f.count > (auditBefore.get(f.check) ?? 0))
        problems.push(`${f.check}: ${f.count} (was ${auditBefore.get(f.check) ?? 0})`);
    }
    const overlapAfter = overlapCount(db);
    if (overlapAfter > overlapBefore)
      problems.push(`${overlapAfter - overlapBefore} more people both lead and coordinate at one event`);
    return { before, after, problems };
  } finally {
    db.close();
  }
}

/** One line for the console: "people 414 -> 415, roles 773 -> 800". */
export const deltaLine = ({ before, after }) =>
  Object.keys(before)
    .map((k) => `${k} ${before[k]} -> ${after[k]}`)
    .join(', ');

/** Reads the export and the SQL files, rehearses, prints the delta, and returns the problems. */
export function rehearseFiles(backupPath, sqlPath) {
  const result = rehearse(readFileSync(backupPath, 'utf8'), readFileSync(sqlPath, 'utf8'));
  console.log(`Rehearsal on ${backupPath}: ${deltaLine(result)}`);
  return result.problems;
}
