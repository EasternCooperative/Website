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

const PORTRAIT = { width: PAGE_WIDTH, height: 792 };
const LANDSCAPE = { width: 792, height: 612 };
const PAGE_TOP = 44;
const PAGE_BOTTOM = 36;
/** A landscape grid reaches this far into each side margin, to give the room columns more width. */
const LANDSCAPE_BLEED = 24;
const TIME_COL = 58;
const DAYS_COL = 34;
const CELL_PAD_X = 3;
const CELL_PAD_Y = 3;
const CIRCLE_INSET_X = 9;
const CIRCLE_INSET_Y = 7.5;
const NAME_SIZE = 10;
const LEADER_SIZE = 8.5;
const LINE_HEIGHT = 1.17;
// Roboto averages a little under these fractions of the font size per character.
// Slightly generous on purpose: a circle a touch too big beats one cutting a word.
const REGULAR_CHAR_EM = 0.52;
const BOLD_CHAR_EM = 0.58;
/** Type and padding sizes to try, roomiest first, until the whole grid fits under the name. */
const FIT_SCALES = Array.from({ length: 19 }, (_, i) => 1 - i * 0.025);
/** Height reserved under the table for the legend line, and a cushion for estimate error. */
const LEGEND_HEIGHT = 22;
const FIT_CUSHION = 10;

interface GridMetrics {
  name: number;
  leader: number;
  time: number;
  small: number;
  header: number;
  band: number;
  padY: number;
  insetY: number;
}

const metricsFor = (scale: number): GridMetrics => ({
  name: NAME_SIZE * scale,
  leader: LEADER_SIZE * scale,
  time: 9.5 * scale,
  small: 8 * scale,
  header: 8.5 * scale,
  band: 10 * scale,
  padY: CELL_PAD_Y * scale,
  insetY: CIRCLE_INSET_Y * scale,
});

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

/** Small deterministic hash, so a class is circled the same way on every print. */
function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A pen-drawn loop around a `width` by `height` box, as points for a pdfmake polyline.
 * It is one stroke that overshoots its own start and crosses it, the way a quick
 * circle ends in a Y or X, from one side or the other, begun anywhere on the left or right, with a slight tilt and wobble. The same seed
 * always gives the same loop. The squarish exponent keeps the corners of a wide
 * block of text inside the line, and the loop is held inside the box so a stray
 * stroke never crosses into the next cell.
 */
export function handDrawnLoop(width: number, height: number, seed: number): Array<{ x: number; y: number }> {
  const random = seededRandom(seed);
  const cx = width / 2;
  const cy = height / 2;
  // Keeps the stroke (and the pen's overshoot) clear of the cell's rules on every side.
  const radiusX = width / 2 - 2.5;
  const radiusY = height / 2 - 3;
  const exponent = 4.2 + random() * 0.8;
  // Starts on the left or right edge, where there is room beside the text for the crossing, and
  // sweeps either way round, so neighboring loops are not all begun and finished in the same spot.
  const start = (random() < 0.65 ? 0 : Math.PI) + (random() - 0.5) * 1.4;
  const direction = random() < 0.5 ? 1 : -1;
  const overshoot = 0.8 + random() * 0.8;
  const tilt = (random() - 0.5) * 0.04;
  const phase = random() * Math.PI * 2;
  const lopsided = random() * Math.PI * 2;
  // The tail crosses the start from outside in, or from inside out. Either way it is clear of the text.
  const inward = random() < 0.55;
  const tailDepth = Math.max(0.07, Math.min(0.2, (3.8 + random() * 2.2) / radiusX));
  const tailCurve = 1.3 + random() * 0.9;
  const [from, to, tailTo] = inward ? [0.96, 1, 1 - tailDepth] : [1, 0.96, 1.02];
  const steps = 72;
  const points: Array<{ x: number; y: number }> = [];

  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const swept = u * (Math.PI * 2 + overshoot);
    const angle = start + direction * swept;
    const turns = swept / (Math.PI * 2);
    // The main loop drifts from `from` to `to`; the overshoot then heads for `tailTo`,
    // which is on the other side of where the stroke began, so the tail crosses it.
    const tail = (((turns - 1) * Math.PI * 2) / overshoot) ** tailCurve;
    const base = turns <= 1 ? from + (to - from) * turns : to + (tailTo - to) * tail;
    const reach = base * (1 + 0.012 * Math.sin(3 * angle + phase) + 0.022 * Math.cos(angle - lopsided));
    const c = Math.cos(angle);
    const sn = Math.sin(angle);
    const x = Math.sign(c) * Math.abs(c) ** (2 / exponent) * radiusX * reach;
    const y = Math.sign(sn) * Math.abs(sn) ** (2 / exponent) * radiusY * reach;
    const rx = x * Math.cos(tilt) - y * Math.sin(tilt);
    const ry = x * Math.sin(tilt) + y * Math.cos(tilt);
    points.push({
      x: Math.min(width, Math.max(0, cx + rx)),
      y: Math.min(height, Math.max(0, cy + ry)),
    });
  }
  return points;
}

const loopStroke = (points: Array<{ x: number; y: number }>, lineWidth: number) => ({
  type: 'polyline',
  points,
  closePath: false,
  lineWidth,
  lineColor: INK,
  lineCap: 'round',
  lineJoin: 'round',
});

/** One class in the grid, with a circle around it when it is one of the attendee's. */
function gridClassCell(
  item: GridCellItem,
  selected: boolean,
  colWidth: number,
  m: GridMetrics,
  extra: object = {}
): { node: object; height: number } {
  const textWidth = colWidth - 2 * CELL_PAD_X - 2 * CIRCLE_INSET_X;
  const textHeight =
    wrappedLines(item.name, m.name, textWidth, true) * m.name * LINE_HEIGHT +
    (item.leader ? wrappedLines(item.leader, m.leader, textWidth, false) * m.leader * LINE_HEIGHT : 0);
  const height = textHeight + 2 * m.insetY;
  const circleWidth = colWidth - 2 * CELL_PAD_X;

  const stack: object[] = [];
  if (selected) {
    const loop = handDrawnLoop(circleWidth, height, hashSeed(`${item.name}|${item.leader}`));
    stack.push({
      canvas: [loopStroke(loop, 1.75)],
      relativePosition: { x: 0, y: 0 },
    });
  }
  stack.push({
    stack: [
      { text: item.name, bold: true, fontSize: m.name, color: INK },
      ...(item.leader ? [{ text: item.leader, italics: true, fontSize: m.leader, color: TEXT_SECONDARY }] : []),
    ],
    alignment: 'center',
    margin: [CIRCLE_INSET_X, m.insetY, CIRCLE_INSET_X, m.insetY],
  });
  return { node: { stack, ...extra }, height };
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
  /** Estimated height of the whole table, rules and padding included. */
  height: number;
}

/** Width of the table, which is wider than the page's text area on a landscape page. */
const gridWidth = (grid: ScheduleGridModel) =>
  grid.landscape ? LANDSCAPE.width - 2 * MARGIN_X + 2 * LANDSCAPE_BLEED : PORTRAIT.width - 2 * MARGIN_X;

function buildGridTable(grid: ScheduleGridModel, chosen: Set<string>, m: GridMetrics): GridTable {
  const width = gridWidth(grid);
  const fixed = TIME_COL + (grid.splitDays ? DAYS_COL : 0);
  const roomWidth = (width - fixed) / Math.max(grid.locations.length, 1);
  const columns = 1 + (grid.splitDays ? 1 : 0) + grid.locations.length;
  // Average rule thickness, so the estimate counts the lines between rows.
  const RULE_ALLOWANCE = 0.75;
  const padded = (content: number) => content + 2 * m.padY + RULE_ALLOWANCE;

  const headerCell = (text: string) => ({
    text: text.toUpperCase(),
    bold: true,
    fontSize: m.header,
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
  let height = padded(m.header * LINE_HEIGHT);
  const bandStarts = new Set<number>();
  const daysCell = (range: string) => ({ text: `Days\n${range}`, fontSize: m.small, color: TEXT_SECONDARY });
  const daysHeight = 2 * m.small * LINE_HEIGHT;

  for (const row of grid.rows) {
    bandStarts.add(body.length);
    if (row.kind === 'break') {
      body.push([
        {
          text: row.timeText ? `${row.label}  ·  ${row.timeText}` : row.label,
          colSpan: columns,
          alignment: 'center',
          bold: true,
          fontSize: m.band,
          color: INK,
          fillColor: BREAK_FILL,
        },
        ...Array.from({ length: columns - 1 }, () => ({})),
      ]);
      height += padded(m.band * LINE_HEIGHT);
      continue;
    }

    const timeLines = row.startText
      ? row.endText
        ? 2
        : 1
      : wrappedLines(row.displayName, m.time, TIME_COL - 2 * CELL_PAD_X, true);
    const timeHeight = timeLines * m.time * LINE_HEIGHT;
    const timeCell = (extra: object = {}) =>
      row.startText
        ? {
            stack: [
              { text: row.endText ? `${row.startText} -` : row.startText, noWrap: true },
              ...(row.endText ? [{ text: row.endText, noWrap: true }] : []),
            ],
            bold: true,
            fontSize: m.time,
            color: INK,
            ...extra,
          }
        : { text: row.displayName, bold: true, fontSize: m.time, color: INK, ...extra };

    const build = (
      room: string,
      item: GridCellItem | undefined,
      startDay: number,
      endDay: number,
      extra: object = {}
    ) =>
      item
        ? gridClassCell(item, chosen.has(selectionKey(row.periodKey, room, startDay, endDay)), roomWidth, m, extra)
        : { node: { text: '', ...extra }, height: 0 };

    if (!grid.splitDays) {
      const built = row.cells.map((c) => build(c.location, c.fourDay, 1, 4));
      body.push([timeCell(), ...built.map((b) => b.node)]);
      height += padded(Math.max(timeHeight, ...built.map((b) => b.height)));
      continue;
    }

    // Two rows per period: days 1–2 and days 3–4. A whole-event class spans both.
    const upper: object[] = [];
    const lower: object[] = [];
    let upperTall = daysHeight;
    let lowerTall = daysHeight;
    let spanTall = timeHeight;
    for (const c of row.cells) {
      if (c.fourDay) {
        const whole = build(c.location, c.fourDay, 1, 4, { rowSpan: 2 });
        upper.push(whole.node);
        lower.push({});
        spanTall = Math.max(spanTall, whole.height);
      } else {
        const a = build(c.location, c.half12, 1, 2);
        const b = build(c.location, c.half34, 3, 4);
        upper.push(a.node);
        lower.push(b.node);
        upperTall = Math.max(upperTall, a.height);
        lowerTall = Math.max(lowerTall, b.height);
      }
    }
    body.push([timeCell({ rowSpan: 2 }), daysCell('1–2'), ...upper]);
    body.push([{}, daysCell('3–4'), ...lower]);
    // A spanning cell taller than the two rows together pushes the second one down.
    height += Math.max(padded(upperTall) + padded(lowerTall), padded(spanTall) + RULE_ALLOWANCE);
  }

  return { body, bandStarts, height };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function gridTableLayout(bandStarts: Set<number>, m: GridMetrics): any {
  const edge = (i: number, node: { table: { body: unknown[] } }) => i === 0 || i === node.table.body.length;
  return {
    paddingLeft: () => CELL_PAD_X,
    paddingRight: () => CELL_PAD_X,
    paddingTop: () => m.padY,
    paddingBottom: () => m.padY,
    hLineWidth: (i: number, node: { table: { body: unknown[] } }) => (edge(i, node) || bandStarts.has(i) ? 1 : 0.5),
    hLineColor: (i: number, node: { table: { body: unknown[] } }) => (edge(i, node) || bandStarts.has(i) ? INK : RULE),
    vLineWidth: (i: number, node: { table: { widths: unknown[] } }) =>
      i === 0 || i === node.table.widths.length ? 1 : 0.5,
    vLineColor: (i: number, node: { table: { widths: unknown[] } }) =>
      i === 0 || i === node.table.widths.length ? INK : RULE_LIGHT,
  };
}

const TABLE_TOP_MARGIN = 10;

/**
 * The grid and the type size it is set in. The name above the table and the legend
 * below it are fixed, so the table is what gives: sizes step down until the
 * estimated height fits the page. One plan serves every attendee so the sheets match.
 */
interface FullGridPlan {
  grid: ScheduleGridModel;
  metrics: GridMetrics;
}

function planFullGrid(first: FullIndividualSchedule, timeslots: TimeSlot[]): FullGridPlan {
  const grid = gridForEntries(first, timeslots);
  const page = grid.landscape ? LANDSCAPE : PORTRAIT;
  // Sized for the largest name; a shrunken long name only frees a little room.
  const eyebrowHeight = 9.5 * LINE_HEIGHT;
  const titleHeight = TITLE_SIZE * LINE_HEIGHT + 8;
  const ruleHeight = 2;
  const chrome = eyebrowHeight + titleHeight + ruleHeight + TABLE_TOP_MARGIN + LEGEND_HEIGHT + FIT_CUSHION;
  const available = page.height - PAGE_TOP - PAGE_BOTTOM - chrome;
  for (const scale of FIT_SCALES) {
    const metrics = metricsFor(scale);
    if (buildGridTable(grid, new Set(), metrics).height <= available) return { grid, metrics };
  }
  return { grid, metrics: metricsFor(FIT_SCALES[FIT_SCALES.length - 1]) };
}

interface FullPage {
  stack: object[];
  landscape: boolean;
}

function fullPage(s: FullIndividualSchedule, plan: FullGridPlan, eventLabel: string): FullPage {
  const { grid, metrics } = plan;
  const chosen = new Set(
    s.entries.filter((e) => e.selected).map((e) => selectionKey(e.periodKey, e.location, e.startDay, e.endDay))
  );
  const { body, bandStarts } = buildGridTable(grid, chosen, metrics);
  const width = gridWidth(grid);
  // pdfmake adds a cell's padding to its fixed width, so take it off to land on the page width.
  const widths = [
    TIME_COL,
    ...(grid.splitDays ? [DAYS_COL] : []),
    ...grid.locations.map(() => (width - TIME_COL - (grid.splitDays ? DAYS_COL : 0)) / grid.locations.length),
  ].map((w) => w - 2 * CELL_PAD_X);
  const bleed = grid.landscape ? LANDSCAPE_BLEED : 0;
  return {
    landscape: grid.landscape,
    // Everything sits in one block that backs out into the margins by `bleed` on each side.
    stack: [
      {
        stack: [
          ...pageHeader(eventLabel, s.fullName, undefined, width),
          {
            table: { headerRows: 1, widths, body },
            layout: gridTableLayout(bandStarts, metrics),
            margin: [0, TABLE_TOP_MARGIN, 0, 0],
          },
          {
            columns: [
              {
                canvas: [loopStroke(handDrawnLoop(26, 13, 7), 1.5)],
                width: 30,
              },
              { text: 'Circled classes are the ones you chose.', fontSize: 10, color: TEXT_SECONDARY },
            ],
            margin: [0, 8, 0, 0],
          },
        ],
        margin: [-bleed, 0, -bleed, 0],
      },
    ],
  };
}

export async function buildFullIndividualSchedulesDoc(
  schedules: FullIndividualSchedule[],
  timeslots: TimeSlot[],
  eventLabel: string
): Promise<object> {
  const plan = schedules.length > 0 ? planFullGrid(schedules[0], timeslots) : undefined;
  const content: object[] = schedules.map((s, idx) => {
    const page = fullPage(s, plan!, eventLabel);
    return { stack: page.stack, ...(idx > 0 ? { pageBreak: 'before' } : {}) };
  });

  return {
    pageSize: 'LETTER',
    pageOrientation: plan?.grid.landscape ? 'landscape' : 'portrait',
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
  const plan = fullSchedules.length > 0 ? planFullGrid(fullSchedules[0], timeslots) : undefined;

  for (const [idx, s] of schedules.entries()) {
    content.push({
      stack: await individualPageStack(s, timeslots, eventLabel),
      ...(idx > 0 ? { pageBreak: 'before', pageOrientation: 'portrait' } : {}),
    });
    // A wide schedule goes on a landscape page, so it is the one side that turns sideways.
    const page = fullPage(fullSchedules[idx], plan!, eventLabel);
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
