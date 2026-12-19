import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockCreatePdf, mockDownload, mockCompositeMap } = vi.hoisted(() => {
  const mockDownload = vi.fn();
  const mockCreatePdf = vi.fn().mockReturnValue({ download: mockDownload });
  const mockCompositeMap = vi.fn().mockResolvedValue('<svg>MOCK</svg>');
  return { mockCreatePdf, mockDownload, mockCompositeMap };
});

vi.mock('pdfmake/build/pdfmake', () => ({
  default: { vfs: {}, createPdf: mockCreatePdf },
}));

vi.mock('pdfmake/build/vfs_fonts', () => ({
  default: { pdfMake: { vfs: {} } },
}));

vi.mock('~/components/schedule/mapCompositor', () => ({
  compositeMap: mockCompositeMap,
}));

import {
  downloadRosters,
  downloadIndividualSchedules,
  buildRostersDoc,
  buildIndividualSchedulesDoc,
  buildFullIndividualSchedulesDoc,
  downloadFullIndividualSchedules,
  buildInterleavedSchedulesDoc,
  downloadInterleavedSchedules,
  handDrawnLoop,
} from '~/components/schedule/printRenderer';
import type { RosterEntry, IndividualSchedule, FullIndividualSchedule } from '~/components/schedule/scheduleBuilder';
import type { TimeSlot } from '~/components/schedule/models';

const timeslots: TimeSlot[] = [
  { periodKey: 'MorningFirstPeriod', displayName: 'Morning First Period', startTime: '09:00', endTime: '10:40' },
  { periodKey: 'custom-lunch', displayName: 'Lunch', startTime: '12:45', endTime: '13:30', isCustom: true },
  { periodKey: 'custom-free-time', displayName: 'Free Time', startTime: '13:30', endTime: '15:45', isCustom: true },
  { periodKey: 'AfternoonPeriod', displayName: 'Afternoon Period', startTime: '15:45', endTime: '17:45' },
  { periodKey: 'custom-dinner', displayName: 'Dinner', startTime: '18:00', endTime: '19:00', isCustom: true },
];

describe('downloadRosters', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreatePdf.mockReturnValue({ download: mockDownload });
  });

  const rosters: RosterEntry[] = [
    {
      workshopName: 'Woodworking',
      leader: 'John Smith',
      location: 'Chapel A',
      period: 'Morning First Period',
      attendees: [
        { fullName: 'Ali', age: '25' },
        { fullName: 'Christopher Alexander Williamson-Thompson Jr', age: '30' },
        { fullName: 'Alexander Williamson', age: '28' },
        { fullName: 'Christopher Alexander', age: '22' },
      ],
    },
  ];

  it('calls createPdf and download', () => {
    downloadRosters(rosters, 'Winter Adventure');
    expect(mockCreatePdf).toHaveBeenCalledOnce();
    expect(mockDownload).toHaveBeenCalledOnce();
  });

  it('handles a roster with no attendees', () => {
    const emptyRoster: RosterEntry[] = [
      { workshopName: 'Empty Workshop', leader: '', location: 'Library', period: 'Afternoon Period', attendees: [] },
    ];
    downloadRosters(emptyRoster, 'Winter Adventure');
    expect(mockCreatePdf).toHaveBeenCalledOnce();
  });

  it('handles a roster with a single attendee (no right column)', () => {
    const singleAttendee: RosterEntry[] = [
      {
        workshopName: 'Solo Workshop',
        leader: 'Jane',
        location: 'Martin Room',
        period: 'Morning First Period',
        attendees: [{ fullName: 'Alice Johnson', age: '25' }],
      },
    ];
    downloadRosters(singleAttendee, 'Winter Adventure');
    expect(mockCreatePdf).toHaveBeenCalledOnce();
  });

  it('handles multiple rosters (adds pageBreak after first)', () => {
    const multiRosters: RosterEntry[] = [
      ...rosters,
      {
        workshopName: 'Pottery',
        leader: 'Jane Doe',
        location: 'Library',
        period: 'Afternoon Period',
        attendees: [{ fullName: 'Carol Davis', age: '28' }],
      },
    ];
    downloadRosters(multiRosters, 'Winter Adventure');
    expect(mockCreatePdf).toHaveBeenCalledOnce();
  });

  it('handles a roster entry without a leader', () => {
    const noLeader: RosterEntry[] = [
      {
        workshopName: 'Open Workshop',
        leader: '',
        location: 'Elm Room',
        period: 'Morning First Period',
        attendees: [{ fullName: 'Alice Johnson', age: '' }],
      },
    ];
    downloadRosters(noLeader, 'Winter Adventure');
    expect(mockCreatePdf).toHaveBeenCalledOnce();
  });

  it('shows the class time next to the period name when one is set', () => {
    downloadRosters([{ ...rosters[0], time: '9:15 AM - 10:45 AM' }, rosters[0]], 'Winter Adventure');
    const doc = JSON.stringify(mockCreatePdf.mock.calls[0][0]);
    expect(doc).toContain('Morning First Period (9:15 AM - 10:45 AM)   •   Chapel A');
    // Without a time the header keeps the period name alone.
    expect(doc).toContain('Morning First Period   •   Chapel A');
  });
});

describe('downloadIndividualSchedules', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreatePdf.mockReturnValue({ download: mockDownload });
  });

  it('calls createPdf, download, and compositeMap', async () => {
    const schedules: IndividualSchedule[] = [
      {
        fullName: 'Alice Johnson',
        email: 'alice@example.com',
        age: '25',
        entries: [
          {
            periodKey: 'MorningFirstPeriod',
            periodDisplay: 'Morning First Period',
            workshopName: 'Woodworking',
            leader: 'John Smith',
            location: 'Chapel A',
            startDay: 1,
            endDay: 4,
          },
        ],
      },
    ];
    await downloadIndividualSchedules(schedules, timeslots, 'Winter Adventure');
    expect(mockCreatePdf).toHaveBeenCalledOnce();
    expect(mockDownload).toHaveBeenCalledOnce();
    expect(mockCompositeMap).toHaveBeenCalledOnce();
  });

  it('adds a legend under the map only when rooms are highlighted', async () => {
    const entry = {
      periodKey: 'MorningFirstPeriod',
      periodDisplay: 'Morning First Period',
      workshopName: 'Woodworking',
      leader: '',
      startDay: 1,
      endDay: 4,
    };
    const schedules: IndividualSchedule[] = [
      { fullName: 'With Rooms', email: '', age: '', entries: [{ ...entry, location: 'Chapel A' }] },
      { fullName: 'No Rooms', email: '', age: '', entries: [{ ...entry, location: '(No Location)' }] },
    ];
    await downloadIndividualSchedules(schedules, timeslots, 'Winter Adventure');
    const doc = mockCreatePdf.mock.calls[0][0];
    const hasLegend = (i: number) => doc.content[i].stack.some((n: { columns?: unknown }) => n.columns);
    expect(hasLegend(0)).toBe(true);
    expect(hasLegend(1)).toBe(false);
    expect(doc.content[0].stack.some((n: { svg?: string }) => n.svg === '<svg>MOCK</svg>')).toBe(true);
  });

  it('renders Free rows for regular timeslots with no entry', async () => {
    const schedules: IndividualSchedule[] = [{ fullName: 'Alice Johnson', email: '', age: '', entries: [] }];
    await downloadIndividualSchedules(schedules, timeslots, 'Winter Adventure');
    expect(mockCreatePdf).toHaveBeenCalledOnce();
  });

  it('renders meal rows and non-meal custom rows', async () => {
    const schedules: IndividualSchedule[] = [{ fullName: 'Alice Johnson', email: '', age: '', entries: [] }];
    const slotsWithVariety: TimeSlot[] = [
      { periodKey: 'custom-breakfast', displayName: 'Breakfast', startTime: '08:00', endTime: '09:00', isCustom: true },
      { periodKey: 'custom-free-time', displayName: 'Free Time', startTime: '13:30', endTime: '15:45', isCustom: true },
    ];
    await downloadIndividualSchedules(schedules, slotsWithVariety, 'Winter Adventure');
    expect(mockCreatePdf).toHaveBeenCalledOnce();
  });

  it('uses tighter row padding for split-period schedules so the map stays on the page', async () => {
    const entry = (startDay: number, endDay: number) => ({
      periodKey: 'MorningFirstPeriod',
      periodDisplay: 'Morning First Period',
      workshopName: 'Woodworking',
      leader: 'John Smith',
      location: 'Chapel A',
      startDay,
      endDay,
    });
    const schedules: IndividualSchedule[] = [
      { fullName: 'Whole Week', email: '', age: '', entries: [entry(1, 4)] },
      { fullName: 'Split Week', email: '', age: '', entries: [entry(1, 2), entry(3, 4)] },
    ];
    await downloadIndividualSchedules(schedules, timeslots, 'Winter Adventure');
    const doc = mockCreatePdf.mock.calls[0][0];
    const padding = (i: number) => doc.content[i].stack.find((n: { table?: object }) => n.table).layout.paddingTop();
    expect(padding(1)).toBeLessThan(padding(0));
  });

  it('renders split-day workshop entries (days 1-2 and 3-4 in same period)', async () => {
    const schedules: IndividualSchedule[] = [
      {
        fullName: 'Bob Williams',
        email: '',
        age: '',
        entries: [
          {
            periodKey: 'MorningFirstPeriod',
            periodDisplay: 'Morning First Period',
            workshopName: 'Woodworking',
            leader: 'John Smith',
            location: 'Chapel A',
            startDay: 1,
            endDay: 2,
          },
          {
            periodKey: 'MorningFirstPeriod',
            periodDisplay: 'Morning First Period',
            workshopName: 'Pottery',
            leader: 'Jane Doe',
            location: 'Library',
            startDay: 3,
            endDay: 4,
          },
        ],
      },
    ];
    await downloadIndividualSchedules(schedules, timeslots, 'Winter Adventure');
    expect(mockCreatePdf).toHaveBeenCalledOnce();
  });

  it('renders entry with no-location placeholder without appending location', async () => {
    const schedules: IndividualSchedule[] = [
      {
        fullName: 'Carol Davis',
        email: '',
        age: '',
        entries: [
          {
            periodKey: 'MorningFirstPeriod',
            periodDisplay: 'Morning First Period',
            workshopName: 'Yoga',
            leader: '',
            location: '(No Location)',
            startDay: 1,
            endDay: 4,
          },
        ],
      },
    ];
    await downloadIndividualSchedules(schedules, timeslots, 'Winter Adventure');
    expect(mockCreatePdf).toHaveBeenCalledOnce();
  });

  it('handles multiple attendees (pageBreak on non-first pages)', async () => {
    const schedules: IndividualSchedule[] = [
      {
        fullName: 'Alice Johnson',
        email: '',
        age: '',
        entries: [
          {
            periodKey: 'MorningFirstPeriod',
            periodDisplay: 'Morning First Period',
            workshopName: 'Woodworking',
            leader: '',
            location: 'Chapel A',
            startDay: 1,
            endDay: 4,
          },
        ],
      },
      {
        fullName: 'Bob Williams',
        email: '',
        age: '',
        entries: [],
      },
    ];
    await downloadIndividualSchedules(schedules, timeslots, 'Winter Adventure');
    expect(mockCreatePdf).toHaveBeenCalledOnce();
    expect(mockCompositeMap).toHaveBeenCalledTimes(2);
  });

  it('renders entry with a leader on a separate line', async () => {
    const schedules: IndividualSchedule[] = [
      {
        fullName: 'Alice Johnson',
        email: '',
        age: '',
        entries: [
          {
            periodKey: 'AfternoonPeriod',
            periodDisplay: 'Afternoon Period',
            workshopName: 'Painting',
            leader: 'Bob Artist',
            location: 'Library',
            startDay: 1,
            endDay: 4,
          },
        ],
      },
    ];
    await downloadIndividualSchedules(schedules, timeslots, 'Winter Adventure');
    expect(mockCreatePdf).toHaveBeenCalledOnce();
  });
});

describe('document content', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreatePdf.mockReturnValue({ download: mockDownload });
  });

  const text = (doc: unknown) => JSON.stringify(doc);

  it('prints the label it is given and never appends the current year', async () => {
    const schedules: IndividualSchedule[] = [{ fullName: 'Alice Johnson', email: '', age: '', entries: [] }];
    await downloadIndividualSchedules(schedules, timeslots, 'Winter Adventure 2026');
    const doc = mockCreatePdf.mock.calls[0][0];
    expect(text(doc.content)).toContain('WINTER ADVENTURE 2026');
    expect(text(doc.content)).not.toContain(`2026 ${new Date().getFullYear()}`);
    expect(mockDownload).toHaveBeenCalledWith('Winter Adventure 2026_IndividualSchedules.pdf');
  });

  it('labels a lone half-event class with its days and marks the other half free', async () => {
    const schedules: IndividualSchedule[] = [
      {
        fullName: 'Half Timer',
        email: '',
        age: '',
        entries: [
          {
            periodKey: 'MorningFirstPeriod',
            periodDisplay: 'Morning First Period',
            workshopName: 'Chair Yoga',
            leader: '',
            location: 'Elm Room',
            startDay: 1,
            endDay: 2,
          },
        ],
      },
    ];
    await downloadIndividualSchedules(schedules, timeslots, 'Winter Adventure 2026');
    const table = mockCreatePdf.mock.calls[0][0].content[0].stack.find((n: { table?: object }) => n.table).table;
    const morning = text(table.body.slice(1, 3));
    expect(morning).toContain('DAYS 1–2');
    expect(morning).toContain('Chair Yoga');
    expect(morning).toContain('DAYS 3–4');
    expect(morning).toContain('Free');
    // the time cell spans both sub-rows
    expect(table.body[1][0].rowSpan).toBe(2);
  });

  it('keeps time ranges on one line and puts the room in its own column', async () => {
    const schedules: IndividualSchedule[] = [
      {
        fullName: 'Alice Johnson',
        email: '',
        age: '',
        entries: [
          {
            periodKey: 'MorningFirstPeriod',
            periodDisplay: 'Morning First Period',
            workshopName: 'Woodworking',
            leader: 'John Smith',
            location: 'Chapel A',
            startDay: 1,
            endDay: 4,
          },
        ],
      },
    ];
    await downloadIndividualSchedules(schedules, timeslots, 'Winter Adventure 2026');
    const table = mockCreatePdf.mock.calls[0][0].content[0].stack.find((n: { table?: object }) => n.table).table;
    expect(table.body[1][0]).toMatchObject({ text: '9:00 AM - 10:40 AM', noWrap: true });
    expect(table.body[1][2]).toMatchObject({ text: 'Chapel A' });
  });

  it('uses only black and gray, so nothing depends on a colour printer', async () => {
    const schedules: IndividualSchedule[] = [{ fullName: 'Alice Johnson', email: '', age: '', entries: [] }];
    await downloadIndividualSchedules(schedules, timeslots, 'Winter Adventure 2026');
    downloadRosters(
      [
        {
          workshopName: 'Woodworking',
          leader: 'John Smith',
          location: 'Chapel A',
          period: 'Morning First Period',
          attendees: [{ fullName: 'Alice Johnson', age: '' }],
        },
      ],
      'Winter Adventure 2026'
    );
    const colours = mockCreatePdf.mock.calls.flatMap((call) => text(call[0]).match(/#[0-9a-fA-F]{6}/g) ?? []);
    expect(colours.length).toBeGreaterThan(0);
    for (const c of colours) {
      const [r, g, b] = [c.slice(1, 3), c.slice(3, 5), c.slice(5, 7)];
      expect(r === g && g === b, `${c} is not a gray`).toBe(true);
    }
  });

  it('draws roster check boxes and shows the day span of a half-event class, without the no-room placeholder', () => {
    downloadRosters(
      [
        {
          workshopName: 'Chair Yoga',
          leader: 'Judi',
          location: '(No Location)',
          period: 'Morning First Period',
          startDay: 3,
          endDay: 4,
          attendees: [{ fullName: 'Alice Johnson', age: '' }],
        },
      ],
      'Winter Adventure 2026'
    );
    const doc = text(mockCreatePdf.mock.calls[0][0].content);
    expect(doc).toContain('"type":"rect"');
    expect(doc).not.toContain('[      ]');
    expect(doc).toContain('Days 3–4');
    expect(doc).not.toContain('(No Location)');
  });
});

// pdfmake calls the layout and footer callbacks itself while rendering; the mock
// never does, so these tests call them the way it would.
type Layout = Record<string, (...args: unknown[]) => unknown>;
type Doc = { footer: (page: number, count: number) => { text: string }; content: { stack: object[] }[] };

function findAll(node: unknown, pick: (n: Record<string, unknown>) => boolean, out: Record<string, unknown>[] = []) {
  if (Array.isArray(node)) node.forEach((n) => findAll(n, pick, out));
  else if (node && typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    if (pick(obj)) out.push(obj);
    Object.values(obj).forEach((v) => findAll(v, pick, out));
  }
  return out;
}

const entry = (over: Partial<IndividualSchedule['entries'][number]> = {}) => ({
  periodKey: 'MorningFirstPeriod',
  periodDisplay: 'Morning First Period',
  workshopName: 'Woodworking',
  leader: 'John Smith',
  location: 'Chapel A',
  startDay: 1,
  endDay: 4,
  ...over,
});

describe('rosters document', () => {
  const roster = (names: string[], extra: Partial<RosterEntry> = {}): RosterEntry => ({
    workshopName: 'Woodworking',
    leader: 'John Smith',
    location: 'Chapel A',
    period: 'Morning First Period',
    attendees: names.map((fullName) => ({ fullName, age: '' })),
    ...extra,
  });

  it('numbers the footer pages with the event label', () => {
    const doc = buildRostersDoc([roster(['Ali'])], 'Winter Adventure 2026') as Doc;
    expect(doc.footer(2, 5).text).toBe('Winter Adventure 2026  |  Page 2 of 5');
  });

  it('shrinks long names so they stay on one line', () => {
    const names = ['Al', 'A'.repeat(14), 'B'.repeat(22), 'C'.repeat(32), 'D'.repeat(45)];
    const doc = buildRostersDoc([roster(names)], 'Winter Adventure 2026');
    const sizeOf = (name: string) => findAll(doc, (n) => n.text === name)[0].fontSize;
    // "<n>. <name>" plus the check box: under 29 characters is full size, then 12, 11, and 10 from 46
    expect(names.map(sizeOf)).toEqual([14, 14, 12, 11, 10]);
  });

  it('lays out the name tables and the meta band with hairlines only between names', () => {
    const doc = buildRostersDoc([roster(['Ali', 'Bo', 'Cy'])], 'WA');
    const layouts = findAll(doc, (n) => !!n.layout && typeof n.layout === 'object').map((n) => n.layout as Layout);
    expect(layouts.length).toBeGreaterThanOrEqual(3);
    const names = layouts.find((l) => l.hLineWidth(0) === 0 && l.hLineWidth(1) === 0.5)!;
    expect([
      names.paddingLeft(0),
      names.paddingLeft(1),
      names.paddingRight(),
      names.paddingTop(),
      names.paddingBottom(),
    ]).toEqual([0, 5, 5, 8, 8]);
    expect([names.hLineColor(), names.vLineWidth()]).toEqual(['#bdbdbd', 0]);
    const band = layouts.find((l) => l.hLineWidth(0) === 0 && l.paddingTop() === 6)!;
    expect([band.paddingLeft(), band.paddingRight(), band.paddingBottom(), band.vLineWidth()]).toEqual([8, 8, 6, 0]);
  });

  it('names the day span only for part-event classes', () => {
    const band = (extra: Partial<RosterEntry>) => JSON.stringify(buildRostersDoc([roster(['Ali'], extra)], 'WA'));
    expect(band({ startDay: 1, endDay: 4 })).not.toContain('Days 1');
    expect(band({ startDay: 3, endDay: 3 })).toContain('Day 3');
    expect(band({})).not.toContain('Day ');
  });

  it('says so when nobody is signed up', () => {
    const doc = buildRostersDoc([roster([])], 'WA');
    expect(JSON.stringify(doc)).toContain('No attendees');
  });
});

describe('individual schedules document', () => {
  const schedule = (entries: IndividualSchedule['entries'], fullName = 'Alice Johnson'): IndividualSchedule => ({
    fullName,
    email: '',
    age: '',
    entries,
  });
  const tableOf = (doc: Doc) =>
    findAll(doc.content[0], (n) => !!n.table && !!n.layout)[0] as {
      table: { body: unknown[][]; widths: unknown[] };
      layout: Layout;
    };

  it('numbers the footer pages with the event label', async () => {
    const doc = (await buildIndividualSchedulesDoc([schedule([])], timeslots, 'Winter Adventure 2026')) as Doc;
    expect(doc.footer(1, 3).text).toBe('Winter Adventure 2026  |  Page 1 of 3');
  });

  it('draws heavy outer rules and light inner rules on the schedule table', async () => {
    const doc = (await buildIndividualSchedulesDoc([schedule([entry()])], timeslots, 'WA')) as Doc;
    const { table, layout } = tableOf(doc);
    const last = table.body.length;
    const node = { table: { body: table.body, widths: table.widths } };
    expect([layout.hLineWidth(0, node), layout.hLineWidth(1, node), layout.hLineWidth(last, node)]).toEqual([
      1, 0.5, 1,
    ]);
    expect([layout.hLineColor(0, node), layout.hLineColor(1, node)]).toEqual(['#000000', '#8c8c8c']);
    const edge = table.widths.length;
    expect([layout.vLineWidth(0, node), layout.vLineWidth(1, node), layout.vLineWidth(edge, node)]).toEqual([
      1, 0.5, 1,
    ]);
    expect([layout.vLineColor(0, node), layout.vLineColor(1, node)]).toEqual(['#000000', '#bdbdbd']);
    expect([layout.paddingLeft(), layout.paddingRight()]).toEqual([8, 8]);
  });

  it('pads class rows more than break rows, and tightens as periods split', async () => {
    const whole = (await buildIndividualSchedulesDoc([schedule([entry()])], timeslots, 'WA')) as Doc;
    const wholeLayout = tableOf(whole).layout;
    // body row 0 is the header, row 1 a class, row 2 a meal break
    expect(wholeLayout.paddingTop(1)).toBe(8);
    expect(wholeLayout.paddingTop(2)).toBe(4);
    expect(wholeLayout.paddingBottom(1)).toBe(8);

    // every non-break period split in two: more than five class rows, tightest packing
    const manyPeriods: TimeSlot[] = ['a', 'b', 'c'].map((k, i) => ({
      periodKey: `p${k}`,
      displayName: `Period ${k}`,
      startTime: `${9 + i * 2}:00`,
      endTime: `${10 + i * 2}:30`,
    }));
    const split = schedule(
      manyPeriods.flatMap((t) => [
        entry({ periodKey: t.periodKey, startDay: 1, endDay: 2 }),
        entry({ periodKey: t.periodKey, workshopName: 'Pottery', startDay: 3, endDay: 4 }),
      ])
    );
    const tight = (await buildIndividualSchedulesDoc([split], manyPeriods, 'WA')) as Doc;
    const tightLayout = tableOf(tight).layout;
    expect(tightLayout.paddingTop(1)).toBe(3);
    expect(tightLayout.paddingTop(7)).toBe(3);
    const map = findAll(tight, (n) => typeof n.svg === 'string')[0];
    expect(map.width).toBe(450);
  });

  it('lists non-standard day spans as they are instead of forcing two halves', async () => {
    const odd = schedule([
      entry({ startDay: 2, endDay: 3 }),
      entry({ workshopName: 'Pottery', startDay: 4, endDay: 4 }),
    ]);
    const doc = (await buildIndividualSchedulesDoc([odd], timeslots, 'WA')) as Doc;
    const text = JSON.stringify(tableOf(doc).table.body);
    expect(text).toContain('DAYS 2–3');
    expect(text).toContain('DAY 4');
    expect(text).not.toContain('DAYS 1–2');
  });

  it('stacks two whole-event classes in one period under a single time cell', async () => {
    const two = schedule([entry(), entry({ workshopName: 'Pottery' })]);
    const doc = (await buildIndividualSchedulesDoc([two], timeslots, 'WA')) as Doc;
    const body = tableOf(doc).table.body as { rowSpan?: number }[][];
    expect(body[1][0].rowSpan).toBe(2);
    expect(JSON.stringify(body)).toContain('Pottery');
  });

  it('shows the period name when a timeslot has no times', async () => {
    const untimed: TimeSlot[] = [
      { periodKey: 'MorningFirstPeriod', displayName: 'Morning First Period', startTime: '', endTime: '' },
    ];
    const doc = (await buildIndividualSchedulesDoc([schedule([])], untimed, 'WA')) as Doc;
    const time = (tableOf(doc).table.body[1] as { text?: string; noWrap?: boolean }[])[0];
    expect(time).toMatchObject({ text: 'Morning First Period', noWrap: false });
  });

  it('shrinks a long attendee name to stay on one line', async () => {
    const name = 'Maximiliana Josephine Vandenberg-Castellanos';
    const doc = (await buildIndividualSchedulesDoc([schedule([], name)], timeslots, 'WA')) as Doc;
    const title = findAll(doc, (n) => n.text === name)[0];
    expect(title.fontSize).toBeLessThan(24);
    expect(title.fontSize as number).toBeGreaterThanOrEqual(15);
    const short = (await buildIndividualSchedulesDoc([schedule([], 'Al')], timeslots, 'WA')) as Doc;
    expect(findAll(short, (n) => n.text === 'Al')[0].fontSize).toBe(24);
  });
});

describe('all-classes individual schedules', () => {
  const e = (name: string, periodKey: string, location: string, selected: boolean, extra = {}) => ({
    periodKey,
    periodDisplay: periodKey,
    workshopName: name,
    leader: 'Lee',
    location,
    startDay: 1,
    endDay: 4,
    selected,
    ...extra,
  });
  const full: FullIndividualSchedule = {
    fullName: 'Alice Johnson',
    email: '',
    age: '',
    entries: [
      e('Pottery', 'MorningFirstPeriod', 'Chapel A', true),
      e('Woodworking', 'MorningFirstPeriod', 'Shop', false),
      e('Archery', 'AfternoonPeriod', 'Field', false, { endDay: 2 }),
      e('Archery', 'AfternoonPeriod', 'Field', true, { startDay: 3 }),
      e('No Room Yet', 'AfternoonPeriod', '(No Location)', false),
    ],
  };

  type Pt = { x: number; y: number };
  /** How many pairs of non-adjacent segments of the polyline cross each other. */
  const crossings = (pts: Pt[]) => {
    const side = (a: Pt, b: Pt, c: Pt) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
    let count = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      for (let j = i + 2; j < pts.length - 1; j++) {
        const [a, b, c, d] = [pts[i], pts[i + 1], pts[j], pts[j + 1]];
        if (side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b)) count++;
      }
    }
    return count;
  };
  type Cell = Record<string, unknown>;
  type Built = {
    pageOrientation: string;
    content: Array<{
      stack: Array<{
        table?: { body: Cell[][]; widths: number[] };
        layout?: Record<string, (...a: unknown[]) => unknown>;
      }>;
    }>;
  };
  const build = async (f: FullIndividualSchedule = full) =>
    (await buildFullIndividualSchedulesDoc([f], timeslots, 'WA')) as unknown as Built;
  const tableOf = (doc: Built) =>
    findAll(doc.content[0], (n) => !!n.table && !!n.layout)[0] as unknown as Required<Built['content'][0]['stack'][0]>;
  const circles = (node: unknown) =>
    findAll(node as never, (n) => Array.isArray(n.canvas) && n.canvas[0]?.type === 'polyline') as unknown[];

  it("lays classes out like the master schedule, with rooms across and a circle on each of the attendee's", async () => {
    mockCompositeMap.mockClear();
    const { table } = tableOf(await build());
    const text = JSON.stringify(table.body);
    for (const room of ['Chapel A', 'Shop', 'Field']) expect(text).toContain(room.toUpperCase());
    for (const name of ['Pottery', 'Woodworking', 'Archery']) expect(text).toContain(name);
    // A class with no room has no column, as on the master schedule.
    expect(text).not.toContain('No Room Yet');
    // Pottery, and the second half of Archery.
    expect(circles(table.body)).toHaveLength(2);
    expect(mockCompositeMap).not.toHaveBeenCalled();
  });

  it('adds a Days column and half rows for part-event classes, and keeps break rows', async () => {
    const { table } = tableOf(await build());
    const text = JSON.stringify(table.body);
    expect(text).toContain('Days\\n1–2');
    expect(text).toContain('Days\\n3–4');
    expect(text).toContain('Lunch');
    expect(table.widths).toHaveLength(2 + 3);
  });

  it('drops the Days column when every class runs the whole event', async () => {
    const whole = { ...full, entries: full.entries.filter((x) => x.endDay === 4 && x.startDay === 1) };
    const { table } = tableOf(await build(whole));
    expect(JSON.stringify(table.body)).not.toContain('Days\\n');
    expect(table.widths).toHaveLength(1 + 2);
  });

  it('stays portrait for a few rooms and goes landscape for many, as the master schedule does', async () => {
    expect((await build()).pageOrientation).toBe('portrait');
    const rooms = ['A', 'B', 'C', 'D', 'E'];
    const wide = { ...full, entries: rooms.map((r) => e(`Class ${r}`, 'MorningFirstPeriod', `Room ${r}`, false)) };
    expect((await build(wide)).pageOrientation).toBe('landscape');
  });

  it('draws each circle as one open, hand-drawn stroke that stays inside its cell and repeats exactly', async () => {
    const loops = async () =>
      circles(tableOf(await build()).table.body).map(
        (c) => (c as { canvas: Array<{ points: Pt[]; closePath: boolean; lineCap: string }> }).canvas[0]
      );
    const [first, second] = await loops();
    expect(first.closePath).toBe(false);
    expect(first.lineCap).toBe('round');
    // Open, with the tail crossing the beginning of the stroke rather than stopping short of it.
    const start = first.points[0];
    const end = first.points[first.points.length - 1];
    expect(Math.hypot(end.x - start.x, end.y - start.y)).toBeGreaterThan(0.5);
    for (const loop of [first, second]) expect(crossings(loop.points)).toBeGreaterThanOrEqual(1);
    // Held inside the cell, so a stray stroke never crosses into the next one.
    const xs = first.points.map((p) => p.x);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    // Every print is the same, but two different classes are not drawn identically.
    expect((await loops())[0].points).toEqual(first.points);
    expect(second.points).not.toEqual(first.points);
  });

  it('crosses itself for every seed and cell size, begins on either side, and never repeats a shape', async () => {
    const side = (pts: Pt[], width: number) => (pts[0].x < width / 2 ? 'left' : 'right');
    for (const [width, height] of [
      [60, 40],
      [84, 34],
      [140, 30],
      [140, 60],
    ]) {
      const starts = new Set<string>();
      const shapes = new Set<string>();
      let inward = 0;
      for (let seed = 0; seed < 300; seed++) {
        const pts = handDrawnLoop(width, height, seed * 7919 + 13);
        expect(crossings(pts), `seed ${seed} at ${width}x${height}`).toBeGreaterThanOrEqual(1);
        for (const p of pts) {
          expect(p.x).toBeGreaterThanOrEqual(0);
          expect(p.x).toBeLessThanOrEqual(width);
          expect(p.y).toBeGreaterThanOrEqual(0);
          expect(p.y).toBeLessThanOrEqual(height);
        }
        starts.add(side(pts, width));
        shapes.add(pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '));
        // The tail either ends inside where the stroke began, or outside it.
        const end = pts[pts.length - 1];
        const from = (p: Pt) => Math.hypot((p.x - width / 2) / width, (p.y - height / 2) / height);
        if (from(end) < from(pts[0])) inward++;
      }
      expect([...starts].sort()).toEqual(['left', 'right']);
      expect(shapes.size).toBe(300);
      expect(inward).toBeGreaterThan(40);
      expect(inward).toBeLessThan(260);
    }
  });

  it('sizes each circle to the lines its class name wraps onto', async () => {
    const heightOf = async (name: string) => {
      const others = ['B', 'C', 'D', 'E'].map((r) => e('Other', 'MorningFirstPeriod', `Room ${r}`, false));
      const f = { ...full, entries: [{ ...e(name, 'MorningFirstPeriod', 'Chapel A', true), leader: '' }, ...others] };
      const [circle] = circles(tableOf(await build(f)).table.body) as Array<{ canvas: Array<{ points: Pt[] }> }>;
      const ys = circle.canvas[0].points.map((p) => p.y);
      return Math.max(...ys) - Math.min(...ys);
    };
    const one = await heightOf('Pottery');
    const wrapped = await heightOf('Pottery and Ceramics for Everyone Here');
    const longWord = await heightOf('Supercalifragilisticexpialidocious');
    expect(wrapped).toBeGreaterThan(one);
    expect(longWord).toBeGreaterThan(one);
  });

  it('shrinks the type until a crowded grid fits under the name, and keeps it roomy when there is space', async () => {
    const crowded = (periods: number, rooms: number) => ({
      ...full,
      entries: Array.from({ length: periods * rooms }, (_, i) => ({
        ...e(i === 0 ? 'Class 0' : `Class ${i}`, `P${Math.floor(i / rooms)}`, `Room ${i % rooms}`, false),
        leader: 'Several Different Leaders, Another Leader, And One More Person',
      })),
    });
    const slots = Array.from({ length: 12 }, (_, i) => ({
      periodKey: `P${i}`,
      displayName: `Period ${i}`,
      startTime: `${8 + i}:00`,
      endTime: `${8 + i}:50`,
    }));
    const sparse = (await buildFullIndividualSchedulesDoc(
      [crowded(2, 6)],
      slots.slice(0, 2),
      'WA'
    )) as unknown as Built;
    const dense = (await buildFullIndividualSchedulesDoc([crowded(12, 6)], slots, 'WA')) as unknown as Built;
    const first = (d: Built) =>
      findAll(d.content[0], (n) => n.text === 'Class 0' && typeof n.fontSize === 'number')[0].fontSize as number;
    expect(first(sparse)).toBe(10);
    expect(first(dense)).toBeLessThan(10);
  });

  it('settles on the smallest size when nothing would fit', async () => {
    const slots = Array.from({ length: 60 }, (_, i) => ({
      periodKey: `P${i}`,
      displayName: `Period ${i}`,
      startTime: '08:00',
      endTime: '08:50',
    }));
    const entries = slots.map((t, i) => ({ ...e(`Class ${i}`, t.periodKey, 'Room A', false), leader: 'Lee' }));
    const doc = (await buildFullIndividualSchedulesDoc([{ ...full, entries }], slots, 'WA')) as unknown as Built;
    const size = findAll(doc.content[0], (n) => n.text === 'Class 0' && typeof n.fontSize === 'number')[0].fontSize;
    expect(size as number).toBeCloseTo(5.5, 5);
  });

  it('backs a landscape table out into the side margins, and not a portrait one', async () => {
    const wideEntries = ['A', 'B', 'C', 'D', 'E'].map((r) => e(`Class ${r}`, 'MorningFirstPeriod', `Room ${r}`, false));
    const margins = async (f: FullIndividualSchedule) => {
      const doc = await build(f);
      return (doc.content[0].stack[0] as unknown as { margin: number[] }).margin;
    };
    expect(await margins({ ...full, entries: wideEntries })).toEqual([-24, 0, -24, 0]);
    expect(await margins(full)).toEqual([-0, 0, -0, 0]);
  });

  it('prints nothing for an empty list of attendees', async () => {
    const doc = (await buildFullIndividualSchedulesDoc([], timeslots, 'WA')) as { content: unknown[] };
    expect(doc.content).toEqual([]);
  });

  it('draws heavy rules around the table and above each period or break, light ones between', async () => {
    const { table, layout } = tableOf(await build());
    const node = { table: { body: table.body, widths: table.widths } };
    const last = table.body.length;
    const lunch = table.body.findIndex((r) => JSON.stringify(r).includes('Lunch'));
    expect([layout.hLineWidth(0, node), layout.hLineWidth(last, node), layout.hLineWidth(lunch, node)]).toEqual([
      1, 1, 1,
    ]);
    // Under the header row's class period starts a band; the middle of a split period does not.
    const split = table.body.findIndex((r) => JSON.stringify(r).includes('Days\\n3–4'));
    expect(layout.hLineWidth(split, node)).toBe(0.5);
    expect(layout.hLineColor(split, node)).toBe('#8c8c8c');
    expect(layout.hLineColor(0, node)).toBe('#000000');
    const edge = table.widths.length;
    expect([layout.vLineWidth(0, node), layout.vLineWidth(1, node), layout.vLineWidth(edge, node)]).toEqual([
      1, 0.5, 1,
    ]);
    expect([layout.vLineColor(0, node), layout.vLineColor(1, node)]).toEqual(['#000000', '#bdbdbd']);
    expect(layout.paddingTop(1)).toBe(layout.paddingBottom(1));
    expect([layout.paddingLeft(), layout.paddingRight()]).toEqual([3, 3]);
  });

  it('downloads under its own file name', async () => {
    mockCreatePdf.mockReturnValue({ download: mockDownload });
    await downloadFullIndividualSchedules([full], timeslots, 'WA');
    expect(mockDownload).toHaveBeenCalledWith('WA_IndividualSchedules_AllClasses.pdf');
  });
});

describe('interleaved individual schedules', () => {
  const entry = {
    periodKey: 'MorningFirstPeriod',
    periodDisplay: 'M',
    workshopName: 'Pottery',
    leader: '',
    location: 'Chapel A',
    startDay: 1,
    endDay: 4,
  };
  const person = (fullName: string) => ({ fullName, email: '', age: '', entries: [entry] });
  const fullPerson = (fullName: string) => ({ ...person(fullName), entries: [{ ...entry, selected: true }] });

  it('alternates standard and all-classes pages per attendee, each on its own page', async () => {
    const doc = (await buildInterleavedSchedulesDoc(
      [person('Alice A'), person('Bob B')],
      [fullPerson('Alice A'), fullPerson('Bob B')],
      timeslots,
      'WA'
    )) as {
      content: Array<{
        stack: Array<{ text?: string; table?: { widths: unknown[] } }>;
        pageBreak?: string;
        pageOrientation?: string;
      }>;
    };
    expect(doc.content).toHaveLength(4);
    expect(doc.content.map((c) => c.pageBreak)).toEqual([undefined, 'before', 'before', 'before']);
    const widthsOf = (i: number) =>
      (findAll(doc.content[i], (n) => !!n.table)[0] as unknown as { table: { widths: unknown[] } }).table.widths.length;
    // The standard sheet has three columns; the grid has a time column plus one room.
    expect([0, 1, 2, 3].map(widthsOf)).toEqual([3, 2, 3, 2]);
    expect(doc.content[2].stack[1].text).toBe('Bob B');
    expect(doc.content.map((c) => c.pageOrientation)).toEqual([undefined, 'portrait', 'portrait', 'portrait']);
  });

  it('turns only the all-classes side sideways when there are many rooms', async () => {
    const rooms = ['A', 'B', 'C', 'D', 'E'];
    const wide = {
      ...fullPerson('Alice A'),
      entries: rooms.map((r) => ({ ...entry, workshopName: `Class ${r}`, location: `Room ${r}`, selected: true })),
    };
    const doc = (await buildInterleavedSchedulesDoc(
      [person('Alice A'), person('Bob B')],
      [wide, { ...wide, fullName: 'Bob B' }],
      timeslots,
      'WA'
    )) as { content: Array<{ pageOrientation?: string }> };
    expect(doc.content.map((c) => c.pageOrientation)).toEqual([undefined, 'landscape', 'portrait', 'landscape']);
  });

  it('prints the event name as the footer, with no page numbers', async () => {
    const doc = (await buildInterleavedSchedulesDoc([person('A A')], [fullPerson('A A')], timeslots, 'WA')) as {
      footer: (page: number, count: number) => { text: string };
    };
    expect(doc.footer(3, 200).text).toBe('WA');
  });

  it('prints nothing for no attendees', async () => {
    const doc = (await buildInterleavedSchedulesDoc([], [], timeslots, 'WA')) as { content: unknown[] };
    expect(doc.content).toEqual([]);
  });

  it('downloads under its own file name', async () => {
    mockCreatePdf.mockReturnValue({ download: mockDownload });
    await downloadInterleavedSchedules([person('A A')], [fullPerson('A A')], timeslots, 'WA');
    expect(mockDownload).toHaveBeenCalledWith('WA_IndividualSchedules_DoubleSided.pdf');
  });
});
