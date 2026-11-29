// What leaders offered for an event, and the remembered genre-to-type choices.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sqliteD1 } from './d1-sqlite';

vi.mock('../../functions/_lib/access.js', async (orig) => {
  const real = await orig<typeof import('../../functions/_lib/access.js')>();
  return { ...real, authenticate: async () => ({ email: 'admin@example.org' }) };
});
import { onRequest } from '../../functions/api/internal/leadership/[[path]].js';
import { erasePerson, mergePeople } from '../../functions/_lib/engagement.js';

let db: ReturnType<typeof sqliteD1>;
const call = (path: string, method: string, body?: unknown) =>
  onRequest({
    request: new Request(`https://ecrs.org/api/internal/leadership/${path}`, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: { origin: 'https://ecrs.org' },
    }),
    env: { DB: db.d1 },
    params: { path: path.split('/') },
  } as never);
const offer = { event_id: 1, person_id: 1, leader_name: 'Person A', title: 'Waltz', genre: 'Dance', length: '4-Days' };

beforeEach(() => {
  db = sqliteD1();
  db.raw.exec(`
    INSERT INTO app_user (email_lower, level, is_admin) VALUES ('admin@example.org', 'standard', 1);
    INSERT INTO person (id, name) VALUES (1, 'Person A'), (2, 'Person B');
    INSERT INTO event (id, name, event_type, year) VALUES (1, 'Winter 2027', 'extended', 2027);
  `);
});

describe('offers', () => {
  it('records an offer, comes back in bootstrap, and can be confirmed or withdrawn', async () => {
    const res = await call('offer', 'POST', offer);
    expect(res.status).toBe(201);
    const { id } = JSON.parse(await res.text());
    expect((await call(`offer/${id}`, 'PUT', { ...offer, status: 'confirmed' })).status).toBe(200);
    const boot = JSON.parse(await (await call('bootstrap', 'GET')).text());
    expect(boot.offers).toHaveLength(1);
    expect(boot.offers[0]).toMatchObject({ title: 'Waltz', status: 'confirmed', person_id: 1, genre: 'Dance' });
    expect((await call(`offer/${id}`, 'PUT', { ...offer, status: 'withdrawn' })).status).toBe(200);
  });

  it('takes an offer from a leader who is not matched to a person yet, but needs a name, title, and event', async () => {
    expect((await call('offer', 'POST', { ...offer, person_id: null })).status).toBe(201);
    expect((await call('offer', 'POST', { ...offer, leader_name: '' })).status).toBe(400);
    expect((await call('offer', 'POST', { ...offer, title: undefined })).status).toBe(400);
    expect((await call('offer', 'POST', { ...offer, event_id: undefined })).status).toBe(400);
    expect((await call('offer', 'POST', { ...offer, status: 'maybe' })).status).toBe(400);
  });

  it('refuses to delete an event that still has offers', async () => {
    const { id } = JSON.parse(await (await call('offer', 'POST', offer)).text());
    const refused = await call('event/1', 'DELETE');
    expect(refused.status).toBe(400);
    expect(await refused.text()).toContain('1 offer');
    expect((await call(`offer/${id}`, 'DELETE')).status).toBe(200);
    expect((await call('event/1', 'DELETE')).status).toBe(200);
  });

  it('moves offers to the surviving person on a merge, and removes the name on an erase', async () => {
    db.raw.exec(`INSERT INTO offer (event_id, person_id, leader_name, title) VALUES (1, 2, 'Person B', 'Games')`);
    await mergePeople(db.d1, 2, 1, 'admin@example.org');
    expect(db.raw.prepare('SELECT person_id FROM offer').get()).toEqual({ person_id: 1 });
    await erasePerson(db.d1, 1, 'admin@example.org');
    expect(db.raw.prepare('SELECT leader_name FROM offer').get()).toEqual({ leader_name: 'Removed person' });
  });
});

describe('genre choices', () => {
  const map = { genre: 'Creative Writing', type: 'Other' };

  it('remembers a choice, and refuses the same genre twice whatever its case', async () => {
    expect((await call('genre_map', 'POST', map)).status).toBe(201);
    expect((await call('genre_map', 'POST', { ...map, genre: 'creative writing' })).status).toBe(409);
    expect((await call('genre_map', 'POST', { genre: 'Dance', type: 'Dancing' })).status).toBe(201);
    const boot = JSON.parse(await (await call('bootstrap', 'GET')).text());
    expect(boot.genreMap.map((m: { genre: string }) => m.genre)).toEqual(['Creative Writing', 'Dance']);
  });

  it('changes a choice, and needs both a genre and a type', async () => {
    const { id } = JSON.parse(await (await call('genre_map', 'POST', map)).text());
    expect((await call(`genre_map/${id}`, 'PUT', { ...map, type: 'Drama' })).status).toBe(200);
    expect(db.raw.prepare('SELECT type FROM genre_map').get()).toEqual({ type: 'Drama' });
    expect((await call('genre_map', 'POST', { genre: 'x' })).status).toBe(400);
    expect((await call('genre_map', 'POST', { type: 'x' })).status).toBe(400);
  });
});
