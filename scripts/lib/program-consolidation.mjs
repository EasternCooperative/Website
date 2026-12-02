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
    if (target) out.push({ activity: a, target: { name: target.name, type: target.type } });
  }
  return out;
}

/**
 * A coordination activity named in the review file. Known ones come from the staff importer's
 * list; a new name (say "Late Night Dance Coordinator") takes the type of the program its name
 * matches, so it lands under the right program. Returns null for a name that fits no program.
 */
export function resolveTarget(name) {
  const clean = name.trim();
  const known = COORDINATION_ACTIVITIES.find((c) => c.name.toLowerCase() === clean.toLowerCase());
  if (known) return { name: known.name, type: known.type };
  const like = COORDINATION_ACTIVITIES.find((c) => c.match.test(clean));
  return like ? { name: clean, type: like.type } : null;
}

/** "Evening Program Coordinator + Evening Sing Coordinator": one activity that is really two roles. */
export function parseBecomes(text) {
  const names = text
    .split('+')
    .map((n) => n.trim())
    .filter(Boolean);
  const targets = names.map(resolveTarget);
  return targets.every(Boolean) && targets.length ? targets : null;
}

const STRENGTH = { solo: 3, partner: 3, assisting: 1 };
export const stronger = (a, b) => (STRENGTH[a] > STRENGTH[b] ? a : b);

/**
 * What to do with each role on the activities being converted. `roles` are live roles
 * ({ id, person_id, activity_id, event_id, leadership_type }), `converting` maps an activity id
 * to its targets (a list: one activity can be two roles), and `existing` is every live role on a
 * coordination activity. Returns { moves, inserts, merges, drops }:
 *   moves    the role itself, repointed at its first free target
 *   inserts  a copy of the role for each further target (a person with two roles)
 *   merges   the stronger type to give a role the person already holds
 *   drops    role ids to retire, because the person already holds every target that event
 * so nobody is counted twice for the same program at the same event.
 */
export function planMerge(roles, converting, existing) {
  const held = new Map(); // person|event|target -> { type, id: moved role id, or null for one already there }
  for (const r of existing)
    held.set(`${r.person_id}|${r.event_id}|${r.activity_name}`, { type: r.leadership_type, id: null });
  const moves = [];
  const inserts = [];
  const merges = [];
  const drops = [];
  for (const r of roles) {
    const targets = converting.get(r.activity_id);
    if (!targets) continue;
    const free = [];
    for (const target of targets) {
      const key = `${r.person_id}|${r.event_id}|${target.name}`;
      const have = held.get(key);
      if (!have) {
        free.push({ target, key });
        continue;
      }
      if (STRENGTH[r.leadership_type] > STRENGTH[have.type]) {
        merges.push({
          person_id: r.person_id,
          event_id: r.event_id,
          target,
          leadership_type: r.leadership_type,
          movedId: have.id,
        });
        have.type = r.leadership_type;
      }
    }
    if (!free.length) {
      drops.push(r.id);
      continue;
    }
    free.forEach(({ target, key }, i) => {
      held.set(key, { type: r.leadership_type, id: i === 0 ? r.id : null });
      if (i === 0) moves.push({ role: r, target });
      else inserts.push({ role: r, target });
    });
  }
  return { moves, inserts, merges, drops };
}
