// Finding people to staff a class or activity at an event. Everything here is computed in
// the browser from what the tool already holds (roles, events, outreach, locations), and every
// score comes with the words that explain it. Nothing is hidden because of a score.

import { COORDINATION_RELATED } from './model';
import type { Data, EventRow, Expertise, Outreach, Person, PersonLocation, Role, Scope } from './model';

export type SlotKind = 'class' | 'activity' | 'coordination';

export interface Brief {
  /** Where, and optionally when. Staffing does not depend on how long the event runs. */
  venue: string | null;
  date: string | null;
  type: string;
  /**
   * What kind of slot it is: a class, an activity, or program coordination (running the Evening
   * Sing, the closing program, and so on). Leaving it out counts every role in the type at its
   * usual weight. With a class or activity chosen, roles of that kind count fully and the other
   * counts for less. With program coordination, the type is the program: those who coordinated
   * it count fully, and leaders of a related subject count a little.
   */
  kind?: SlotKind | null;
  /** The event whose coverage is on show. It only chooses what to look at: it never changes the ranking. */
  event?: number | null;
}
export const EMPTY_BRIEF: Brief = {
  venue: null,
  date: null,
  type: '',
};

export type SegmentKey = 'experience' | 'availability' | 'nearness' | 'timing';
export type Weights = Record<SegmentKey, number>;
export const DEFAULT_STAFF_WEIGHTS: Weights = {
  experience: 4,
  availability: 2,
  nearness: 1.5,
  timing: 1,
};

export interface Segment {
  key: SegmentKey;
  /** 0 to 1. */
  value: number;
  /** In words, or empty when there is nothing to say. */
  detail: string;
}
/** One class or activity someone has led or helped with, with how often and when last. */
export interface HistoryItem {
  title: string;
  type: string;
  scope: Scope;
  led: number;
  assisted: number;
  last: number;
  /** Whether it is the type being staffed. */
  sameType: boolean;
}

export interface Candidate {
  /** Everything they have led, the type being staffed first, then newest. */
  history: HistoryItem[];
  person: Person;
  segments: Segment[];
  /** 0 to 100. */
  total: number;
  /** The staffing ask for this venue, date, and slot, if there is one. */
  ask: Outreach | null;
  /** When they were last contacted for anything, if lately. */
  lastContacted: string | null;
  /** Said no to the same type elsewhere or at another time: worth knowing, but it rules no one out. */
  declinedElsewhere: Outreach[];
  /** Set aside as not available until a date (or with no end), if someone marked them so. */
  unavailable: Outreach | null;
  /** The mark that says they are an expert in this type, if one was set. */
  expert: Expertise | null;
  /** "Ottsville, PA", when their location is known. */
  place: string | null;
  experience: number;
  /** Event staff roles, in words, when there are any. Worth at most STAFF_BONUS_MAX points. */
  staffNote: string;
  ledHere: number;
  mentor: boolean;
}

export interface StaffFilters {
  /** Only people known to live within this many miles. People with no known location stay in. */
  maxMiles: number | null;
  /** With a type chosen, people with no history in it are left out unless this is on. */
  showEveryone: boolean;
  ledHere: boolean;
  mentorsOnly: boolean;
  /** Bring back everyone who is not available: on hiatus, inactive, said no to this ask, or marked unavailable. */
  includeAway: boolean;
}
export const DEFAULT_STAFF_FILTERS: StaffFilters = {
  maxMiles: null,
  showEveryone: false,
  ledHere: false,
  mentorsOnly: false,
  includeAway: false,
};

/** Straight-line miles between two points. */
export function milesBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
}

/** Each located person's distance to a venue. */
export function milesTo(locations: PersonLocation[] | undefined, venue: { lat: number; lng: number } | undefined) {
  const out = new Map<number, number>();
  if (venue) for (const l of locations ?? []) out.set(l.person_id, milesBetween(l, venue));
  return out;
}

const doy = (iso: string): number => {
  const d = new Date(`${iso}T00:00:00Z`);
  return Math.round((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86_400_000) + 1;
};
const near = (a: string, b: string): boolean => {
  const d = Math.abs(doy(a) - doy(b));
  return Math.min(d, 365 - d) <= 42;
};
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** A missing part of an ask compared as empty, so an ask with no venue matches a search with none. */
export const text = (v: string | null | undefined): string => v ?? '';

export const slotLabel = (b: Brief): string => b.type;

/** Weight of a role, relative to a class, whether someone led or helped. An activity is worth half. */
const ACTIVITY_WEIGHT = 0.5;

/** How much of its usual weight a role of the other kind (class or activity) is worth when the slot's kind is chosen. */
const OTHER_KIND = 0.6;
const kindWeight = (role: Scope, slot: SlotKind | null | undefined): number => {
  const usual = role === 'activity' ? ACTIVITY_WEIGHT : 1;
  if (!slot) return usual;
  return role === slot ? 1 : usual * OTHER_KIND;
};
/** What leading the related subject (singing classes for the Evening Sing) is worth toward coordinating a program. */
const RELATED_CREDIT = 0.3;

const KIND_PHRASE: Record<'class' | 'activity', string> = {
  class: 'a class',
  activity: 'an activity',
};

const LED = new Set(['solo', 'partner']);

/**
 * Event staff roles (registrar, coordinator, and so on) show someone is invested in the
 * organization, so they break ties between people who are otherwise alike. They never count
 * as experience in a class or activity, and they add at most this many points out of 100,
 * after the segments are weighed, so a search with fewer segments does not inflate them.
 */
export const STAFF_BONUS_MAX = 3;
const staffBonus = (points: number): number => STAFF_BONUS_MAX * diminishing(points, 4);

/** A score that keeps rising with every extra time, but with less and less to gain. */
const diminishing = (n: number, scale: number) => 1 - Math.exp(-n / scale);

/**
 * Everyone who could fill the slot, best first. `miles` (optional) is each person's distance
 * to the venue, once locations are known.
 */
export function candidatesFor(
  data: Data,
  brief: Brief,
  weights: Weights,
  filters: StaffFilters,
  today: string,
  miles: Map<number, number> = new Map()
): Candidate[] {
  // Any of venue, date, and type may be left out. A part that is left out is not scored, and
  // the weights of the parts that remain are shared out again, so no card shows an empty bar.
  const hasType = brief.type !== '';
  // A program type can only be coordinated, so it counts as coordination even if the kind was left out.
  const coordinating = brief.kind === 'coordination' || (!brief.kind && !!data.coordinationTypes?.includes(brief.type));
  const relatedType = coordinating ? COORDINATION_RELATED[brief.type] : undefined;
  const hasVenue = !!brief.venue;
  const hasDate = !!brief.date;
  const activities = new Map(data.activities.map((a) => [a.id, a]));
  const events = new Map(data.events.map((e) => [e.id, e]));
  const placeBy = new Map((data.locations ?? []).map((l) => [l.person_id, l]));
  const rolesBy = new Map<number, Role[]>();
  for (const r of data.roles) rolesBy.set(r.person_id, [...(rolesBy.get(r.person_id) ?? []), r]);
  const outreach = data.outreach ?? [];
  const blocked = new Set(outreach.filter((o) => o.status === 'do_not_contact').map((o) => o.person_id));
  const sixMonths = new Date(`${today}T00:00:00Z`);
  sixMonths.setUTCDate(sixMonths.getUTCDate() - 180);
  const recent = sixMonths.toISOString().slice(0, 10);

  const out: Candidate[] = [];
  for (const person of data.people) {
    if (blocked.has(person.id)) continue;
    // Already on the list for this search. Whatever you have set must agree with the ask, and
    // whatever you have left open does not restrict it, so a type-only search shows everyone
    // asked about that type anywhere, while a venue narrows it to asks for that venue.
    const mine = outreach.filter((o) => o.goal === 'staff_slot' && o.person_id === person.id);
    // A no belongs to the event it was given for: the same type, venue, and date as this search.
    const sameEvent = (o: Outreach) =>
      text(o.slot) === brief.type && text(o.venue_id) === text(brief.venue) && text(o.plan_date) === text(brief.date);
    const related = (o: Outreach) =>
      (!hasType || text(o.slot) === brief.type) &&
      (!hasVenue || o.venue_id === brief.venue) &&
      (!hasDate || text(o.plan_date) === brief.date);
    const declinedHere = mine.find((o) => o.status === 'declined' && sameEvent(o)) ?? null;
    // Said no to something else (another venue or date) says nothing about this one.
    const declinedElsewhere = mine.filter(
      (o) => o.status === 'declined' && (!hasType || text(o.slot) === brief.type) && !sameEvent(o)
    );
    const ask = declinedHere ?? mine.find((o) => o.status !== 'declined' && related(o)) ?? null;
    const unavailable =
      outreach.find(
        (o) =>
          o.person_id === person.id &&
          o.goal !== 'staff_slot' &&
          o.status === 'snoozed' &&
          (!o.snooze_until || o.snooze_until >= today)
      ) ?? null;
    if (!filters.includeAway && (unavailable || declinedHere)) continue;
    const away = person.status !== 'active';
    if (away && !filters.includeAway) continue;
    if (filters.mentorsOnly && !person.mentor) continue;
    const dist = miles.get(person.id);
    if (filters.maxMiles !== null && dist !== undefined && dist > filters.maxMiles) continue;

    const place = placeBy.get(person.id);
    const byTitle = new Map<number, HistoryItem>();
    for (const r of rolesBy.get(person.id) ?? []) {
      const a = activities.get(r.activity_id);
      const e = events.get(r.event_id);
      if (!a || !e) continue;
      const h = byTitle.get(a.id) ?? {
        title: a.name,
        type: a.type,
        scope: a.scope,
        led: 0,
        assisted: 0,
        last: 0,
        sameType: a.type === brief.type,
      };
      if (LED.has(r.leadership_type)) h.led++;
      else h.assisted++;
      h.last = Math.max(h.last, e.year);
      byTitle.set(a.id, h);
    }
    const history = [...byTitle.values()].sort(
      (x, y) => Number(y.sameType) - Number(x.sameType) || y.last - x.last || x.title.localeCompare(y.title)
    );
    const expert = (data.expertise ?? []).find((x) => x.person_id === person.id && x.type === brief.type) ?? null;
    const roles = rolesBy.get(person.id) ?? [];
    let points = 0;
    let led = 0;
    let lastLed = 0;
    let ledHere = 0;
    let timing = 0;
    let staffPoints = 0;
    let staffRoles = 0;
    let programRoles = 0;
    let ledExact = 0;
    let ledOther = 0;
    let lastExact = 0;
    for (const r of roles) {
      const a = activities.get(r.activity_id);
      const e = events.get(r.event_id);
      if (!a || !e) continue;
      const isLed = LED.has(r.leadership_type);
      let weight: number;
      let exact = true;
      if (a.scope === 'staff' || a.scope === 'coordination') {
        // Staff roles are not experience in what is being staffed, whatever is searched for.
        // The one exception is coordinating the very program being staffed.
        if (!(coordinating && a.scope === 'coordination' && a.type === brief.type)) {
          if (a.scope === 'coordination') programRoles++;
          else staffRoles++;
          staffPoints += isLed ? 1 : 0.5;
          continue;
        }
        weight = 1;
      } else if (coordinating) {
        // Leading the related subject counts a little toward coordinating the program.
        if (!relatedType || a.type !== relatedType) continue;
        weight = RELATED_CREDIT * (a.scope === 'activity' ? ACTIVITY_WEIGHT : 1);
        exact = false;
      } else {
        if (hasType && a.type !== brief.type) continue;
        weight = kindWeight(a.scope, brief.kind);
        exact = !brief.kind || a.scope === brief.kind;
      }
      if (isLed) {
        led++;
        if (exact) {
          ledExact++;
          lastExact = Math.max(lastExact, e.year);
        } else ledOther++;
        points += weight;
        lastLed = Math.max(lastLed, e.year);
      } else points += weight / 2;
      if (hasVenue && e.site_id === brief.venue) ledHere++;
      if (hasDate && e.start_date && near(e.start_date, brief.date as string)) timing++;
    }
    if (hasType && !filters.showEveryone && points === 0 && !expert) continue;
    if (hasVenue && filters.ledHere && ledHere === 0) continue;

    const nearness = Math.max(diminishing(ledHere, 2), dist === undefined ? 0 : 1 - Math.min(dist, 150) / 150);
    const of = hasType ? ` ${brief.type}` : '';

    const all: (Segment | null)[] = [
      {
        key: 'experience',
        // Rises with every time led, and an expert mark fills it whatever the records say.
        value: expert ? 1 : diminishing(points, 6),
        detail: coordinating
          ? ledExact
            ? `${expert ? `Marked an expert in ${brief.type}. ` : ''}Coordinated ${brief.type} ${plural(ledExact, 'time', 'times')}, last in ${lastExact}${
                ledOther ? `, and led ${relatedType} ${plural(ledOther, 'time', 'times')}` : ''
              }`
            : ledOther
              ? `Never coordinated ${brief.type}. Led ${relatedType} ${plural(ledOther, 'time', 'times')}, counted for less`
              : expert
                ? `Marked an expert in ${brief.type}`
                : points
                  ? `Helped with ${brief.type}`
                  : ''
          : led
            ? `${expert ? `Marked an expert in ${brief.type}. ` : ''}Led${of} ${plural(led, 'time', 'times')}, last in ${lastLed}${
                brief.kind && ledOther
                  ? ledExact
                    ? `, ${ledOther} of them as another kind of slot (counted for less)`
                    : `. Never led ${KIND_PHRASE[brief.kind as 'class' | 'activity']}, so counted for less`
                  : ''
              }`
            : expert
              ? `Marked an expert in ${brief.type}`
              : points
                ? hasType
                  ? `Helped with ${brief.type}`
                  : 'Helped, never led'
                : '',
      },
      {
        key: 'availability',
        value: Math.min(
          (person.status === 'active' ? 1 : person.status === 'hiatus' ? 0.3 : 0.1) + (person.mentor ? 0.2 : 0),
          1
        ),
        detail: [
          person.status === 'active' ? '' : person.status === 'hiatus' ? 'On hiatus' : 'Inactive',
          person.mentor ? 'Mentor' : '',
        ]
          .filter(Boolean)
          .join(', '),
      },
      hasVenue
        ? {
            key: 'nearness',
            value: nearness,
            detail: [
              dist === undefined ? '' : `About ${Math.round(dist)} miles away${place?.city ? ` (${place.city})` : ''}`,
              ledHere ? `Led here ${plural(ledHere, 'time', 'times')}` : '',
            ]
              .filter(Boolean)
              .join(', '),
          }
        : null,
      hasDate
        ? {
            key: 'timing',
            value: diminishing(timing, 2),
            detail: timing ? `Led ${plural(timing, 'time', 'times')} near this time of year` : '',
          }
        : null,
    ];
    const segments = all.filter((x): x is Segment => x !== null);
    const sum = segments.reduce((n, x) => n + weights[x.key], 0) || 1;
    const base = (segments.reduce((n, s) => n + s.value * weights[s.key], 0) / sum) * 100;
    const total = Math.min(100, Math.round(base + staffBonus(staffPoints)));
    const lastContact = outreach
      .filter((o) => o.person_id === person.id && o.contacted_on && o.contacted_on >= recent)
      .map((o) => o.contacted_on as string)
      .sort()
      .at(-1);
    out.push({
      history,
      person,
      segments,
      total,
      ask,
      declinedElsewhere,
      unavailable,
      lastContacted: lastContact ?? null,
      experience: points,
      staffNote: [
        staffRoles ? `Staffed ${plural(staffRoles, 'event role', 'event roles')}` : '',
        programRoles ? `Held ${plural(programRoles, 'program coordination role', 'program coordination roles')}` : '',
      ]
        .filter(Boolean)
        .join(', '),
      ledHere,
      mentor: !!person.mentor,
      expert,
      place: place ? [place.city, place.state].filter(Boolean).join(', ') || null : null,
    });
  }
  // Leading something else at the event does not rule anyone out; the card just says so.
  return out.sort(
    (a, b) => b.total - a.total || b.experience - a.experience || a.person.name.localeCompare(b.person.name)
  );
}

export interface Depth {
  type: string;
  /** Active people who led this type in the last five years. */
  ready: number;
  /** Everyone who has ever led it. */
  ever: number;
  mentors: number;
}

/** How many experienced, available leaders there are for each type, thinnest first. */
export function benchDepth(data: Data, today: string): Depth[] {
  const year = Number(today.slice(0, 4));
  const activities = new Map(data.activities.map((a) => [a.id, a]));
  const events = new Map<number, EventRow>(data.events.map((e) => [e.id, e]));
  const people = new Map(data.people.map((p) => [p.id, p]));
  const byType = new Map<string, Map<number, number>>();
  for (const r of data.roles) {
    const a = activities.get(r.activity_id);
    const e = events.get(r.event_id);
    if (!a || !e || !LED.has(r.leadership_type)) continue;
    const t = byType.get(a.type) ?? new Map<number, number>();
    t.set(r.person_id, Math.max(t.get(r.person_id) ?? 0, e.year));
    byType.set(a.type, t);
  }
  const depth: Depth[] = [];
  for (const type of data.activityTypes) {
    const t = byType.get(type) ?? new Map<number, number>();
    let ready = 0;
    let mentors = 0;
    for (const [pid, last] of t) {
      const p = people.get(pid);
      if (p?.status === 'active' && last >= year - 5) {
        ready++;
        if (p.mentor) mentors++;
      }
    }
    depth.push({ type, ready, ever: t.size, mentors });
  }
  return depth.sort((a, b) => a.ready - b.ready || a.type.localeCompare(b.type));
}
