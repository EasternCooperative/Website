import { describe, expect, it } from 'vitest';
import { pullRaw } from '../../scripts/lib/cognito-raw-pull.mjs';

const fresh = () => ({
  formId: '126',
  entries: {} as Record<string, unknown>,
  misses: [] as number[],
  complete: false,
});
const fake = (have: number[]) => {
  const asked: string[] = [];
  const get = async (p: string) => {
    asked.push(p);
    const n = Number(p.split('/').pop());
    return have.includes(n) ? { Entry: { Number: n } } : null;
  };
  return { get, asked };
};

describe('pullRaw', () => {
  it('asks about each number once and stops after the gap past the last entry', async () => {
    const { get, asked } = fake([1, 2, 4]);
    const cache = fresh();
    const r = await pullRaw(get, cache, { gap: 5 });
    expect(r).toMatchObject({ found: 3, highest: 4, requests: 9 }); // 1..4, then 5 misses (5..9)
    expect(new Set(asked).size).toBe(asked.length);
    expect(cache.complete).toBe(true);
    expect(cache.misses).toEqual([3, 5, 6, 7, 8, 9]);
  });

  it('resumes from a partial cache without re-asking anything it knows', async () => {
    const { get, asked } = fake([1, 2, 4]);
    const cache = { ...fresh(), entries: { 1: {}, 2: {} }, misses: [3] };
    await pullRaw(get, cache, { gap: 5 });
    expect(asked.some((p) => /\/(1|2|3)$/.test(p))).toBe(false);
    expect(Object.keys(cache.entries)).toEqual(['1', '2', '4']);
  });

  it('asks nothing when the pass finished before, and saves after every request', async () => {
    const { get, asked } = fake([1]);
    const saves: number[] = [];
    const cache = fresh();
    await pullRaw(get, cache, {
      gap: 2,
      save: (c: object) => void saves.push((c as { misses: number[] }).misses.length),
    });
    expect(saves.length).toBe(asked.length + 1);
    const again = fake([1]);
    expect((await pullRaw(again.get, cache, { gap: 2 })).requests).toBe(0);
    expect(again.asked).toEqual([]);
  });

  it('keeps what it has when the budget stops it, and a rerun carries on', async () => {
    const cache = fresh();
    let calls = 0;
    const limited = async (p: string) => {
      if (++calls > 3) throw new Error('Stopped: cap');
      return Number(p.split('/').pop()) <= 2 ? { n: 1 } : null;
    };
    await expect(pullRaw(limited, cache, { gap: 5 })).rejects.toThrow('Stopped');
    expect(Object.keys(cache.entries)).toEqual(['1', '2']);
    expect(cache.misses).toEqual([3]);
    expect(cache.complete).toBe(false);
  });
});
