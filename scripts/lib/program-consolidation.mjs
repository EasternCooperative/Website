// Pure logic for finding programs recorded as ordinary leading (an "Evening Sing" led as a class
// or activity) and merging them into program coordination, so each lead is counted once. No file
// access here: scripts/consolidate-programs.mjs does the I/O, and
// src/__tests__/program-consolidation.test.ts covers this file.

import { STAFF_ACTIVITIES } from './event-staff.mjs';

/** The coordination activities a program can be merged into, from the staff importer's list. */
export const COORDINATION_ACTIVITIES = STAFF_ACTIVITIES.filter((a) => a.scope === 'coordination');

/** Scopes that count as leading. 'program' is the one migration 0020 retires, in case a backup predates it. */
const LEADING = new Set(['class', 'activity', 'program']);

/**
 * Leading activities whose names look like a program, with the coordination activity each would
 * become. A suggestion only: "Late Night Dances" is a dance someone leads, so a person decides.
 */
export function programLookalikes(activities) {
  const out = [];
  for (const a of activities) {
    if (!LEADING.has(a.scope)) continue;
    const target = COORDINATION_ACTIVITIES.find((c) => c.match.test(a.name));
    if (target) out.push({ activity: a, target });
  }
  return out;
}

const STRENGTH = { solo: 3, partner: 3, assisting: 1 };
export const stronger = (a, b) => (STRENGTH[a] > STRENGTH[b] ? a : b);

/**
 * What to do with each role on the activities being converted. `roles` are live roles
 * ({ id, person_id, activity_id, event_id, leadership_type }), `converting` maps an activity id
 * to its target ({ name, type }), and `existing` is every live role on a coordination activity.
 * Returns { moves, merges, drops }:
 *   moves   role id -> target, when the person has nothing there yet for that event
 *   merges  the strength to give the person's existing target role (or the first moved one)
 *   drops   role ids to retire, because the person already holds that program for that event
 * so nobody is counted twice for the same program at the same event.
 */
export function planMerge(roles, converting, existing) {
  const held = new Map(); // person|event|target -> { leadership_type, role: id or null (an existing role) }
  for (const r of existing)
    held.set(`${r.person_id}|${r.event_id}|${r.activity_name}`, { type: r.leadership_type, id: null });
  const moves = [];
  const merges = [];
  const drops = [];
  for (const r of roles) {
    const target = converting.get(r.activity_id);
    if (!target) continue;
    const key = `${r.person_id}|${r.event_id}|${target.name}`;
    const have = held.get(key);
    if (!have) {
      held.set(key, { type: r.leadership_type, id: r.id });
      moves.push({ role: r, target });
      continue;
    }
    if (STRENGTH[r.leadership_type] > STRENGTH[have.type]) {
      merges.push({
        key,
        person_id: r.person_id,
        event_id: r.event_id,
        target,
        leadership_type: r.leadership_type,
        movedId: have.id,
      });
      have.type = r.leadership_type;
    }
    drops.push(r.id);
  }
  return { moves, merges, drops };
}
