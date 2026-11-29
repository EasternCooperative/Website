// What leaders offered for an event, laid against the types the event needs. Like the
// finder, this only shows facts and ranks by them: it never says an offer is good enough.

import type { Data, GenreMapping, Offer } from './model';

export type { GenreMapping, Offer };

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

// Words a genre may use for one of our types. Only a starting guess: anyone can change it.
const ALIASES: Record<string, string> = {
  dance: 'Dancing',
  dancing: 'Dancing',
  folk: 'Dancing',
  singing: 'Music',
  song: 'Music',
  music: 'Music',
  instruments: 'Music',
  drama: 'Drama',
  scenes: 'Drama',
  improv: 'Drama',
  dramatics: 'Drama',
  theater: 'Drama',
  theatre: 'Drama',
  theory: 'Theory',
  leadership: 'Theory',
  craft: 'Crafts',
  crafts: 'Crafts',
  game: 'Games',
  games: 'Games',
  movement: 'Movement',
  party: 'Play Parties',
  parties: 'Play Parties',
};

export interface Guess {
  type: string | null;
  /** Where the answer came from: a saved choice, a name match, or nothing to go on. */
  how: 'saved' | 'guessed' | 'none';
}

/** The type for a genre: what someone chose before, else a guess from the words, else none. */
export function guessType(genre: string | null, types: string[], saved: GenreMapping[]): Guess {
  if (!genre?.trim()) return { type: null, how: 'none' };
  const key = norm(genre);
  const chosen = saved.find((m) => norm(m.genre) === key);
  if (chosen && types.includes(chosen.type)) return { type: chosen.type, how: 'saved' };
  const byName = types.find((t) => norm(t) === key);
  if (byName) return { type: byName, how: 'guessed' };
  // "Singing/Music" or "Drama/Small Scenes": the first word that points at one of our types wins.
  for (const word of key.split(' ')) {
    const t =
      types.find((x) => norm(x) === word) ?? (ALIASES[word] && types.includes(ALIASES[word]) ? ALIASES[word] : null);
    if (t) return { type: t, how: 'guessed' };
  }
  return { type: null, how: 'none' };
}

const LED = new Set(['solo', 'partner']);

export interface OfferRow {
  offer: Offer;
  type: string | null;
  how: Guess['how'];
  /** Times this person has led the type, and the last year, from the records. Null when not matched to a person. */
  led: number | null;
  last: number | null;
  /** Active, hiatus, or inactive, so the card can say so. Null when not matched. */
  status: string | null;
}
export interface Coverage {
  type: string;
  rows: OfferRow[];
}

/**
 * One line per type the tool knows, with who offered it, most experienced first. Types
 * nobody offered come back with no rows, so a gap is visible. Offers whose genre maps to no
 * type are returned separately, never dropped.
 */
export function coverageFor(
  data: Data,
  offers: Offer[],
  saved: GenreMapping[],
  eventId: number
): { byType: Coverage[]; unmapped: OfferRow[] } {
  const activities = new Map(data.activities.map((a) => [a.id, a]));
  const events = new Map(data.events.map((e) => [e.id, e]));
  const people = new Map(data.people.map((p) => [p.id, p]));
  const rows: OfferRow[] = offers
    .filter((o) => o.event_id === eventId && o.status !== 'withdrawn')
    .map((offer) => {
      const { type, how } = guessType(offer.genre, data.activityTypes, saved);
      let led: number | null = null;
      let last: number | null = null;
      if (offer.person_id !== null && type) {
        led = 0;
        last = 0;
        for (const r of data.roles) {
          if (r.person_id !== offer.person_id) continue;
          const a = activities.get(r.activity_id);
          const e = events.get(r.event_id);
          if (!a || !e || a.type !== type || !LED.has(r.leadership_type)) continue;
          led++;
          last = Math.max(last as number, e.year);
        }
        if (led === 0) last = null;
      }
      return { offer, type, how, led, last, status: people.get(offer.person_id ?? -1)?.status ?? null };
    });
  const byType = data.activityTypes.map((type) => ({
    type,
    rows: rows
      .filter((r) => r.type === type)
      .sort((a, b) => (b.led ?? -1) - (a.led ?? -1) || a.offer.title.localeCompare(b.offer.title)),
  }));
  return { byType, unmapped: rows.filter((r) => r.type === null) };
}
