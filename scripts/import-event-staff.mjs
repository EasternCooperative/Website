#!/usr/bin/env node
// Adds event staff (registrar, coordinators, business manager, and so on) to the leadership
// tracker as "staff" roles, from the event pages: each event's `staff` list, or for older
// events the "Weekend coordinators: A and B." lines in its text.
//
//   node scripts/import-event-staff.mjs <export-dir> --backup <ecrs-leadership.sql> [--sql out.sql]
//
// <export-dir> is the private folder that holds review files and name overrides (the same one
// the history importer uses). It must live OUTSIDE the repo: everything written there names
// people. <backup> is a recent `wrangler d1 export`, read into a throwaway local database to
// learn who and what the tracker already holds. Nothing here talks to a remote database.
//
// Without --sql this is a dry run. It writes review files into <export-dir> and reads them
// back on the next run, so your edits are kept:
//   staff-status.csv   name, status, ...   people the tracker does not have yet. A blank
//                      status is yours to fill in (active, hiatus, or inactive).
//   staff-roles.csv    event, role, person, as, source   every role this would add. Read only.
//   staff-unknown.csv  event, person, role   a role this does not know. Add it to
//                      STAFF_ACTIVITIES in scripts/lib/event-staff.mjs, or leave it out.
//   staff-evidence.json  optional. Roles found outside the site (flyers, information letters,
//                      emails): [{ event, role, name, source }]. They are merged with what the
//                      event pages say, so two coordinators from different sources are partners.
// The history-name-overrides.json in <export-dir> is honored.
//
// --sql writes SQL that is safe to re-run (every insert checks first). It refuses to run while
// any new person still has no status or a role is unknown.

import { existsSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { load } from 'js-yaml';
import {
  STATUSES,
  csv,
  defaultStatus,
  eventType,
  isYes,
  makeResolver,
  norm,
  parseCsv,
  sql,
  tidy,
} from './lib/leadership-history.mjs';
import { proseEntries, staffRoles } from './lib/event-staff.mjs';
import { rehearseFiles } from './lib/load-checks.mjs';

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? null : args[i + 1];
};
const dir = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
const backup = flag('--backup');
const sqlOut = flag('--sql');
if (!dir || !backup) {
  console.error('usage: import-event-staff.mjs <export-dir> --backup <ecrs-leadership.sql> [--sql out.sql]');
  process.exit(2);
}

const DATA = new URL('../src/data/', import.meta.url).pathname;
const read = (file) => readFileSync(file, 'utf8');
const split = (file) => {
  const text = read(file);
  const m = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  return { front: load(m?.[1] ?? '') ?? {}, body: m?.[2] ?? '', text };
};
const records = (sub) =>
  readdirSync(path.join(DATA, sub))
    .filter((f) => f.endsWith('.md'))
    .map((f) => ({ id: f.replace(/\.md$/, ''), ...split(path.join(DATA, sub, f)).front }))
    .filter((r) => r.name);
const readJson = (name, fallback) => {
  const p = path.join(dir, name);
  return existsSync(p) ? JSON.parse(read(p)) : fallback;
};
const readTable = (name) => {
  const p = path.join(dir, name);
  if (!existsSync(p)) return new Map();
  const [head, ...rows] = parseCsv(read(p));
  return new Map(rows.map((r) => [norm(r[0]), Object.fromEntries(head.map((h, i) => [h, r[i] ?? '']))]));
};

// ---- What the tracker holds now ---------------------------------------------
const db = new DatabaseSync(':memory:');
db.exec(read(backup));
const existingPeople = db
  .prepare('SELECT name FROM person WHERE deleted_at IS NULL')
  .all()
  .map((r) => r.name);
const existingEvents = new Set(
  db
    .prepare('SELECT site_event_id FROM event WHERE deleted_at IS NULL AND site_event_id IS NOT NULL')
    .all()
    .map((r) => r.site_event_id)
);
db.close();

const evidence = readJson('staff-evidence.json', []).filter((e) => e.load !== false);
const evidenceBy = new Map();
for (const e of evidence) evidenceBy.set(e.event, [...(evidenceBy.get(e.event) ?? []), e]);

const leaders = records('leaders');
const staffRecords = records('staff');
const defaultRole = new Map(staffRecords.map((s) => [s.id, s.role]));
const resolve = makeResolver({
  directory: [...leaders, ...staffRecords],
  existing: existingPeople,
  overrides: readJson('history-name-overrides.json', {}),
});

// ---- Roles from the event pages ---------------------------------------------
const today = new Date().toISOString().slice(0, 10);
const events = [];
const roles = [];
const unknown = [];
for (const file of readdirSync(path.join(DATA, 'events'))
  .filter((f) => f.endsWith('.md'))
  .sort()) {
  const slug = file.replace(/\.md$/, '');
  if (slug.startsWith('e2e-')) continue;
  const { front, text } = split(path.join(DATA, 'events', file));
  const start = String(front.date).slice(0, 10);
  if (start > today) continue; // has not happened yet
  const fromList = Array.isArray(front.staff) && front.staff.length > 0;
  const siteEntries = fromList ? front.staff : proseEntries(text);
  const extra = (evidenceBy.get(slug) ?? []).map(({ name, role }) => ({ name, role }));
  const entries = [...siteEntries, ...extra];
  if (!entries.length) continue;
  const key = (r) => `${norm(r.person.name)}|${r.activity.name}`;
  const siteKeys = new Set(staffRoles(siteEntries, resolve, (id) => defaultRole.get(id)).roles.map(key));
  const found = staffRoles(entries, resolve, (id) => defaultRole.get(id));
  for (const u of found.unknown) unknown.push({ event: slug, ...u });
  if (!found.roles.length) continue;
  events.push({
    slug,
    title: tidy(front.title),
    year: Number(start.slice(0, 4)),
    type: eventType(front.date, front.endDate),
  });
  for (const r of found.roles) {
    roles.push({
      event: slug,
      year: Number(start.slice(0, 4)),
      person: r.person,
      activity: r.activity,
      leadership_type: r.leadership_type,
      source: siteKeys.has(key(r)) ? (fromList ? 'staff list' : 'event text') : 'archive',
    });
  }
}

// ---- New people ---------------------------------------------------------------
const statusTable = readTable('staff-status.csv');
const known = new Set(existingPeople.map(norm));
const newPeople = new Map();
for (const r of roles) {
  const key = norm(r.person.name);
  if (known.has(key)) continue;
  const p = newPeople.get(key) ?? { name: r.person.name, events: new Set(), last: r.year, first: r.year, roles: 0 };
  p.events.add(r.event);
  p.roles++;
  p.last = Math.max(p.last, r.year);
  p.first = Math.min(p.first, r.year);
  newPeople.set(key, p);
}
const problems = [];
for (const p of newPeople.values()) {
  const saved = statusTable.get(norm(p.name));
  const proposal = defaultStatus({ events: p.events.size, lastYear: p.last });
  p.status = saved?.status || proposal?.status || '';
  p.basis = saved?.status ? saved.basis || 'you' : (proposal?.basis ?? `on staff ${p.last}: your call`);
  p.mentor = isYes(saved?.mentor);
  p.note = saved?.note ?? '';
  if (p.status && !STATUSES.includes(p.status))
    problems.push(`${p.name}: status "${p.status}" is not one of ${STATUSES.join(', ')}`);
}
const needStatus = [...newPeople.values()].filter((p) => !p.status);

// ---- Review files ---------------------------------------------------------------
const write = (name, header, rows) =>
  writeFileSync(path.join(dir, name), [header, ...rows].map((r) => r.map(csv).join(',')).join('\n') + '\n');
write(
  'staff-status.csv',
  ['name', 'status', 'mentor', 'note', 'basis', 'events', 'roles', 'first year', 'last year'],
  [...newPeople.values()]
    .sort((a, b) => b.last - a.last || a.name.localeCompare(b.name))
    .map((p) => [p.name, p.status, p.mentor ? 'yes' : '', p.note, p.basis, p.events.size, p.roles, p.first, p.last])
);
write(
  'staff-roles.csv',
  ['event', 'role', 'person', 'as', 'source', 'new person'],
  roles.map((r) => [
    r.event,
    r.activity.name,
    r.person.name,
    r.leadership_type,
    r.source,
    newPeople.has(norm(r.person.name)) ? 'yes' : '',
  ])
);
write(
  'staff-unknown.csv',
  ['event', 'person', 'role'],
  unknown.map((u) => [u.event, u.person, u.role])
);

// ---- SQL ---------------------------------------------------------------------
let wroteSql = false;
if (sqlOut && (problems.length || needStatus.length || unknown.length)) {
  console.error(
    `Not writing SQL: ${problems.length} problem(s), ${needStatus.length} new people without a status, ${unknown.length} unknown role(s).`
  );
  for (const p of problems) console.error(`  - ${p}`);
} else if (sqlOut) {
  const out = [];
  for (const p of newPeople.values()) {
    out.push(
      `INSERT INTO person (name, status, mentor, notes) SELECT ${sql(p.name)}, ${sql(p.status)}, ${p.mentor ? 1 : 0}, ${sql(p.note)} WHERE NOT EXISTS (SELECT 1 FROM person WHERE name = ${sql(p.name)} AND deleted_at IS NULL);`
    );
  }
  for (const e of events) {
    if (existingEvents.has(e.slug)) continue;
    out.push(
      `INSERT INTO event (name, event_type, year, site_event_id) SELECT ${sql(e.title)}, ${sql(e.type)}, ${e.year}, ${sql(e.slug)} WHERE NOT EXISTS (SELECT 1 FROM event WHERE site_event_id = ${sql(e.slug)});`
    );
  }
  // Only the staff activities a role uses, so a re-run on a loaded database adds nothing.
  const used = new Map(roles.map((r) => [r.activity.name, r.activity]));
  for (const a of used.values()) {
    out.push(
      `INSERT OR IGNORE INTO activity_type (name, kind) VALUES (${sql(a.type)}, 'staff');`,
      `INSERT INTO activity (name, scope, type) SELECT ${sql(a.name)}, ${sql(a.scope)}, ${sql(a.type)} WHERE NOT EXISTS (SELECT 1 FROM activity WHERE name = ${sql(a.name)} AND scope = ${sql(a.scope)} AND deleted_at IS NULL);`
    );
  }
  for (const r of roles) {
    out.push(
      `INSERT INTO role (person_id, activity_id, event_id, leadership_type, source) VALUES (` +
        `(SELECT id FROM person WHERE name = ${sql(r.person.name)} AND deleted_at IS NULL ORDER BY id LIMIT 1), ` +
        `(SELECT id FROM activity WHERE name = ${sql(r.activity.name)} AND scope = ${sql(r.activity.scope)} AND deleted_at IS NULL ORDER BY id LIMIT 1), ` +
        `(SELECT id FROM event WHERE site_event_id = ${sql(r.event)} AND deleted_at IS NULL ORDER BY id LIMIT 1), ` +
        `${sql(r.leadership_type)}, 'event_import') ` +
        // A role this importer made before is corrected when the evidence changes; a role made by hand is left alone.
        `ON CONFLICT (person_id, activity_id, event_id) WHERE deleted_at IS NULL DO UPDATE SET ` +
        `leadership_type = excluded.leadership_type, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') ` +
        `WHERE role.source = 'event_import' AND role.leadership_type != excluded.leadership_type;`
    );
  }
  writeFileSync(sqlOut, out.join('\n') + '\n');
  wroteSql = true;
  const found = rehearseFiles(backup, sqlOut);
  if (found.length) {
    unlinkSync(sqlOut);
    wroteSql = false;
    console.error(`Removed ${sqlOut}: the rehearsal found problems.`);
    for (const f of found) console.error(`  - ${f}`);
    process.exitCode = 1;
  }
}

// ---- Console summary (counts only: names stay in the review files) -----------------
const count = (xs, f) => xs.reduce((m, x) => m.set(f(x), (m.get(f(x)) ?? 0) + 1), new Map());
const show = (m) => [...m].map(([k, v]) => `${k} ${v}`).join(', ');
console.log(
  `Events with staff: ${events.length} (${events.filter((e) => !existingEvents.has(e.slug)).length} not in the tracker yet)`
);
console.log(`Roles: ${roles.length} (${show(count(roles, (r) => r.leadership_type))})`);
console.log(`By role: ${show(count(roles, (r) => r.activity.name))}`);
console.log(`Source: ${show(count(roles, (r) => r.source))}`);
console.log(`People: ${new Set(roles.map((r) => norm(r.person.name))).size} on staff; ${newPeople.size} are new`);
console.log(`New people by status: ${show(count([...newPeople.values()], (p) => p.status || 'NEEDS YOUR CALL'))}`);
console.log(`Unknown roles: ${unknown.length}`);
for (const p of problems) console.log(`PROBLEM: ${p}`);
if (wroteSql) console.log(`Wrote ${sqlOut}`);
console.log(`Review files are in ${dir}`);
