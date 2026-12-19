import pdfMake from 'pdfmake/build/pdfmake';
import pdfFonts from 'pdfmake/build/vfs_fonts';
import { formatTimeRange } from './timeUtils';
import type { TimeSlot, Workshop } from './models';
import type { RosterEntry, IndividualSchedule, AttendeeScheduleEntry, FullIndividualSchedule } from './scheduleBuilder';
import { compositeMap } from './mapCompositor';
import { buildMasterSchedule } from './scheduleBuilder';
import { buildScheduleGrid, type GridCellItem, type ScheduleGridModel } from './scheduleGrid';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(pdfMake as any).vfs = ((pdfFonts as any).pdfMake?.vfs ?? (pdfFonts as any).vfs) as Record<string, string>;

// The master schedule is no longer generated here — it is the printable HTML page
// at /events/<id>/schedule, rendered to a static PDF in CI (scripts/render-schedule-pdfs.mjs).
// This module keeps the attendee-specific outputs, which need pdfmake's per-page layout.

// ---------------------------------------------------------------------------
// Shared look
// ---------------------------------------------------------------------------
//
// These sheets are run off on whatever printer is at the venue, usually a
// black-and-white laser. So the palette is black and grays only, and nothing
// depends on a tint surviving: structure comes from rules, weight, and labels.
// The two fills are light enough to stay clean on a draft-mode printer.

const INK = '#000000';
const TEXT_SECONDARY = '#444444';
const TEXT_FAINT = '#767676';
const RULE = '#8c8c8c';
const RULE_LIGHT = '#bdbdbd';
const BAND_FILL = '#e4e4e4';
const BREAK_FILL = '#f1f1f1';

const PAGE_WIDTH = 612;
const MARGIN_X = 54;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;

const NO_LOCATION = '(No Location)';
const hasRoom = (location: string) => !!location && location !== NO_LOCATION;

/** "Days 1–2", or "Day 3" for a single day. */
function daysLabel(startDay: number, endDay: number): string {
  return startDay === endDay ? `Day ${startDay}` : `Days ${startDay}–${endDay}`;
}

/** Small letterspaced caps line used above each page title and for sub-row labels. */
function eyebrow(text: string, fontSize = 9.5): object {
  return { text: text.toUpperCase(), fontSize, bold: true, color: TEXT_SECONDARY, characterSpacing: 1 };
}

const TITLE_SIZE = 24;
const TITLE_MIN_SIZE = 15;
// Roboto Bold averages a little under 0.58em per character for names and titles.
const TITLE_CHAR_EM = 0.58;

/**
 * Shrinks a long title until it fits on one line. A wrapped attendee name costs a
 * whole line of height, which is enough to push the facility map off the page.
 */
function titleFontSize(title: string): number {
  const fits = Math.floor(CONTENT_WIDTH / (TITLE_CHAR_EM * Math.max(title.length, 1)));
  return Math.max(TITLE_MIN_SIZE, Math.min(TITLE_SIZE, fits));
}

function pageHeader(eventLabel: string, title: string, subtitle?: string, width = CONTENT_WIDTH): object[] {
  return [
    eyebrow(eventLabel),
    { text: title, fontSize: titleFontSize(title), bold: true, color: INK, margin: [0, 2, 0, subtitle ? 0 : 6] },
    ...(subtitle ? [{ text: subtitle, fontSize: 14, color: TEXT_SECONDARY, margin: [0, 1, 0, 6] }] : []),
    { canvas: [{ type: 'line', x1: 0, y1: 0, x2: width, y2: 0, lineWidth: 1.5, lineColor: INK }] },
  ];
}

function pageFooter(eventLabel: string) {
  return (currentPage: number, pageCount: number) => ({
    text: `${eventLabel}  |  Page ${currentPage} of ${pageCount}`,
    alignment: 'center',
    fontSize: 9,
    color: TEXT_SECONDARY,
    margin: [0, 12, 0, 0],
  });
}

// ---------------------------------------------------------------------------
// Workshop Rosters
// ---------------------------------------------------------------------------

function rosterNameFontSize(fullName: string, counter: number): number {
  const len = `${counter}. ${fullName}`.length + 4; // + the check box
  if (len > 45) return 10;
  if (len > 35) return 11;
  if (len > 28) return 12;
  return 14;
}

const CHECK_BOX = 13;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const rosterTableLayout: any = {
  paddingLeft: (i: number) => (i === 0 ? 0 : 5),
  paddingRight: () => 5,
  paddingTop: () => 8,
  paddingBottom: () => 8,
  // A hairline under every name keeps the eye on the right row when ticking boxes.
  hLineWidth: (i: number) => (i === 0 ? 0 : 0.5),
  hLineColor: () => RULE_LIGHT,
  vLineWidth: () => 0,
};

function rosterTable(items: Array<{ a: RosterEntry['attendees'][0]; counter: number }>): object {
  return {
    table: {
      widths: [CHECK_BOX + 2, 'auto', '*'],
      body: items.map(({ a, counter }) => {
        const fs = rosterNameFontSize(a.fullName, counter);
        // Text sits on a line box of ~1.17x its size; nudge the box down to the same optical centre.
        const boxOffset = Math.max(0, (fs * 1.17 - CHECK_BOX) / 2);
        return [
          {
            canvas: [{ type: 'rect', x: 0.5, y: 0.5, w: CHECK_BOX, h: CHECK_BOX, lineWidth: 1, lineColor: INK }],
            margin: [0, boxOffset, 0, 0],
          },
          { text: `${counter}.`, fontSize: fs, color: TEXT_SECONDARY, alignment: 'right' },
          { text: a.fullName, fontSize: fs, color: INK },
        ];
      }),
    },
    layout: rosterTableLayout,
  };
}

/** Period (with its clock time), room, day span, and head count in one filled band under the title. */
function rosterMetaBand(r: RosterEntry): object {
  const count = r.attendees.length;
  const isPartial = r.startDay != null && r.endDay != null && !(r.startDay === 1 && r.endDay === 4);
  const parts = [
    r.time ? `${r.period} (${r.time})` : r.period,
    ...(hasRoom(r.location) ? [r.location] : []),
    ...(isPartial ? [daysLabel(r.startDay!, r.endDay!)] : []),
    `${count} attendee${count !== 1 ? 's' : ''}`,
  ];
  return {
    table: {
      widths: ['*'],
      body: [[{ text: parts.join('   •   '), fontSize: 11.5, bold: true, color: INK, fillColor: BAND_FILL }]],
    },
    layout: {
      paddingLeft: () => 8,
      paddingRight: () => 8,
      paddingTop: () => 6,
      paddingBottom: () => 6,
      hLineWidth: () => 0,
      vLineWidth: () => 0,
    },
    margin: [0, 8, 0, 0],
  };
}

export function buildRostersDoc(rosters: RosterEntry[], eventLabel: string): object {
  const content: object[] = [];

  rosters.forEach((r, idx) => {
    let attendeeList: object;
    if (r.attendees.length === 0) {
      attendeeList = { text: 'No attendees', italics: true, color: TEXT_FAINT, margin: [0, 12, 0, 0] };
    } else {
      const indexed = r.attendees.map((a, i) => ({ a, counter: i + 1 }));
      const left = indexed.filter((_, i) => i % 2 === 0);
      const right = indexed.filter((_, i) => i % 2 === 1);
      attendeeList = {
        columns: right.length > 0 ? [rosterTable(left), rosterTable(right)] : [rosterTable(left)],
        columnGap: 24,
        margin: [0, 6, 0, 0],
      };
    }

    content.push({
      stack: [...pageHeader(eventLabel, r.workshopName, r.leader || undefined), rosterMetaBand(r), attendeeList],
      ...(idx > 0 ? { pageBreak: 'before' } : {}),
    });
  });

  return {
    pageSize: 'LETTER',
    pageMargins: [MARGIN_X, 54, MARGIN_X, 54],
    footer: pageFooter(eventLabel),
    content,
  };
}

/** `eventLabel` is the full name to print, year included (e.g. "Winter Adventure 2026"). */
export function downloadRosters(rosters: RosterEntry[], eventLabel: string): void {
  pdfMake
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .createPdf(buildRostersDoc(rosters, eventLabel) as any)
    .download(`${eventLabel}_Rosters.pdf`);
}

// ---------------------------------------------------------------------------
// Individual Schedules
// ---------------------------------------------------------------------------

type RowKind = 'header' | 'break' | 'class';

const STANDARD_HALVES: Array<[number, number]> = [
  [1, 2],
  [3, 4],
];
const isFullSpan = (e: AttendeeScheduleEntry) => e.startDay === 1 && e.endDay === 4;
const isStandardHalf = (e: AttendeeScheduleEntry) =>
  STANDARD_HALVES.some(([a, b]) => e.startDay === a && e.endDay === b);

function classCell(entry: AttendeeScheduleEntry | undefined, label?: string): object {
  const lines: object[] = [];
  if (label) lines.push(eyebrow(label, 8));
  if (entry) {
    lines.push({ text: entry.workshopName, bold: true, fontSize: 13, color: INK });
    if (entry.leader) lines.push({ text: entry.leader, fontSize: 10.5, italics: true, color: TEXT_SECONDARY });
  } else {
    lines.push({ text: 'Free', fontSize: 12, italics: true, color: TEXT_FAINT });
  }
  return { stack: lines };
}

function roomCell(entry: AttendeeScheduleEntry | undefined): object {
  return entry && hasRoom(entry.location)
    ? { text: entry.location, bold: true, fontSize: 12, color: INK }
    : { text: '' };
}

/**
 * One attendee's table. Returns the pdfmake body plus what each row is, so the
 * layout can pad class rows and break rows differently.
 */
function buildScheduleTable(
  s: IndividualSchedule,
  timeslots: TimeSlot[]
): { body: object[][]; kinds: RowKind[]; hasSplit: boolean } {
  const entryMap = new Map<string, AttendeeScheduleEntry[]>();
  for (const entry of s.entries) {
    const existing = entryMap.get(entry.periodKey) ?? [];
    existing.push(entry);
    entryMap.set(entry.periodKey, existing);
  }

  const headerCell = (text: string) => ({
    text: text.toUpperCase(),
    bold: true,
    fontSize: 9,
    color: INK,
    characterSpacing: 0.8,
    fillColor: BAND_FILL,
  });
  const body: object[][] = [[headerCell('Time'), headerCell('Class'), headerCell('Room')]];
  const kinds: RowKind[] = ['header'];
  let hasSplit = false;

  for (const ts of timeslots) {
    const entries = [...(entryMap.get(ts.periodKey) ?? [])].sort((a, b) => a.startDay - b.startDay);
    const timeStr = formatTimeRange(ts.startTime, ts.endTime);
    // A time range must never wrap ("10:50 AM - 12:30" / "PM"); a label fallback may.
    const timeCell = (extra: object = {}) => ({
      text: timeStr || ts.displayName,
      fontSize: 11,
      bold: true,
      color: INK,
      noWrap: !!timeStr,
      ...extra,
    });

    if (entries.length > 0 && entries.every(isFullSpan)) {
      // The usual case: one class for the whole event.
      entries.forEach((entry, i) => {
        body.push([i === 0 ? timeCell({ rowSpan: entries.length }) : {}, classCell(entry), roomCell(entry)]);
        kinds.push('class');
      });
    } else if (entries.length > 0) {
      // Part-event classes. Label every sub-row with its days, and when the
      // attendee has only one half, say the other half is free: a lone
      // "Days 1–2" class otherwise reads as running all four days.
      hasSplit = true;
      const subRows: Array<{ label: string; entry?: AttendeeScheduleEntry }> = entries.every(isStandardHalf)
        ? STANDARD_HALVES.map(([a, b]) => ({
            label: daysLabel(a, b),
            entry: entries.find((e) => e.startDay === a && e.endDay === b),
          }))
        : entries.map((entry) => ({ label: daysLabel(entry.startDay, entry.endDay), entry }));

      subRows.forEach(({ label, entry }, i) => {
        body.push([i === 0 ? timeCell({ rowSpan: subRows.length }) : {}, classCell(entry, label), roomCell(entry)]);
        kinds.push('class');
      });
    } else if (ts.isCustom) {
      const isMeal = /breakfast|lunch|dinner/i.test(ts.periodKey);
      const cell = { fontSize: 11, color: TEXT_SECONDARY, fillColor: BREAK_FILL };
      body.push([
        timeCell({ bold: false, color: TEXT_SECONDARY, fillColor: BREAK_FILL }),
        { text: ts.displayName, bold: true, ...cell },
        { text: isMeal ? 'Dining Hall' : '', ...cell },
      ]);
      kinds.push('break');
    } else {
      body.push([timeCell(), classCell(undefined), roomCell(undefined)]);
      kinds.push('class');
    }
  }

  return { body, kinds, hasSplit };
}

// How tightly a schedule has to be set so the facility map stays on its page.
// Sub-rows for split periods add up to three rows over the usual layout: one or
// two are absorbed by tighter class rows, and a fully split schedule also trims
// the break rows and the map.
type Density = 'roomy' | 'tight' | 'tightest';
const MAX_ROOMY_CLASS_ROWS = 5;

function scheduleDensity(kinds: RowKind[], hasSplit: boolean): Density {
  if (!hasSplit) return 'roomy';
  return kinds.filter((k) => k === 'class').length > MAX_ROOMY_CLASS_ROWS ? 'tightest' : 'tight';
}

const CLASS_ROW_PAD: Record<Density, number> = { roomy: 8, tight: 4, tightest: 3 };
const BREAK_ROW_PAD: Record<Density, number> = { roomy: 4, tight: 4, tightest: 3 };
const MAP_WIDTH: Record<Density, number> = { roomy: CONTENT_WIDTH, tight: CONTENT_WIDTH, tightest: 450 };

// Called with no row index (e.g. from a test) the padding reports the class-row value.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function scheduleTableLayout(kinds: RowKind[], density: Density): any {
  const pad = (i?: number) => {
    const kind = i == null ? 'class' : kinds[i];
    return kind === 'class' ? CLASS_ROW_PAD[density] : BREAK_ROW_PAD[density];
  };
  return {
    paddingLeft: () => 8,
    paddingRight: () => 8,
    paddingTop: pad,
    paddingBottom: pad,
    hLineWidth: (i: number, node: { table: { body: unknown[] } }) =>
      i === 0 || i === node.table.body.length ? 1 : 0.5,
    hLineColor: (i: number, node: { table: { body: unknown[] } }) =>
      i === 0 || i === node.table.body.length ? INK : RULE,
    vLineWidth: (i: number, node: { table: { widths: unknown[] } }) =>
      i === 0 || i === node.table.widths.length ? 1 : 0.5,
    vLineColor: (i: number, node: { table: { widths: unknown[] } }) =>
      i === 0 || i === node.table.widths.length ? INK : RULE_LIGHT,
  };
}

async function individualPageStack(
  s: IndividualSchedule,
  timeslots: TimeSlot[],
  eventLabel: string
): Promise<object[]> {
  const { body, kinds, hasSplit } = buildScheduleTable(s, timeslots);
  const density = scheduleDensity(kinds, hasSplit);

  // Collect unique locations for this attendee (exclude placeholder)
  const locations = Array.from(new Set(s.entries.map((e) => e.location).filter(hasRoom)));
  const mapSvg = await compositeMap(locations);

  return [
    ...pageHeader(eventLabel, s.fullName),
    {
      table: { headerRows: 1, widths: ['auto', '*', 'auto'], body },
      layout: scheduleTableLayout(kinds, density),
      margin: [0, 10, 0, 0],
    },
    {
      svg: mapSvg,
      width: MAP_WIDTH[density],
      alignment: 'center',
      margin: [0, 8, 0, 0],
    },
    // Legend: every evacuation-style map explains its symbols. Only shown when rooms are highlighted.
    ...(locations.length > 0
      ? [
          {
            columns: [
              { canvas: [{ type: 'rect', x: 0, y: 1, w: 11, h: 11, color: '#222222' }], width: 17 },
              { text: 'Rooms where your classes meet', fontSize: 10, color: TEXT_SECONDARY },
            ],
            margin: [0, 2, 0, 0],
          },
        ]
      : []),
  ];
}

export async function buildIndividualSchedulesDoc(
  schedules: IndividualSchedule[],
  timeslots: TimeSlot[],
  eventLabel: string
): Promise<object> {
  const content: object[] = [];

  for (const [idx, s] of schedules.entries()) {
    content.push({
      stack: await individualPageStack(s, timeslots, eventLabel),
      ...(idx > 0 ? { pageBreak: 'before' } : {}),
    });
  }

  return {
    pageSize: 'LETTER',
    pageMargins: [MARGIN_X, 44, MARGIN_X, 36],
    footer: pageFooter(eventLabel),
    content,
  };
}

/** `eventLabel` is the full name to print, year included (e.g. "Winter Adventure 2026"). */
export async function downloadIndividualSchedules(
  schedules: IndividualSchedule[],
  timeslots: TimeSlot[],
  eventLabel: string
): Promise<void> {
  const doc = await buildIndividualSchedulesDoc(schedules, timeslots, eventLabel);
  pdfMake
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .createPdf(doc as any)
    .download(`${eventLabel}_IndividualSchedules.pdf`);
}

// ---------------------------------------------------------------------------
// Individual Schedules, all classes
// ---------------------------------------------------------------------------
//
// The alternative to the sheet above, laid out like the master schedule: rooms
// across, class periods down, and a Days column when some class runs only half
// the event. The attendee's own classes are circled, which reads on a
// black-and-white printer. Pages go landscape when the master schedule does.

const PORTRAIT_WIDTH = PAGE_WIDTH;
const LANDSCAPE_WIDTH = 792;
const TIME_COL = 58;
const DAYS_COL = 34;
const CELL_PAD_X = 3;
const CELL_PAD_Y = 3;
const CIRCLE_INSET_X = 6;
const CIRCLE_INSET_Y = 5;
const NAME_SIZE = 10;
const LEADER_SIZE = 8.5;
const LINE_HEIGHT = 1.17;
// Roboto averages a little under these fractions of the font size per character.
// Slightly generous on purpose: a circle a touch too big beats one cutting a word.
const REGULAR_CHAR_EM = 0.52;
const BOLD_CHAR_EM = 0.58;

/** How many lines `text` takes when word-wrapped into `width` points. */
function wrappedLines(text: string, fontSize: number, width: number, bold: boolean): number {
  const charWidth = fontSize * (bold ? BOLD_CHAR_EM : REGULAR_CHAR_EM);
  const maxChars = Math.max(1, Math.floor(width / charWidth));
  let lines = 1;
  let used = 0;
  // Places a word at the start of a line, spilling over extra lines when it alone is too long.
  const startLine = (len: number) => {
    lines += Math.ceil(len / maxChars) - 1;
    used = len % maxChars || Math.min(len, maxChars);
  };
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (used === 0) {
      startLine(word.length);
    } else if (used + 1 + word.length <= maxChars) {
      used += 1 + word.length;
    } else {
      lines += 1;
      startLine(word.length);
    }
  }
  return lines;
}

/** One class in the grid, with a circle around it when it is one of the attendee's. */
function gridClassCell(item: GridCellItem, selected: boolean, colWidth: number, extra: object = {}): object {
  const textWidth = colWidth - 2 * CELL_PAD_X - 2 * CIRCLE_INSET_X;
  const textHeight =
    wrappedLines(item.name, NAME_SIZE, textWidth, true) * NAME_SIZE * LINE_HEIGHT +
    (item.leader ? wrappedLines(item.leader, LEADER_SIZE, textWidth, false) * LEADER_SIZE * LINE_HEIGHT : 0);
  const circleHeight = textHeight + 2 * CIRCLE_INSET_Y;
  const circleWidth = colWidth - 2 * CELL_PAD_X;

  const stack: object[] = [];
  if (selected) {
    stack.push({
      canvas: [
        {
          type: 'rect',
          x: 1,
          y: 1,
          w: circleWidth - 2,
          h: circleHeight - 2,
          r: Math.min((circleHeight - 2) / 2, 11),
          lineWidth: 1.75,
          lineColor: INK,
        },
      ],
      relativePosition: { x: 0, y: 0 },
    });
  }
  stack.push({
    stack: [
      { text: item.name, bold: true, fontSize: NAME_SIZE, color: INK },
      ...(item.leader ? [{ text: item.leader, italics: true, fontSize: LEADER_SIZE, color: TEXT_SECONDARY }] : []),
    ],
    alignment: 'center',
    margin: [CIRCLE_INSET_X, CIRCLE_INSET_Y, CIRCLE_INSET_X, CIRCLE_INSET_Y],
  });
  return { stack, ...extra };
}

/** The grid is the same for everyone, so it is rebuilt from any one attendee's class list. */
function gridForEntries(s: FullIndividualSchedule, timeslots: TimeSlot[]): ScheduleGridModel {
  const workshops: Workshop[] = s.entries
    .filter((e) => hasRoom(e.location))
    .map((e) => ({
      name: e.workshopName,
      leader: e.leader,
      location: e.location,
      period: { sheetName: e.periodKey, displayName: e.periodDisplay },
      duration: { startDay: e.startDay, endDay: e.endDay },
      selections: [],
    }));
  return buildScheduleGrid(buildMasterSchedule(workshops, timeslots));
}

const selectionKey = (periodKey: string, location: string, startDay: number, endDay: number) =>
  `${periodKey}\u0000${location}\u0000${startDay}\u0000${endDay}`;

interface GridTable {
  body: object[][];
  /** Row indexes that start a class period or a break band; they get a heavier rule above. */
  bandStarts: Set<number>;
  width: number;
}

function buildGridTable(grid: ScheduleGridModel, chosen: Set<string>): GridTable {
  const pageWidth = grid.landscape ? LANDSCAPE_WIDTH : PORTRAIT_WIDTH;
  const width = pageWidth - 2 * MARGIN_X;
  const fixed = TIME_COL + (grid.splitDays ? DAYS_COL : 0);
  const roomWidth = (width - fixed) / Math.max(grid.locations.length, 1);
  const columns = 1 + (grid.splitDays ? 1 : 0) + grid.locations.length;

  const headerCell = (text: string) => ({
    text: text.toUpperCase(),
    bold: true,
    fontSize: 8.5,
    color: INK,
    characterSpacing: 0.6,
    fillColor: BAND_FILL,
  });
  const body: object[][] = [
    [
      headerCell('Time'),
      ...(grid.splitDays ? [headerCell('Days')] : []),
      ...grid.locations.map((loc) => headerCell(loc)),
    ],
  ];
  const bandStarts = new Set<number>();
  const empty = { text: '' };
  const daysCell = (range: string) => ({ text: `Days\n${range}`, fontSize: 8, color: TEXT_SECONDARY });

  for (const row of grid.rows) {
    bandStarts.add(body.length);
    if (row.kind === 'break') {
      body.push([
        {
          text: row.timeText ? `${row.label}  ·  ${row.timeText}` : row.label,
          colSpan: columns,
          alignment: 'center',
          bold: true,
          fontSize: 10,
          color: INK,
          fillColor: BREAK_FILL,
        },
        ...Array.from({ length: columns - 1 }, () => ({})),
      ]);
      continue;
    }

    const timeCell = (extra: object = {}) =>
      row.startText
        ? {
            stack: [
              { text: row.endText ? `${row.startText} -` : row.startText, noWrap: true },
              ...(row.endText ? [{ text: row.endText, noWrap: true }] : []),
            ],
            bold: true,
            fontSize: 9.5,
            color: INK,
            ...extra,
          }
        : { text: row.displayName, bold: true, fontSize: 9.5, color: INK, ...extra };
    const classCell = (item: GridCellItem | undefined, startDay: number, endDay: number, extra: object = {}) =>
      item
        ? gridClassCell(item, chosen.has(selectionKey(row.periodKey, cellLocation, startDay, endDay)), roomWidth, extra)
        : { text: '', ...extra };
    let cellLocation = '';

    if (!grid.splitDays) {
      body.push([
        timeCell(),
        ...row.cells.map((c) => {
          cellLocation = c.location;
          return classCell(c.fourDay, 1, 4);
        }),
      ]);
    } else {
      body.push([
        timeCell({ rowSpan: 2 }),
        daysCell('1–2'),
        ...row.cells.map((c) => {
          cellLocation = c.location;
          return c.fourDay ? classCell(c.fourDay, 1, 4, { rowSpan: 2 }) : classCell(c.half12, 1, 2);
        }),
      ]);
      body.push([
        empty,
        daysCell('3–4'),
        ...row.cells.map((c) => {
          cellLocation = c.location;
          return c.fourDay ? empty : classCell(c.half34, 3, 4);
        }),
      ]);
    }
  }

  return { body, bandStarts, width };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function gridTableLayout(bandStarts: Set<number>): any {
  const edge = (i: number, node: { table: { body: unknown[] } }) => i === 0 || i === node.table.body.length;
  return {
    paddingLeft: () => CELL_PAD_X,
    paddingRight: () => CELL_PAD_X,
    paddingTop: () => CELL_PAD_Y,
    paddingBottom: () => CELL_PAD_Y,
    hLineWidth: (i: number, node: { table: { body: unknown[] } }) => (edge(i, node) || bandStarts.has(i) ? 1 : 0.5),
    hLineColor: (i: number, node: { table: { body: unknown[] } }) => (edge(i, node) || bandStarts.has(i) ? INK : RULE),
    vLineWidth: (i: number, node: { table: { widths: unknown[] } }) =>
      i === 0 || i === node.table.widths.length ? 1 : 0.5,
    vLineColor: (i: number, node: { table: { widths: unknown[] } }) =>
      i === 0 || i === node.table.widths.length ? INK : RULE_LIGHT,
  };
}

interface FullPage {
  stack: object[];
  landscape: boolean;
}

function fullPage(s: FullIndividualSchedule, grid: ScheduleGridModel, eventLabel: string): FullPage {
  const chosen = new Set(
    s.entries.filter((e) => e.selected).map((e) => selectionKey(e.periodKey, e.location, e.startDay, e.endDay))
  );
  const { body, bandStarts, width } = buildGridTable(grid, chosen);
  // pdfmake adds a cell's padding to its fixed width, so take it off to land on the page width.
  const widths = [
    TIME_COL,
    ...(grid.splitDays ? [DAYS_COL] : []),
    ...grid.locations.map(() => (width - TIME_COL - (grid.splitDays ? DAYS_COL : 0)) / grid.locations.length),
  ].map((w) => w - 2 * CELL_PAD_X);
  return {
    landscape: grid.landscape,
    stack: [
      ...pageHeader(eventLabel, s.fullName, undefined, width),
      {
        table: { headerRows: 1, widths, body },
        layout: gridTableLayout(bandStarts),
        margin: [0, 10, 0, 0],
      },
      {
        columns: [
          {
            canvas: [{ type: 'rect', x: 1, y: 1, w: 22, h: 11, r: 5.5, lineWidth: 1.75, lineColor: INK }],
            width: 30,
          },
          { text: 'Circled classes are yours.', fontSize: 10, color: TEXT_SECONDARY },
        ],
        margin: [0, 8, 0, 0],
      },
    ],
  };
}

export async function buildFullIndividualSchedulesDoc(
  schedules: FullIndividualSchedule[],
  timeslots: TimeSlot[],
  eventLabel: string
): Promise<object> {
  const grid = schedules.length > 0 ? gridForEntries(schedules[0], timeslots) : undefined;
  const content: object[] = schedules.map((s, idx) => {
    const page = fullPage(s, grid!, eventLabel);
    return { stack: page.stack, ...(idx > 0 ? { pageBreak: 'before' } : {}) };
  });

  return {
    pageSize: 'LETTER',
    pageOrientation: grid?.landscape ? 'landscape' : 'portrait',
    pageMargins: [MARGIN_X, 44, MARGIN_X, 36],
    footer: pageFooter(eventLabel),
    content,
  };
}

export async function downloadFullIndividualSchedules(
  schedules: FullIndividualSchedule[],
  timeslots: TimeSlot[],
  eventLabel: string
): Promise<void> {
  const doc = await buildFullIndividualSchedulesDoc(schedules, timeslots, eventLabel);
  pdfMake
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .createPdf(doc as any)
    .download(`${eventLabel}_IndividualSchedules_AllClasses.pdf`);
}

// ---------------------------------------------------------------------------
// Individual Schedules, interleaved for double-sided printing
// ---------------------------------------------------------------------------

/**
 * Each attendee's standard sheet followed by their all-classes sheet, so a
 * double-sided print puts both on one piece of paper (map side first). This
 * relies on every sheet being exactly one page; a sheet that spilled onto a
 * second page would shift every later attendee onto the wrong side.
 *
 * `schedules` and `fullSchedules` must list the same attendees in the same order,
 * as `buildIndividualSchedules` and `buildFullIndividualSchedules` do.
 */
export async function buildInterleavedSchedulesDoc(
  schedules: IndividualSchedule[],
  fullSchedules: FullIndividualSchedule[],
  timeslots: TimeSlot[],
  eventLabel: string
): Promise<object> {
  const content: object[] = [];
  const grid = fullSchedules.length > 0 ? gridForEntries(fullSchedules[0], timeslots) : undefined;

  for (const [idx, s] of schedules.entries()) {
    content.push({
      stack: await individualPageStack(s, timeslots, eventLabel),
      ...(idx > 0 ? { pageBreak: 'before', pageOrientation: 'portrait' } : {}),
    });
    // A wide schedule goes on a landscape page, so it is the one side that turns sideways.
    const page = fullPage(fullSchedules[idx], grid!, eventLabel);
    content.push({
      stack: page.stack,
      pageBreak: 'before',
      pageOrientation: page.landscape ? 'landscape' : 'portrait',
    });
  }

  return {
    pageSize: 'LETTER',
    pageMargins: [MARGIN_X, 44, MARGIN_X, 36],
    // Page numbers would count both sides and read as "Page 3 of 200" for the second person.
    footer: () => ({
      text: eventLabel,
      alignment: 'center',
      fontSize: 9,
      color: TEXT_SECONDARY,
      margin: [0, 12, 0, 0],
    }),
    content,
  };
}

export async function downloadInterleavedSchedules(
  schedules: IndividualSchedule[],
  fullSchedules: FullIndividualSchedule[],
  timeslots: TimeSlot[],
  eventLabel: string
): Promise<void> {
  const doc = await buildInterleavedSchedulesDoc(schedules, fullSchedules, timeslots, eventLabel);
  pdfMake
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .createPdf(doc as any)
    .download(`${eventLabel}_IndividualSchedules_DoubleSided.pdf`);
}
