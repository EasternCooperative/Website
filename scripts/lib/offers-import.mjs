// Turns a cached call-for-leaders form (scripts/engagement/pull-form-raw.mjs) into offer rows.
// Pure: no files, no network. Leaders are matched to people by email first, then by name; one
// who cannot be matched is still imported, with no person, and listed for review, so a
// missed match never loses an offer.

import { norm, sql, tidy } from './leadership-history.mjs';

/** Every class a leader proposed, across however the form names its repeating sections. */
export function proposalsFrom(cache) {
  const out = [];
  for (const entry of Object.values(cache.entries)) {
    const number = entry.Entry?.Number;
    for (const value of Object.values(entry)) {
      if (!Array.isArray(value)) continue;
      for (const item of value) {
        if (!item || typeof item !== 'object' || !('ClassTitle' in item)) continue;
        out.push({
          sourceRef: `${cache.formId}:${number}:${item.Id}`,
          name: tidy(item.LeaderName || entry.Name?.FirstAndLast),
          email: String(entry.Email ?? '')
            .trim()
            .toLowerCase(),
          title: tidy(item.ClassTitle),
          genre: tidy(item.ClassGenre) || null,
          length: tidy(item.ClassLength) || null,
        });
      }
    }
  }
  return out;
}

/**
 * @param {ReturnType<typeof proposalsFrom>} proposals
 * @param {{ id: number, name: string, emails?: string[] }[]} people
 * @param {Record<string, string>} [decisions] leader name -> "match:<id>" or "skip", from the review file
 */
export function matchLeaders(proposals, people, decisions = {}) {
  const byEmail = new Map();
  const byName = new Map();
  for (const p of people) {
    for (const e of p.emails ?? []) byEmail.set(String(e).trim().toLowerCase(), p);
    const k = norm(p.name);
    byName.set(k, byName.has(k) ? null : p); // two people with one name is a tie: leave it to a person
  }
  const rows = [];
  const review = [];
  for (const pr of proposals) {
    const decided = decisions[norm(pr.name)];
    if (decided === 'skip') continue;
    const picked = /^match:(\d+)$/.exec(decided ?? '');
    const person = picked
      ? (people.find((p) => p.id === Number(picked[1])) ?? null)
      : (pr.email && byEmail.get(pr.email)) || byName.get(norm(pr.name)) || null;
    rows.push({ ...pr, personId: person?.id ?? null });
    if (!person && !review.some((r) => norm(r.name) === norm(pr.name))) {
      review.push({ name: pr.name, email: pr.email, decision: '' });
    }
  }
  return { rows, review };
}

/** Rerunnable SQL: the source marker is unique, so a second run adds nothing. */
export function offerStatements(eventId, rows) {
  return rows.map(
    (r) =>
      `INSERT OR IGNORE INTO offer (event_id, person_id, leader_name, title, genre, length, status, source_ref) VALUES (${Number(eventId)}, ${r.personId ?? 'NULL'}, ${sql(r.name)}, ${sql(r.title)}, ${sql(r.genre)}, ${sql(r.length)}, 'offered', ${sql(r.sourceRef)});`
  );
}
