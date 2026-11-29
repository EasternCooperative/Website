// Reads one Cognito form's entries by number, ONCE each, into a cache that survives between
// runs. Every number asked about is written down, a miss as well as an entry, so a rerun, a
// resume after a stop, or a second look never asks Cognito the same question twice.
//
// The cache is { formId, entries: { "<n>": entry }, misses: [n, ...], complete: boolean }.
// It stops after `gap` misses in a row past the last entry found.

/**
 * @param {(path: string) => Promise<any>} get returns the entry, or null for a number with nothing there
 * @param {{ formId: string, entries: Record<string, any>, misses: number[], complete: boolean }} cache
 * @param {{ gap?: number, save?: (cache: object) => void }} [options]
 */
export async function pullRaw(get, cache, { gap = 50, save = () => {} } = {}) {
  const asked = new Set([...Object.keys(cache.entries).map(Number), ...cache.misses]);
  let n = 1;
  let run = 0; // misses in a row, counted over everything known, so a resume picks up the streak
  let requests = 0;
  while (run < gap) {
    if (!asked.has(n)) {
      const entry = await get(`/forms/${cache.formId}/entries/${n}`);
      requests++;
      asked.add(n);
      if (entry) cache.entries[n] = entry;
      else cache.misses.push(n);
      save(cache);
    }
    run = n in cache.entries ? 0 : run + 1;
    n++;
  }
  cache.complete = true;
  save(cache);
  return {
    requests,
    found: Object.keys(cache.entries).length,
    highest: Math.max(0, ...Object.keys(cache.entries).map(Number)),
  };
}
