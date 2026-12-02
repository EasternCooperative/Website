import { describe, expect, it } from 'vitest';
import { makeResolver } from '../../scripts/lib/leadership-history.mjs';
import {
  normalizeStaffRole,
  proseEntries,
  proseStaff,
  splitNames,
  staffRoles,
} from '../../scripts/lib/event-staff.mjs';

// Placeholder names only.
const resolve = makeResolver({
  directory: [
    { id: 'pat-one', name: 'Pat One' },
    { id: 'sam-two', name: 'Sam Two' },
  ],
  existing: ['Pat One', 'Sam Two'],
});

describe('normalizeStaffRole', () => {
  it('merges the spellings of one role', () => {
    for (const raw of ['Program for All Co-Coordinator', 'Programs for All Co-Coordinator'])
      expect(normalizeStaffRole(raw)?.activity.name).toBe('Programs for All Coordinator');
    for (const raw of ['Tech/AV Support', 'A/V Technician'])
      expect(normalizeStaffRole(raw)?.activity.name).toBe('Tech and AV');
  });
  it('reads an assistant as assisting the main role', () => {
    expect(normalizeStaffRole('Assistant Business Manager')).toMatchObject({
      activity: { name: 'Business Manager' },
      assisting: true,
    });
    expect(normalizeStaffRole('Snacks Assistant')).toMatchObject({
      activity: { name: 'Snacks Coordinator' },
      assisting: true,
    });
    expect(normalizeStaffRole('Snacks Coordinator')?.assisting).toBe(false);
  });
  it('tells the evening sing apart from the evening program, and reads an assistant to either', () => {
    expect(normalizeStaffRole('Evening Sing Coordinator')?.activity.name).toBe('Evening Sing Coordinator');
    expect(normalizeStaffRole('Assistant Evening Sing Coordinator')).toMatchObject({
      activity: { name: 'Evening Sing Coordinator' },
      assisting: true,
    });
    expect(normalizeStaffRole('Assistant Evening Program Coordinator')).toMatchObject({
      activity: { name: 'Evening Program Coordinator' },
      assisting: true,
    });
  });
  it('knows the late night coordinator, ahead of programs for all', () => {
    expect(normalizeStaffRole('Late Night Coordinator')?.activity.name).toBe('Late Night Coordinator');
    expect(normalizeStaffRole('Late Night Program for All Coordinator')?.activity.name).toBe('Late Night Coordinator');
    expect(normalizeStaffRole('Programs for All Co-Coordinator')?.activity.name).toBe('Programs for All Coordinator');
  });

  it('knows the live music coordinator and the secretary', () => {
    expect(normalizeStaffRole('Live Music Coordinator')?.activity.name).toBe('Live Music Coordinator');
    expect(normalizeStaffRole('Secretary')).toMatchObject({ activity: { name: 'Secretary' }, assisting: false });
  });

  it('does not treat a co-coordinator as an assistant', () => {
    expect(normalizeStaffRole('Program for All Co-Coordinator')?.assisting).toBe(false);
  });
  it('knows the evening program coordinator, and says nothing for a role it has not heard of', () => {
    expect(normalizeStaffRole('Evening Program Coordinator')?.activity).toMatchObject({
      type: 'Evening Program',
      scope: 'coordination',
    });
    expect(normalizeStaffRole('Closing Program Coordinator')?.activity.type).toBe('Closing Program');
    expect(normalizeStaffRole('Registrar')?.activity.scope).toBe('staff');
    expect(normalizeStaffRole('Chief Napper')).toBeNull();
    expect(normalizeStaffRole('')).toBeNull();
  });
});

describe('staffRoles', () => {
  it('makes one holder solo and two or more partners', () => {
    const { roles } = staffRoles(
      [
        { id: 'pat-one', role: 'Registrar' },
        { id: 'pat-one', role: 'Weekend Coordinator' },
        { id: 'sam-two', role: 'Weekend Coordinator' },
      ],
      resolve
    );
    const by = (p: string, a: string) =>
      roles.find(
        (r: { person: { name: string }; activity: { name: string } }) => r.person.name === p && r.activity.name === a
      );
    expect(by('Pat One', 'Registrar')?.leadership_type).toBe('solo');
    expect(by('Pat One', 'Weekend Coordinator')?.leadership_type).toBe('partner');
    expect(by('Sam Two', 'Weekend Coordinator')?.leadership_type).toBe('partner');
  });
  it('lets an assistant assist without making the lead a partner', () => {
    const { roles } = staffRoles(
      [
        { id: 'pat-one', role: 'Business Manager' },
        { id: 'sam-two', role: 'Assistant Business Manager' },
      ],
      resolve
    );
    expect(roles.map((r: { leadership_type: string }) => r.leadership_type).sort()).toEqual(['assisting', 'solo']);
  });
  it("falls back to the person's usual role, and reports a role it does not know", () => {
    const { roles, unknown } = staffRoles(
      [{ id: 'pat-one' }, { id: 'sam-two', role: 'Chief Napper' }],
      resolve,
      (id?: string) => (id === 'pat-one' ? 'Business Manager' : undefined)
    );
    expect(roles).toHaveLength(1);
    expect(roles[0].activity.name).toBe('Business Manager');
    expect(unknown).toEqual([{ person: 'Sam Two', role: 'Chief Napper' }]);
  });
  it('keeps the stronger role when a person is listed twice for the same one', () => {
    const { roles } = staffRoles(
      [
        { id: 'pat-one', role: 'Registrar' },
        { id: 'pat-one', role: 'Assistant Registrar' },
      ],
      resolve
    );
    expect(roles).toHaveLength(1);
    expect(roles[0].leadership_type).toBe('solo');
  });
});

describe('names in event text', () => {
  it('splits lists with and without a serial comma', () => {
    expect(splitNames('A One, B Two, and C Three')).toEqual(['A One', 'B Two', 'C Three']);
    expect(splitNames('A One and B Two')).toEqual(['A One', 'B Two']);
    expect(splitNames('A One')).toEqual(['A One']);
  });
  it('finds coordinator lines, and nothing in ordinary prose', () => {
    const text =
      'A weekend of dancing. Weekend coordinators: Ann Able, Bo Baker, and Cy Cole. Staff coordinator: Di Dunn. Onsite business manager: Ed East.\nMore text about coordinators in general.';
    expect(proseStaff(text)).toEqual([
      { role: 'Weekend Coordinator', names: ['Ann Able', 'Bo Baker', 'Cy Cole'] },
      { role: 'Staff Coordinator', names: ['Di Dunn'] },
      { role: 'Business Manager', names: ['Ed East'] },
    ]);
    expect(proseEntries('The coordinators were great.')).toEqual([]);
  });
});
