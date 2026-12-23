import type { Workshop, TimeSlot } from './models';
import { formatTimeRange } from './timeUtils';
import { KNOWN_LOCATIONS } from './winterAdventureDefaults';

export interface MasterScheduleData {
  locations: string[];
  timeslots: TimeSlot[];
  workshops: Workshop[];
}

export interface RosterEntry {
  workshopName: string;
  leader: string;
  location: string;
  period: string;
  /** Day span, so a roster for a half-block class can say which half. Optional for older callers. */
  startDay?: number;
  endDay?: number;
  /** Formatted clock time for the period, e.g. "9:00 AM - 10:30 AM". Empty when the period has no timeslot. */
  time?: string;
  attendees: { fullName: string; age: string }[];
}

export interface AttendeeScheduleEntry {
  periodKey: string;
  periodDisplay: string;
  workshopName: string;
  leader: string;
  location: string;
  startDay: number;
  endDay: number;
}

export interface IndividualSchedule {
  fullName: string;
  email: string;
  age: string;
  entries: AttendeeScheduleEntry[];
}

/** One class in the full-catalog version of an attendee's schedule. */
export interface FullScheduleEntry extends AttendeeScheduleEntry {
  /** True when this attendee signed up for this class (first choice). */
  selected: boolean;
}

export interface FullIndividualSchedule {
  fullName: string;
  email: string;
  age: string;
  /** Every class in the event, with the attendee's own marked `selected`. */
  entries: FullScheduleEntry[];
}

/** Known rooms keep their listed order; any other room sorts after them, alphabetically. */
function locationRank(location: string): number {
  const rank = KNOWN_LOCATIONS.indexOf(location);
  return rank === -1 ? KNOWN_LOCATIONS.length : rank;
}

export function buildMasterSchedule(workshops: Workshop[], timeslots: TimeSlot[]): MasterScheduleData {
  const locations = Array.from(new Set(workshops.filter((w) => w.location).map((w) => w.location))).sort(
    (a, b) => locationRank(a) - locationRank(b) || a.localeCompare(b)
  );
  return { locations, timeslots, workshops: workshops.filter((w) => w.location) };
}

export function buildRosters(workshops: Workshop[], timeslots: TimeSlot[] = []): RosterEntry[] {
  const slotMap = new Map<string, TimeSlot>(timeslots.map((ts) => [ts.periodKey, ts]));
  return workshops
    .map((w) => {
      const firstChoiceOnly = w.selections.filter((s) => s.choiceNumber === 1);
      const sorted = [...firstChoiceOnly].sort(
        (a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName)
      );
      const slot = slotMap.get(w.period.sheetName);
      return {
        workshopName: w.name,
        leader: w.leader,
        location: w.location || '(No Location)',
        period: w.period.displayName,
        startDay: w.duration.startDay,
        endDay: w.duration.endDay,
        time: slot ? formatTimeRange(slot.startTime, slot.endTime) : '',
        attendees: sorted.map((s) => ({ fullName: s.fullName, age: '' })),
      };
    })
    .sort(
      (a, b) =>
        // Empty classes go last so their pages can be left out of a print run.
        Number(a.attendees.length === 0) - Number(b.attendees.length === 0) ||
        a.period.localeCompare(b.period) ||
        a.workshopName.localeCompare(b.workshopName)
    );
}

export function buildIndividualSchedules(workshops: Workshop[], timeslots: TimeSlot[]): IndividualSchedule[] {
  const attendeeMap = new Map<string, IndividualSchedule>();
  const slotDisplayMap = new Map<string, string>(timeslots.map((ts) => [ts.periodKey, ts.displayName]));

  for (const workshop of workshops) {
    for (const selection of workshop.selections) {
      if (selection.choiceNumber !== 1) continue;

      const id = selection.classSelectionId;
      if (!attendeeMap.has(id)) {
        attendeeMap.set(id, {
          fullName: selection.fullName,
          email: '',
          age: '',
          entries: [],
        });
      }

      attendeeMap.get(id)!.entries.push({
        periodKey: workshop.period.sheetName,
        periodDisplay: slotDisplayMap.get(workshop.period.sheetName) ?? workshop.period.displayName,
        workshopName: workshop.name,
        leader: workshop.leader,
        location: workshop.location || '(No Location)',
        startDay: workshop.duration.startDay,
        endDay: workshop.duration.endDay,
      });
    }
  }

  return Array.from(attendeeMap.values()).sort((a, b) => {
    const [aLast, aFirst] = splitName(a.fullName);
    const [bLast, bFirst] = splitName(b.fullName);
    return aLast.localeCompare(bLast) || aFirst.localeCompare(bFirst);
  });
}

/**
 * Same attendees and order as `buildIndividualSchedules`, but each carries every
 * class in the event with the ones they signed up for marked.
 */
export function buildFullIndividualSchedules(workshops: Workshop[], timeslots: TimeSlot[]): FullIndividualSchedule[] {
  const slotDisplayMap = new Map<string, string>(timeslots.map((ts) => [ts.periodKey, ts.displayName]));
  const classId = (periodKey: string, name: string, startDay: number, endDay: number) =>
    `${periodKey}\u0000${name}\u0000${startDay}\u0000${endDay}`;

  const catalog: AttendeeScheduleEntry[] = workshops.map((w) => ({
    periodKey: w.period.sheetName,
    periodDisplay: slotDisplayMap.get(w.period.sheetName) ?? w.period.displayName,
    workshopName: w.name,
    leader: w.leader,
    location: w.location || '(No Location)',
    startDay: w.duration.startDay,
    endDay: w.duration.endDay,
  }));

  return buildIndividualSchedules(workshops, timeslots).map((s) => {
    const chosen = new Set(s.entries.map((e) => classId(e.periodKey, e.workshopName, e.startDay, e.endDay)));
    return {
      fullName: s.fullName,
      email: s.email,
      age: s.age,
      entries: catalog.map((e) => ({
        ...e,
        selected: chosen.has(classId(e.periodKey, e.workshopName, e.startDay, e.endDay)),
      })),
    };
  });
}

function splitName(fullName: string): [string, string] {
  const parts = fullName.trim().split(' ');
  const last = parts.pop() ?? '';
  return [last, parts.join(' ')];
}

export function getUniquePeriods(workshops: Workshop[]): { sheetName: string; displayName: string }[] {
  const seen = new Set<string>();
  const result: { sheetName: string; displayName: string }[] = [];
  for (const w of workshops) {
    if (!seen.has(w.period.sheetName)) {
      seen.add(w.period.sheetName);
      result.push({ sheetName: w.period.sheetName, displayName: w.period.displayName });
    }
  }
  return result;
}
