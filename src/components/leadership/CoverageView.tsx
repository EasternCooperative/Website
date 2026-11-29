import { useMemo } from 'react';
import { createGenreChoice, deleteOffer, saveGenreChoice, saveOffer } from './api';
import { ErrorNote, inputCls, linkBtn, useAction } from './forms';
import type { Data, Offer, View } from './model';
import { coverageFor, type OfferRow } from './offers';

const often = (n: number) => (n === 1 ? 'once' : `${n} times`);

/** What the records say about this leader and this type, as plain facts. */
function facts(r: OfferRow): string {
  if (!r.type) return 'Pick a type for this genre to see their history.';
  if (r.led === null) return 'Not matched to a person yet, so no history to show.';
  const away = r.status === 'hiatus' ? 'On hiatus. ' : r.status === 'inactive' ? 'Inactive. ' : '';
  return r.led
    ? `${away}Has led ${r.type} ${often(r.led)}, last in ${r.last}.`
    : `${away}Has not led ${r.type} before.`;
}

/** The event's coverage by type, built from what leaders offered. Only facts and an order, never a verdict. */
export default function CoverageView({
  data,
  eventId,
  onEvent,
  onFind,
  onChanged,
  goTo,
}: {
  data: Data;
  eventId: number | null;
  onEvent: (id: number | null) => void;
  onFind: (type: string, event: { site_id?: string | null; start_date?: string | null }) => void;
  onChanged: () => Promise<void>;
  goTo: (v: View, id?: number) => void;
}) {
  const act = useAction(onChanged);
  const offers = data.offers ?? [];
  const saved = data.genreMap ?? [];
  const withOffers = useMemo(() => {
    const ids = new Set(offers.map((o) => o.event_id));
    return data.events
      .filter((e) => ids.has(e.id))
      .sort((a, b) => (b.start_date ?? '').localeCompare(a.start_date ?? '') || b.year - a.year);
  }, [data.events, offers]);
  const event = data.events.find((e) => e.id === eventId) ?? null;
  const live = (o: Offer) => o.event_id === eventId && o.status !== 'withdrawn';
  const cover = useMemo(
    () => (eventId ? coverageFor(data, offers, saved, eventId) : null),
    [data, offers, saved, eventId]
  );
  // Gaps first, so what is missing is the first thing you see.
  const types = cover ? [...cover.byType].sort((a, b) => Number(a.rows.length > 0) - Number(b.rows.length > 0)) : [];
  const genres = useMemo(() => {
    const seen = new Map<string, OfferRow>();
    for (const r of cover ? [...cover.byType.flatMap((c) => c.rows), ...cover.unmapped] : []) {
      const g = r.offer.genre?.trim();
      if (g && !seen.has(g.toLowerCase())) seen.set(g.toLowerCase(), r);
    }
    return [...seen.values()];
  }, [cover]);

  // Everything is sent back as it was, so changing the status never clears the import marker.
  const setStatus = (o: Offer, status: Offer['status']) =>
    act.run(() =>
      saveOffer(o.id, {
        event_id: o.event_id,
        person_id: o.person_id,
        leader_name: o.leader_name,
        title: o.title,
        genre: o.genre,
        length: o.length,
        status,
        source_ref: o.source_ref ?? null,
      })
    );
  const choose = (genre: string, type: string) =>
    act.run(async () => {
      if (!type) return;
      const had = saved.find((m) => m.genre.toLowerCase() === genre.toLowerCase());
      if (had) await saveGenreChoice(had.id, had.genre, type);
      else await createGenreChoice(genre, type);
    });

  if (offers.length === 0) {
    return (
      <section
        aria-label="Event coverage"
        className="mb-5 rounded-xl border border-gray-200 p-3 text-sm dark:border-gray-700"
      >
        <h2 className="font-heading text-heading text-lg">Event coverage</h2>
        <p className="mt-1 max-w-prose text-muted">
          Nothing has been offered yet. Once leaders&rsquo; offers from the call for leaders are loaded, this shows
          which types an event has leaders for and which it does not.
        </p>
      </section>
    );
  }

  return (
    <section
      aria-label="Event coverage"
      className="mb-5 rounded-xl border border-gray-200 p-3 text-sm dark:border-gray-700"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-heading text-heading text-lg">Event coverage</h2>
          <p className="max-w-prose text-xs text-muted">
            What leaders offered, by type. The records are shown as facts, in order of experience. Nothing is judged for
            you.
          </p>
        </div>
        <label className="block">
          <span className="mb-1 block text-muted">Event</span>
          <select
            value={eventId ?? ''}
            onChange={(e) => onEvent(Number(e.target.value) || null)}
            className={`${inputCls} max-w-64`}
          >
            <option value="">Choose an event</option>
            {withOffers.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <ErrorNote message={act.error} />

      {!eventId && <p className="mt-3 text-muted">Choose an event to see what is covered and what is missing.</p>}

      {event && cover && (
        <div className="mt-3 space-y-4">
          {cover.unmapped.length > 0 && (
            <div className="rounded-lg bg-amber-500/10 px-3 py-2">
              <p className="font-medium">
                {cover.unmapped.length} {cover.unmapped.length === 1 ? 'offer has' : 'offers have'} no type yet
              </p>
              <p className="text-xs text-muted">Choose a type for each genre below. Your choice is remembered.</p>
              <ul className="mt-1 list-disc pl-5">
                {cover.unmapped.map((r) => (
                  <li key={r.offer.id}>
                    {r.offer.title}{' '}
                    <span className="text-muted">
                      ({r.offer.leader_name}, {r.offer.genre ?? 'no genre'})
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <ul className="space-y-3">
            {types.map((c) => (
              <li key={c.type} className="rounded-lg border border-gray-200 p-2.5 dark:border-gray-700">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold">
                    {c.type}{' '}
                    <span className="font-normal text-muted">
                      {c.rows.length === 0 ? 'nobody has offered this' : `${c.rows.length} offered`}
                    </span>
                  </h3>
                  {c.rows.length === 0 && (
                    <button type="button" onClick={() => onFind(c.type, event)} className={linkBtn}>
                      Find someone
                    </button>
                  )}
                </div>
                {c.rows.length > 0 && (
                  <ul className="mt-1.5 space-y-2">
                    {c.rows.map((r) => (
                      <li key={r.offer.id} className="rounded bg-primary/5 px-2 py-1.5">
                        <p>
                          <span className="font-medium">{r.offer.title}</span>
                          {r.offer.length && <span className="text-muted"> · {r.offer.length}</span>}
                          {r.offer.status === 'confirmed' && (
                            <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs">Confirmed</span>
                          )}
                        </p>
                        <p className="text-sm">
                          {r.offer.person_id ? (
                            <button
                              type="button"
                              onClick={() => goTo('people', r.offer.person_id as number)}
                              className="font-medium hover:text-primary hover:underline"
                            >
                              {r.offer.leader_name}
                            </button>
                          ) : (
                            r.offer.leader_name
                          )}
                          <span className="text-muted"> · {facts(r)}</span>
                        </p>
                        <p className="mt-0.5 flex flex-wrap gap-x-3">
                          {r.offer.status !== 'confirmed' && (
                            <button
                              type="button"
                              disabled={act.busy}
                              onClick={() => setStatus(r.offer, 'confirmed')}
                              className={linkBtn}
                            >
                              Confirm
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={act.busy}
                            onClick={() => setStatus(r.offer, 'withdrawn')}
                            className={linkBtn}
                          >
                            Withdraw
                          </button>
                          <button
                            type="button"
                            disabled={act.busy}
                            onClick={() => act.run(() => deleteOffer(r.offer.id))}
                            aria-label={`Remove ${r.offer.title} by ${r.offer.leader_name}`}
                            className={linkBtn}
                          >
                            Remove
                          </button>
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>

          {genres.length > 0 && (
            <details>
              <summary className="cursor-pointer text-muted">
                How the form&rsquo;s genres map to our types ({genres.length})
              </summary>
              <ul className="mt-2 space-y-1.5">
                {genres.map((r) => {
                  const genre = r.offer.genre as string;
                  return (
                    <li key={genre} className="flex flex-wrap items-center gap-2">
                      <span className="min-w-40">{genre}</span>
                      <select
                        aria-label={`Type for ${genre}`}
                        value={r.type ?? ''}
                        disabled={act.busy}
                        onChange={(e) => choose(genre, e.target.value)}
                        className={inputCls}
                      >
                        <option value="">Choose a type</option>
                        {data.activityTypes.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                      <span className="text-xs text-muted">
                        {r.how === 'saved'
                          ? 'your choice'
                          : r.how === 'guessed'
                            ? 'a guess, change it if wrong'
                            : 'no guess'}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </details>
          )}
          <p className="sr-only" aria-live="polite">
            {offers.filter(live).length} offers for {event.name}
          </p>
        </div>
      )}
    </section>
  );
}
