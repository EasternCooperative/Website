/**
 * Real start, end, and registration-close instants for events. Frontmatter holds
 * calendar dates (parsed as UTC midnight) and wall-clock times in Eastern time,
 * so neither is an instant on its own.
 */

const ZONE = 'America/New_York';
const DAY_MS = 86_400_000;

export interface EventTimingData {
  date: Date;
  endDate?: Date;
  startTime?: string;
  endTime?: string;
  registrationDeadline?: Date;
}

export type EventState = 'upcoming' | 'now' | 'past';

/** How far Eastern time is from UTC at a given instant, in milliseconds. */
function zoneOffset(instant: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: ZONE,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(instant);
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)!.value);
  const wall = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return wall - instant;
}

/** "4:00 PM" as milliseconds after midnight, or undefined if it isn't a time. */
function parseTime(time: string | undefined): number | undefined {
  const m = time?.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return undefined;
  const hours = (Number(m[1]) % 12) + (m[3].toUpperCase() === 'PM' ? 12 : 0);
  return (hours * 60 + Number(m[2])) * 60_000;
}

/** The instant at which Eastern clocks read `msAfterMidnight` on the calendar day of `date`. */
function easternInstant(date: Date, msAfterMidnight: number): number {
  const wall = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) + msAfterMidnight;
  // A second pass corrects a first guess that fell on the other side of a DST change.
  return wall - zoneOffset(wall - zoneOffset(wall));
}

/** Without a start time an event starts at midnight; without an end time it lasts the whole day. */
export function eventWindow(data: EventTimingData): { start: number; end: number } {
  const start = easternInstant(data.date, parseTime(data.startTime) ?? 0);
  let end = easternInstant(data.endDate ?? data.date, parseTime(data.endTime) ?? DAY_MS);
  // An evening event that ends after midnight, e.g. 7:00 PM to 1:00 AM.
  if (end <= start) end += DAY_MS;
  return { start, end };
}

export function eventState(now: number, start: number, end: number): EventState {
  if (now < start) return 'upcoming';
  return now < end ? 'now' : 'past';
}

/** The end of the deadline day, or the end of the event when there is no deadline. */
export function registrationClosesAt(data: EventTimingData): number {
  const { end } = eventWindow(data);
  return data.registrationDeadline ? Math.min(easternInstant(data.registrationDeadline, DAY_MS), end) : end;
}
