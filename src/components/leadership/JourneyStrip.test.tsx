// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '../../__tests__/react';
import JourneyStrip from './JourneyStrip';
import { stepDetails, type Data, type JourneyRow } from './model';

// Placeholder names only.
const row = {
  person_id: 1,
  name: 'Person A',
  status: 'active',
  mentor: 0,
  stage: 'class',
  first_attended_year: 2020,
  first_volunteer_year: 2021,
  first_activity_year: 2022,
  first_class_year: 2023,
  first_service_year: null,
  first_staff_year: 2024,
  activities_led: 1,
  classes_led: 2,
  staff_led: 1,
  volunteer_count: 1,
  events_registered: 4,
  service_terms: 0,
  serving_now: 0,
  on_board_now: 0,
  last_active_year: 2024,
  do_not_contact: 0,
  target: null,
  next_step: null,
  due_on: null,
  owner: null,
} as JourneyRow;

const data: Data = {
  me: 'me@example.org',
  level: 'standard',
  isAdmin: false,
  people: [{ id: 1, name: 'Person A', email: null, leader_slug: null, status: 'active', mentor: 0, notes: null }],
  activities: [
    { id: 1, name: 'Rounds', scope: 'class', type: 'Music', subtype: null },
    { id: 2, name: 'Waltz', scope: 'class', type: 'Dancing', subtype: null },
    { id: 3, name: 'Tag', scope: 'activity', type: 'Games', subtype: null },
    { id: 4, name: 'Registrar', scope: 'staff', type: 'Registration', subtype: null },
    { id: 5, name: 'Evening Sing Coordinator', scope: 'coordination', type: 'Evening Sing', subtype: null },
  ],
  events: [
    { id: 1, name: 'Camp 2023', event_type: 'weekend', year: 2023 },
    { id: 2, name: 'Camp 2024', event_type: 'weekend', year: 2024 },
  ] as Data['events'],
  roles: [
    { id: 1, person_id: 1, activity_id: 1, event_id: 1, leadership_type: 'solo', how_it_went: null },
    { id: 2, person_id: 1, activity_id: 2, event_id: 2, leadership_type: 'partner', how_it_went: null },
    { id: 3, person_id: 1, activity_id: 2, event_id: 1, leadership_type: 'assisting', how_it_went: null }, // helped, not led
    { id: 4, person_id: 1, activity_id: 3, event_id: 2, leadership_type: 'solo', how_it_went: null },
    { id: 5, person_id: 1, activity_id: 4, event_id: 2, leadership_type: 'solo', how_it_went: null },
    { id: 6, person_id: 1, activity_id: 5, event_id: 1, leadership_type: 'assisting', how_it_went: null },
  ],
  notes: [],
  service: [
    {
      id: 1,
      person_id: 1,
      body: 'Board of Directors',
      title: 'Treasurer',
      started_on: '2022-01-01',
      ended_on: '2024-12-31',
      note: null,
    },
    {
      id: 2,
      person_id: 1,
      body: 'Programming Committee',
      title: null,
      started_on: '2025-03-01',
      ended_on: null,
      note: null,
    },
    { id: 3, person_id: 2, body: 'Other Committee', title: null, started_on: '2019-01-01', ended_on: null, note: null },
  ],
  volunteers: [],
  outreach: [],
  activityTypes: ['Music', 'Dancing', 'Games'],
};

afterEach(cleanup);

describe('stepDetails', () => {
  it('lists the classes led, newest first, and leaves out helping', () => {
    const d = stepDetails(data, 1);
    expect(d.class).toEqual({
      heading: 'Led 2 classes',
      lines: ['2024: Waltz (Dancing), Partner', '2023: Rounds (Music), Solo'],
      more: 0,
    });
    expect(d.activity?.heading).toBe('Led 1 activity');
  });

  it('lists every staff-side role in staff words, program coordination included', () => {
    expect(stepDetails(data, 1).staff).toEqual({
      heading: '2 event staff roles',
      lines: ['2024: Registrar (Registration), Lead', '2023: Evening Sing Coordinator (Evening Sing), Assistant'],
      more: 0,
    });
  });

  it('says nothing for a step with no roles, and caps a long list', () => {
    expect(stepDetails({ ...data, roles: [], service: [] }, 1)).toEqual({
      class: undefined,
      activity: undefined,
      staff: undefined,
      serving: undefined,
    });
    const many = Array.from({ length: 10 }, (_, i) => ({
      id: 100 + i,
      person_id: 1,
      activity_id: 1,
      event_id: 1,
      leadership_type: 'solo' as const,
      how_it_went: null,
    }));
    // One live role per person, activity, and event in the database; here only the cap matters.
    const d = stepDetails({ ...data, roles: many }, 1).class!;
    expect(d.lines).toHaveLength(8);
    expect(d.more).toBe(2);
  });
});

describe('stepDetails for serving', () => {
  it('lists the terms of service, newest first, with the years and the title', () => {
    expect(stepDetails(data, 1).serving).toEqual({
      heading: '2 terms of service',
      lines: ['2025 to now: Programming Committee', '2022 to 2024: Board of Directors, Treasurer'],
      more: 0,
    });
    expect(stepDetails({ ...data, service: [] }, 1).serving).toBeUndefined();
  });
});

describe('stepDetails for serving, edge cases', () => {
  const term = (id: number, started_on: string | null, ended_on: string | null, title: string | null = null) => ({
    id,
    person_id: 1,
    body: `Body ${id}`,
    title,
    started_on,
    ended_on,
    note: null,
  });
  it('words a single term, a one-year term, an undated start, and an ended term with no start', () => {
    const lines = (service: Data['service']) => stepDetails({ ...data, service }, 1).serving!;
    expect(lines([term(1, '2020-02-01', '2020-11-30')]).heading).toBe('1 term of service');
    expect(lines([term(1, '2020-02-01', '2020-11-30')]).lines).toEqual(['2020: Body 1']);
    expect(lines([term(1, null, null)]).lines).toEqual(['now: Body 1']);
    expect(lines([term(1, null, '2019-05-05')]).lines).toEqual(['2019: Body 1']);
    expect(lines([term(1, '2018-01-01', '2018-12-31'), term(2, '2018-01-01', '2018-12-31')]).lines[0]).toContain(
      'Body 2'
    ); // same start: the later record first
  });

  it('orders undated terms among dated ones, and treats a future end date as still serving', () => {
    const d = stepDetails(
      {
        ...data,
        service: [
          term(1, null, null),
          term(2, '2021-01-01', '2999-01-01'),
          term(3, null, null),
          term(4, null, '2015-01-01'),
        ],
      },
      1
    ).serving!;
    expect(d.lines[0]).toBe('2021 to now: Body 2');
    expect(d.lines).toHaveLength(4);
  });

  it('copes with a tracker that has no service records at all', () => {
    const bare: Data = { ...data, service: undefined };
    expect(stepDetails(bare, 1).serving).toBeUndefined();
  });

  it('caps a long list of terms and says how many are left', () => {
    const many = Array.from({ length: 10 }, (_, i) => term(i + 1, `20${10 + i}-01-01`, null));
    const d = stepDetails({ ...data, service: many }, 1).serving!;
    expect(d.lines).toHaveLength(8);
    expect(d.more).toBe(2);
  });

  it('shows the "and N more" line in the popover, and says Undated for an unknown event', async () => {
    const role = (id: number, event_id: number) => ({
      id,
      person_id: 1,
      activity_id: 1,
      event_id,
      leadership_type: 'solo' as const,
      how_it_went: null,
    });
    const undated = stepDetails({ ...data, roles: [role(1, 99)] }, 1);
    expect(undated.class!.lines).toEqual(['Undated: Rounds (Music), Solo']);
    const many = stepDetails({ ...data, roles: Array.from({ length: 10 }, (_, i) => role(100 + i, 1)) }, 1);
    const { container: c } = await render(<JourneyStrip row={row} details={many} />);
    expect(c.textContent).toContain('and 2 more');
  });
});

describe('JourneyStrip details', () => {
  it('describes the class and event staff pills, reachable by hover or keyboard focus', async () => {
    const { container: c } = await render(<JourneyStrip row={row} details={stepDetails(data, 1)} />);
    const tips = [...c.querySelectorAll('[role="tooltip"]')].map((t) => t.textContent);
    expect(tips).toHaveLength(3);
    expect(tips.join('|')).toContain('Waltz (Dancing), Partner');
    expect(tips.join('|')).toContain('Registrar (Registration), Lead');
    const pill = [...c.querySelectorAll('li > span[tabindex]')].find((p) => p.textContent?.includes('Led a class'))!;
    const tip = c.querySelector(`#${CSS.escape(pill.getAttribute('aria-describedby')!)}`)!;
    expect(tip.getAttribute('role')).toBe('tooltip');
    expect(tip.textContent).toContain('Led 2 classes');
  });

  it('describes the serving pill too, once the person has served', async () => {
    const { container: c } = await render(
      <JourneyStrip row={{ ...row, service_terms: 2, first_service_year: 2022 }} details={stepDetails(data, 1)} />
    );
    const tips = [...c.querySelectorAll('[role="tooltip"]')].map((t) => t.textContent ?? '');
    expect(tips).toHaveLength(4);
    expect(tips.join('|')).toContain('2022 to 2024: Board of Directors, Treasurer');
  });

  it('has no popover for a step that was not reached, or when there are no details', async () => {
    const { container: c } = await render(
      <JourneyStrip row={{ ...row, first_class_year: null }} details={stepDetails(data, 1)} />
    );
    expect([...c.querySelectorAll('[role="tooltip"]')].map((t) => t.textContent).join('|')).not.toContain('Waltz');
    cleanup();
    const { container: bare } = await render(<JourneyStrip row={row} />);
    expect(bare.querySelectorAll('[role="tooltip"]')).toHaveLength(0);
  });
});
