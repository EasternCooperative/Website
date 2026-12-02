// Pure logic for importing event staff (registrar, coordinators, and so on) into the
// leadership tracker as "staff" activities. No file access here: scripts/import-event-staff.mjs
// does the I/O, and src/__tests__/event-staff.test.ts covers this file.

import { norm, tidy } from './leadership-history.mjs';

/**
 * The staff activities. `scope` is staff or coordination and `type` a staff type (migrations 0018 and 0020). A raw role matches the
 * first entry whose `match` accepts it, so keep the specific ones before the general ones.
 */
export const STAFF_ACTIVITIES = [
  { name: 'Registrar', scope: 'staff', type: 'Registration', match: /\bregistrar\b|\bregistration\b/i },
  // Program coordination is its own scope, typed by the program, and is staff work: it is never
  // counted as leading a class or activity (see migration 0020).
  { name: 'Evening Sing Coordinator', scope: 'coordination', type: 'Evening Sing', match: /evening sing/i },
  { name: 'Evening Program Coordinator', scope: 'coordination', type: 'Evening Program', match: /evening program/i },
  { name: 'Live Music Coordinator', scope: 'coordination', type: 'Live Music', match: /live\s+music/i },
  { name: 'Late Night Coordinator', scope: 'coordination', type: 'Late Night', match: /late[\s-]?night/i },
  { name: 'Closing Program Coordinator', scope: 'coordination', type: 'Closing Program', match: /closing\s+program/i },
  {
    name: 'Programs for All Coordinator',
    scope: 'coordination',
    type: 'Programs for All',
    match: /programs?\s+for\s+all/i,
  },
  { name: 'Weekend Coordinator', scope: 'staff', type: 'Coordination', match: /weekend\s+coordinator/i },
  { name: 'Staff Coordinator', scope: 'staff', type: 'Coordination', match: /staff\s+coordinator/i },
  { name: 'Business Manager', scope: 'staff', type: 'Business', match: /business\s+manager/i },
  { name: 'Tech and AV', scope: 'staff', type: 'Tech', match: /\btech\b|\ba\/?v\b|audio/i },
  { name: 'Secretary', scope: 'staff', type: 'Business', match: /\bsecretary\b/i },
  { name: 'Snacks Coordinator', scope: 'staff', type: 'Snacks', match: /\bsnacks?\b/i },
];

/** An assistant to a role: "Assistant Business Manager", "Snacks Assistant", "Assistant Registrar". */
const ASSISTANT = /^(?:(?:assistant|asst\.?)\s+.*|.*\s+(?:assistant|asst\.?))$/i;

/**
 * Turns a raw role into a staff activity, and whether the person assisted. Returns null for a
 * role this does not know, so the importer can list it for review instead of guessing.
 */
export function normalizeStaffRole(raw) {
  const text = tidy(raw);
  if (!text) return null;
  const assisting = ASSISTANT.test(text);
  const found = STAFF_ACTIVITIES.find((a) => a.match.test(text));
  return found ? { activity: found, assisting } : null;
}

/**
 * Who held which staff role at one event, from its `staff` list. `fallbackRole(id)` gives a
 * person's usual role when an entry names none. `resolve` turns an entry into a person.
 * One holder of a role is solo, two or more are partners, and an assistant is assisting. A
 * person who appears twice for the same role keeps the stronger one.
 * @param {{ id?: string, leaderId?: string, name?: string, role?: string }[] | undefined} staff
 * @param {(entry: { id?: string, name?: string }) => { name: string } | null} resolve
 * @param {(id?: string) => string | undefined} [fallbackRole]
 */
export function staffRoles(staff, resolve, fallbackRole = () => undefined) {
  const raw = [];
  const unknown = [];
  for (const entry of staff ?? []) {
    const id = entry.id ?? entry.leaderId;
    const role = entry.role ?? fallbackRole(id);
    const person = resolve({ id, name: entry.name });
    if (!person) continue;
    const parsed = normalizeStaffRole(role);
    if (!parsed) {
      unknown.push({ person: person.name, role: tidy(role) });
      continue;
    }
    raw.push({ person, ...parsed });
  }
  return { roles: assignTypes(raw), unknown };
}

const STRENGTH = { solo: 3, partner: 3, assisting: 1 };

function assignTypes(entries) {
  const holders = new Map(); // activity name -> people who hold it (not assisting)
  for (const e of entries) {
    if (e.assisting) continue;
    const set = holders.get(e.activity.name) ?? new Set();
    set.add(norm(e.person.name));
    holders.set(e.activity.name, set);
  }
  const out = new Map();
  for (const e of entries) {
    const leadership_type = e.assisting ? 'assisting' : holders.get(e.activity.name).size > 1 ? 'partner' : 'solo';
    const key = `${norm(e.person.name)}|${e.activity.name}`;
    const prior = out.get(key);
    if (!prior || STRENGTH[leadership_type] > STRENGTH[prior.leadership_type]) {
      out.set(key, { person: e.person, activity: e.activity, leadership_type });
    }
  }
  return [...out.values()];
}

// Coordinators named in the page text, for older events with no `staff` list:
//   "Weekend coordinators: Cindy Green, Ruth Sherman, and Linda Henry."
//   "Staff coordinator: Ruth Sherman."   "Onsite business manager: Lee Friedman."
const PROSE = [
  { label: /weekend\s+coordinators?/i, role: 'Weekend Coordinator' },
  { label: /staff\s+coordinators?/i, role: 'Staff Coordinator' },
  { label: /(?:on-?site\s+)?business\s+managers?/i, role: 'Business Manager' },
  { label: /registrars?/i, role: 'Registrar' },
  { label: /evening\s+program\s+coordinators?/i, role: 'Evening Program Coordinator' },
];

/** "A, B, and C", "A and B", or "A" as separate names. */
export const splitNames = (list) =>
  tidy(list)
    .split(/\s*,\s*(?:and\s+)?|\s+and\s+/i)
    .map(tidy)
    .filter(Boolean);

/** Role lines found in free text: [{ role, names }]. Each label is a name followed by a colon. */
export function proseStaff(text) {
  const found = [];
  for (const { label, role } of PROSE) {
    const re = new RegExp(`(?:^|[.!?]\\s+|\\n)\\s*(?:[A-Za-z' ]{0,25}?)?${label.source}:\\s*([^.\\n]+)`, 'gi');
    for (const m of String(text ?? '').matchAll(re)) {
      const names = splitNames(m[1].replace(/\s*\([^)]*\)/g, ''));
      if (names.length) found.push({ role, names });
    }
  }
  return found;
}

/** The same shape as `staff` entries, so prose and lists go through one path. */
export const proseEntries = (text) =>
  proseStaff(text).flatMap(({ role, names }) => names.map((name) => ({ name, role })));
