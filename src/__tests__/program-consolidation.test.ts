import { describe, expect, it } from 'vitest';
import { planMerge, programLookalikes } from '../../scripts/lib/program-consolidation.mjs';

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
  const converting = new Map([[1, sing]]);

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
      [1, sing],
      [2, sing],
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
});
