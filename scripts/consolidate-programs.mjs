#!/usr/bin/env node
// Finds programs that were recorded as ordinary leading (an "Evening Sing" led as a class or an
// activity) and merges them into program coordination, so each lead is counted once.
//
//   node scripts/consolidate-programs.mjs <export-dir> --backup <ecrs-leadership.sql> [--sql out.sql]
//
// <export-dir> is the private folder outside the repo (everything written there names people).
// <backup> is a recent `wrangler d1 export` taken AFTER migration 0020, read into a throwaway
// local database. Nothing here talks to a remote database.
//
// Without --sql this is a dry run. It writes review files into <export-dir>:
//   program-merge.csv    activity, scope, type, roles, becomes, convert
//                        Every leading activity whose name looks like a program. Fill the
//                        "convert" column with "yes" for the ones to convert. "becomes" is
//                        a suggestion you can change: name another coordination activity,
//                        or two joined with " + " when one record is really two roles. A name
//                        that is new takes the type of the program it matches.
//                        Your edits are kept on the next run.
//   program-overlap.csv  person, event, leading activity, as, coordination, as, keeps
//                        Read only. Everyone who would otherwise be counted twice.
//
// --sql writes SQL that only changes a role when it still looks the way the backup says it
// does, so it is safe to re-run. There is no BEGIN or COMMIT: D1 refuses them, and `wrangler d1 execute
// --file` already runs the whole file as one unit that rolls back if any statement fails.
// Back up and take a D1 bookmark before running it.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { csv, norm, parseCsv, sql } from './lib/leadership-history.mjs';
import { parseBecomes, planMerge, programLookalikes, stronger } from './lib/program-consolidation.mjs';

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? null : args[i + 1];
};
const dir = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
const backup = flag('--backup');
const sqlOut = flag('--sql');
if (!dir || !backup) {
  console.error('usage: consolidate-programs.mjs <export-dir> --backup <ecrs-leadership.sql> [--sql out.sql]');
  process.exit(2);
}

const db = new DatabaseSync(':memory:');
db.exec(readFileSync(backup, 'utf8'));
const activities = db.prepare('SELECT id, name, scope, type FROM activity WHERE deleted_at IS NULL').all();
const roles = db
  .prepare(
    `SELECT r.id, r.person_id, r.activity_id, r.event_id, r.leadership_type, r.how_it_went, r.source, p.name AS person, e.name AS event, e.year
       FROM role r JOIN person p ON p.id = r.person_id JOIN event e ON e.id = r.event_id
      WHERE r.deleted_at IS NULL`
  )
  .all();
const coordinationRoles = db
  .prepare(
    `SELECT r.id, r.person_id, r.event_id, r.leadership_type, a.name AS activity_name
       FROM role r JOIN activity a ON a.id = r.activity_id
      WHERE r.deleted_at IS NULL AND a.deleted_at IS NULL AND a.scope = 'coordination'`
  )
  .all();
db.close();

// ---- Review file: which look-alike activities really are the program -----------------
const reviewPath = path.join(dir, 'program-merge.csv');
const saved = new Map();
if (existsSync(reviewPath)) {
  const [head, ...rows] = parseCsv(readFileSync(reviewPath, 'utf8'));
  for (const r of rows) saved.set(norm(r[0]), Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}
const lookalikes = programLookalikes(activities);
const roleCount = (id) => roles.filter((r) => r.activity_id === id).length;
const write = (name, header, rows) =>
  writeFileSync(path.join(dir, name), [header, ...rows].map((r) => r.map(csv).join(',')).join('\n') + '\n');
write(
  'program-merge.csv',
  ['activity', 'scope', 'type', 'roles', 'becomes', 'convert'],
  lookalikes.map(({ activity: a, target }) => [
    a.name,
    a.scope,
    a.type,
    roleCount(a.id),
    saved.get(norm(a.name))?.becomes || target.name,
    saved.get(norm(a.name))?.convert ?? '',
  ])
);

const converting = new Map();
for (const { activity: a, target } of lookalikes) {
  const mark = saved.get(norm(a.name));
  if (!/^y/i.test(mark?.convert ?? '')) continue;
  const targets = mark?.becomes ? parseBecomes(mark.becomes) : [target];
  if (!targets) {
    console.error(
      `"${a.name}": cannot read "${mark.becomes}" as coordination activities. Use names like "Evening Sing Coordinator".`
    );
    process.exit(1);
  }
  converting.set(a.id, targets);
}
const plan = planMerge(roles, converting, coordinationRoles);

// ---- Overlap report: who would be counted twice ----------------------------------------
const byId = new Map(roles.map((r) => [r.id, r]));
const activityName = new Map(activities.map((a) => [a.id, a.name]));
write(
  'program-overlap.csv',
  ['person', 'event', 'leading activity', 'as', 'coordination', 'as', 'keeps'],
  plan.drops.flatMap((id) => {
    const r = byId.get(id);
    return converting.get(r.activity_id).map((target) => {
      const held = coordinationRoles.find(
        (c) => c.person_id === r.person_id && c.event_id === r.event_id && c.activity_name === target.name
      );
      return [
        r.person,
        r.event,
        activityName.get(r.activity_id),
        r.leadership_type,
        target.name,
        held?.leadership_type ?? '(also being moved)',
        held ? stronger(r.leadership_type, held.leadership_type) : r.leadership_type,
      ];
    });
  })
);

// ---- SQL ---------------------------------------------------------------------------------
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
let wrote = false;
if (sqlOut) {
  const out = [
    '-- Merges programs recorded as leading into program coordination. Generated by',
    '-- scripts/consolidate-programs.mjs. Each statement only acts on a role that still matches the backup.',
  ];
  const targetId = (t) =>
    `(SELECT id FROM activity WHERE name = ${sql(t.name)} AND scope = 'coordination' AND deleted_at IS NULL ORDER BY id LIMIT 1)`;
  const seen = new Set();
  for (const { target } of [...plan.moves, ...plan.inserts, ...plan.merges]) {
    if (seen.has(target.name)) continue;
    seen.add(target.name);
    out.push(
      `INSERT OR IGNORE INTO activity_type (name, kind) VALUES (${sql(target.type)}, 'staff');`,
      `INSERT INTO activity (name, scope, type) SELECT ${sql(target.name)}, 'coordination', ${sql(target.type)} WHERE NOT EXISTS (SELECT 1 FROM activity WHERE name = ${sql(target.name)} AND scope = 'coordination' AND deleted_at IS NULL);`
    );
  }
  for (const { role: r, target } of plan.moves) {
    out.push(
      `UPDATE role SET activity_id = ${targetId(target)}, updated_at = ${NOW} WHERE id = ${r.id} AND person_id = ${r.person_id} AND activity_id = ${r.activity_id} AND event_id = ${r.event_id} AND deleted_at IS NULL;`
    );
  }
  for (const { role: r, target } of plan.inserts) {
    // A second role for the same person and event (a record that was really two roles).
    out.push(
      `INSERT OR IGNORE INTO role (person_id, activity_id, event_id, leadership_type, how_it_went, source) SELECT ${r.person_id}, ${targetId(target)}, ${r.event_id}, ${sql(r.leadership_type)}, ${sql(r.how_it_went)}, ${sql(r.source)} WHERE EXISTS (SELECT 1 FROM person WHERE id = ${r.person_id} AND deleted_at IS NULL);`
    );
  }
  for (const m of plan.merges) {
    // The person already holds the program, and the leading role is the stronger of the two.
    const where = m.movedId
      ? `id = ${m.movedId}`
      : `person_id = ${m.person_id} AND event_id = ${m.event_id} AND activity_id = ${targetId(m.target)}`;
    out.push(
      `UPDATE role SET leadership_type = ${sql(m.leadership_type)}, updated_at = ${NOW} WHERE ${where} AND deleted_at IS NULL;`
    );
  }
  for (const id of plan.drops) {
    const r = byId.get(id);
    out.push(
      `UPDATE role SET deleted_at = ${NOW}, updated_at = ${NOW} WHERE id = ${id} AND person_id = ${r.person_id} AND activity_id = ${r.activity_id} AND event_id = ${r.event_id} AND deleted_at IS NULL;`
    );
  }
  writeFileSync(sqlOut, out.join('\n') + '\n');
  wrote = true;
}

console.log(`Activities that look like programs: ${lookalikes.length} (${converting.size} marked to convert)`);
console.log(
  `Roles: ${plan.moves.length} move, ${plan.inserts.length} added for a second role, ${plan.drops.length} would have been counted twice and are merged away`
);
console.log(
  wrote ? `Wrote ${sqlOut}` : 'Dry run: fill in the convert column in program-merge.csv, then run again with --sql.'
);
