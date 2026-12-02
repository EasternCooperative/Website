import { describe, expect, it } from 'vitest';
import { parseBecomes, planMerge, programLookalikes, resolveTarget } from '../../scripts/lib/program-consolidation.mjs';

const act = (id: number, name: string, scope = 'class') => ({ id, name, scope, type: 'Music' });
const role = (id: number, person_id: number, activity_id: number, event_id: number, leadership_type = 'solo') => ({
  id,
  person_id,
  activity_id,
  event_id,
  leadership_type,
});
const sing = { name: 'Evening Sing Coordinator', type: 'Evening Sing' };

describe('programLookalikes', () => {
  it('suggests the program an activity may be, and leaves ordinary classes alone', () => {
    const found = programLookalikes([
      act(1, 'Evening Sing'),
      act(2, 'Rounds'),
      act(3, 'Late Night Dances', 'activity'),
      act(4, 'Evening Sing Coordinator', 'coordination'),
    ]);
    expect(found.map((f: { activity: { name: string } }) => f.activity.name)).toEqual([
      'Evening Sing',
      'Late Night Dances',
    ]);
    expect(found[0].target.type).toBe('Evening Sing');
    expect(found[1].target.type).toBe('Late Night'); // a suggestion only: a person decides
  });
});

describe('planMerge', () => {
  const converting = new Map([[1, [sing]]]);

  it('moves a role when the person does not already hold the program that event', () => {
    const plan = planMerge([role(10, 1, 1, 5)], converting, []);
    expect(plan.moves).toHaveLength(1);
    expect(plan.drops).toEqual([]);
  });

  it('retires a leading role when the person already coordinated that program that event', () => {
    const existing = [{ person_id: 1, event_id: 5, leadership_type: 'solo', activity_name: sing.name }];
    const plan = planMerge([role(10, 1, 1, 5)], converting, existing);
    expect(plan.moves).toEqual([]);
    expect(plan.drops).toEqual([10]);
  });

  it('keeps the stronger of the two', () => {
    const existing = [{ person_id: 1, event_id: 5, leadership_type: 'assisting', activity_name: sing.name }];
    const plan = planMerge([role(10, 1, 1, 5, 'partner')], converting, existing);
    expect(plan.merges).toMatchObject([{ person_id: 1, event_id: 5, leadership_type: 'partner' }]);
    expect(plan.drops).toEqual([10]);
  });

  it('counts two leading activities that become the same program once', () => {
    const both = new Map([
      [1, [sing]],
      [2, [sing]],
    ]);
    const plan = planMerge([role(10, 1, 1, 5, 'assisting'), role(11, 1, 2, 5, 'solo')], both, []);
    expect(plan.moves).toHaveLength(1);
    expect(plan.drops).toEqual([11]);
    expect(plan.merges[0]).toMatchObject({ leadership_type: 'solo', movedId: 10 });
  });

  it('does not touch people at another event, or roles outside the conversion', () => {
    const existing = [{ person_id: 1, event_id: 5, leadership_type: 'solo', activity_name: sing.name }];
    const plan = planMerge([role(10, 1, 1, 6), role(11, 1, 9, 5)], converting, existing);
    expect(plan.moves).toHaveLength(1);
    expect(plan.drops).toEqual([]);
  });

  it('turns one record into two roles when it was really two', () => {
    const program = { name: 'Evening Program Coordinator', type: 'Evening Program' };
    const both = new Map([[1, [program, sing]]]);
    const plan = planMerge([role(10, 1, 1, 5, 'partner')], both, []);
    expect(plan.moves).toMatchObject([{ target: program }]);
    expect(plan.inserts).toMatchObject([{ target: sing, role: { id: 10, leadership_type: 'partner' } }]);
    expect(plan.drops).toEqual([]);
  });

  it('adds only the half the person does not already hold', () => {
    const program = { name: 'Evening Program Coordinator', type: 'Evening Program' };
    const both = new Map([[1, [program, sing]]]);
    const existing = [{ person_id: 1, event_id: 5, leadership_type: 'solo', activity_name: program.name }];
    const plan = planMerge([role(10, 1, 1, 5)], both, existing);
    expect(plan.moves).toMatchObject([{ target: sing }]);
    expect(plan.inserts).toEqual([]);
    expect(plan.drops).toEqual([]);
  });
});

describe('naming the coordination activities', () => {
  it('knows the listed ones, and gives a new name the type of the program it matches', () => {
    expect(resolveTarget('evening sing coordinator')).toEqual({
      name: 'Evening Sing Coordinator',
      type: 'Evening Sing',
    });
    expect(resolveTarget('Late Night Dance Coordinator')).toEqual({
      name: 'Late Night Dance Coordinator',
      type: 'Late Night',
    });
    expect(resolveTarget('Chief Napper')).toBeNull();
  });

  it('reads two roles joined with a plus, and rejects a name that fits no program', () => {
    expect(
      parseBecomes('Evening Program Coordinator + Evening Sing Coordinator')?.map((t: { type: string }) => t.type)
    ).toEqual(['Evening Program', 'Evening Sing']);
    expect(parseBecomes('Evening Sing Coordinator + Chief Napper')).toBeNull();
  });
});
