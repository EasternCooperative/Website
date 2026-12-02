import { useMemo, useState, type CSSProperties } from 'react';
import { createOutreach, createVenue, deleteOutreach, markExpert, saveOutreach, unmarkExpert } from './api';
import CoverageView from './CoverageView';
import { ErrorNote, inputCls, linkBtn, secondaryBtn, useAction } from './forms';
import { PersonTags } from './marks';
import { SEGMENT_NAMES, type Data, type Outreach, type View } from './model';
import { venueOptions } from './venues';
import {
  DEFAULT_STAFF_FILTERS,
  DEFAULT_STAFF_WEIGHTS,
  benchDepth,
  candidatesFor,
  milesTo,
  slotLabel,
  text,
  type Brief,
  type SlotKind,
  type Candidate,
  type HistoryItem,
  type SegmentKey,
  type StaffFilters,
  type Weights,
} from './staffing';
import sites from '../../data/site-geocodes.json';

const FIRST = 15;
const today = () => new Date().toISOString().slice(0, 10);

/** The kinds of slot to staff. Program coordination is its own job, typed by the program rather than a subject. */
const KINDS: { value: SlotKind; label: string }[] = [
  { value: 'class', label: 'Class' },
  { value: 'activity', label: 'Activity' },
  { value: 'coordination', label: 'Program Coordination' },
];

/** The address keeps the brief, so a staffing search can be shared or come back to. */
export function briefFromQuery(query: string): Brief {
  const q = new URLSearchParams(query);
  return {
    venue: q.get('venue') || null,
    date: /^\d{4}-\d{2}-\d{2}$/.test(q.get('date') ?? '') ? q.get('date') : null,
    type: q.get('type') ?? '',
    ...(KINDS.some((k) => k.value === q.get('kind')) ? { kind: q.get('kind') as SlotKind } : {}),
    ...(Number.isInteger(Number(q.get('event'))) && Number(q.get('event')) > 0
      ? { event: Number(q.get('event')) }
      : {}),
  };
}
export function briefToQuery(b: Brief): string {
  const q = new URLSearchParams();
  if (b.venue) q.set('venue', b.venue);
  if (b.date) q.set('date', b.date);
  if (b.type) q.set('type', b.type);
  if (b.kind) q.set('kind', b.kind);
  if (b.event) q.set('event', String(b.event));
  return q.toString();
}

const SEGMENT_HINT: Record<SegmentKey, string> = {
  experience: 'Times they led this type. Another kind of slot counts for less',
  availability: 'Active, on hiatus, or inactive; mentors a little higher',
  nearness: 'Led at this venue, or lives close',
  timing: 'Led near this time of year',
};

function FitBars({ c }: { c: Candidate }) {
  return (
    <dl
      className="mt-2 grid gap-x-2 gap-y-1"
      style={{ gridTemplateColumns: `repeat(${c.segments.length}, minmax(0, 1fr))` }}
    >
      {c.segments.map((s, idx) => (
        <div key={s.key} title={SEGMENT_HINT[s.key]}>
          <dt className="text-[0.7rem] uppercase tracking-wide text-muted">
            <span className="hidden sm:inline">{SEGMENT_NAMES[s.key]}</span>
            <span className="sm:hidden" aria-hidden="true">
              {SEGMENT_NAMES[s.key].slice(0, 4)}
            </span>
            <span className="sr-only sm:hidden">{SEGMENT_NAMES[s.key]}</span>
          </dt>
          <dd className="mt-0.5">
            <span className="block h-1.5 overflow-hidden rounded bg-primary/10" aria-hidden="true">
              <span
                className="ea-bar block h-full rounded bg-(--aw-color-primary-strong)"
                style={{ width: `${Math.round(s.value * 100)}%`, '--i': idx } as CSSProperties}
              />
            </span>
            <span className="sr-only">{Math.round(s.value * 100)} percent. </span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

const ASK_LABEL: Record<string, string> = {
  suggested: 'On the shortlist',
  contacted: 'Asked',
  accepted: 'Said yes',
  declined: 'Said no',
};

const often = (n: number) => (n === 1 ? 'once' : `${n} times`);

/** What someone has actually led, by title, so you can see their classes at a glance. */
function History({ c, type }: { c: Candidate; type: string }) {
  const [all, setAll] = useState(false);
  const same = c.history.filter((h) => h.sameType);
  const typed = type !== '';
  const shown = all || !typed ? c.history : same;
  if (!c.history.length) return null;
  const when = (h: HistoryItem) =>
    [h.led > 0 && `led ${often(h.led)}`, h.assisted > 0 && `helped ${often(h.assisted)}`].filter(Boolean).join(', ');
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer text-muted">
        {typed
          ? `What they have led (${same.length} in ${type}, ${c.history.length} in all)`
          : `What they have led (${c.history.length})`}
      </summary>
      {shown.length === 0 && <p className="mt-1 text-xs text-muted">Nothing in {type}.</p>}
      <ul className="mt-1 space-y-0.5">
        {shown.map((h) => (
          <li key={h.title}>
            <span className="font-medium">{h.title}</span>{' '}
            <span className="text-xs text-muted">
              {h.scope}
              {(all || !typed) && ` · ${h.type}`} · {when(h)}, last in {h.last}
            </span>
          </li>
        ))}
      </ul>
      {typed && c.history.length > same.length && (
        <button type="button" onClick={() => setAll(!all)} className={`${linkBtn} mt-1`}>
          {all ? `Only ${type}` : `Show all ${c.history.length}`}
        </button>
      )}
    </details>
  );
}

function CandidateCard({
  c,
  busy,
  type,
  venueLabel,
  onShortlist,
  onExpert,
  onOpen,
  onSaidNo,
  onAway,
  onBack,
  index,
}: {
  c: Candidate;
  index: number;
  busy: boolean;
  type: string;
  venueLabel: (id: string) => string;
  onShortlist: () => void;
  onExpert: () => void;
  onOpen: () => void;
  onSaidNo: () => void;
  onAway: (months: number) => void;
  onBack: () => void;
}) {
  const why = c.segments.map((s) => s.detail).filter(Boolean);
  return (
    <li
      style={{ '--i': index } as CSSProperties}
      className="ea-rise rounded-xl border border-gray-200 p-3 dark:border-gray-700"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <button
              type="button"
              onClick={onOpen}
              className="text-left font-semibold hover:text-primary hover:underline"
            >
              {c.person.name}
            </button>
            <PersonTags person={c.person} />
          </p>
          {c.place && <p className="text-xs text-muted">Near {c.place}</p>}
        </div>
        <div className="text-right">
          <p className="font-heading text-2xl leading-none tabular-nums" aria-label={`Fit ${c.total} out of 100`}>
            {c.total}
          </p>
          <p className="text-[0.7rem] uppercase tracking-wide text-muted">fit</p>
        </div>
      </div>
      <FitBars c={c} />
      <p className="mt-2 text-sm text-muted">
        {why.length ? why.join(' · ') : type ? `No history with ${type} yet.` : 'No history to show yet.'}
      </p>
      {c.staffNote && (
        <p className="text-xs text-muted">{c.staffNote}. A small plus when people are otherwise alike.</p>
      )}
      <History c={c} type={type} />
      {c.declinedElsewhere.length > 0 && (
        <p className="text-xs text-muted">
          Said no for{' '}
          {c.declinedElsewhere
            .map((o) => [o.venue_id ? venueLabel(o.venue_id) : null, o.plan_date, o.slot].filter(Boolean).join(', '))
            .join('; ')}
        </p>
      )}
      {c.lastContacted && !c.ask && <p className="text-xs text-muted">Contacted {c.lastContacted}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
        {c.unavailable && (
          <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs">
            {c.unavailable.snooze_until ? `Unavailable until ${c.unavailable.snooze_until}` : 'Unavailable'}
          </span>
        )}
        {c.ask ? (
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs ${c.ask.status === 'declined' ? 'bg-amber-500/15' : 'bg-primary/10'}`}
          >
            {ASK_LABEL[c.ask.status] ?? c.ask.status}
          </span>
        ) : (
          !c.unavailable && (
            <button type="button" disabled={busy} onClick={onShortlist} className={secondaryBtn + ' px-3 py-1 text-sm'}>
              Shortlist
            </button>
          )
        )}
        {!c.unavailable && c.ask?.status !== 'declined' && (
          <button type="button" disabled={busy} onClick={onSaidNo} className={linkBtn}>
            Said no
          </button>
        )}
        {c.unavailable || c.ask?.status === 'declined' ? (
          <button type="button" disabled={busy} onClick={onBack} className={linkBtn}>
            Back in play
          </button>
        ) : (
          <details className="relative">
            <summary className={`${linkBtn} cursor-pointer list-none`}>Unavailable…</summary>
            <span className="absolute left-0 z-10 mt-1 flex w-max flex-col gap-1 rounded-lg border border-gray-200 bg-(--aw-color-bg-page) p-2 shadow dark:border-gray-700">
              {[
                [3, 'For 3 months'],
                [6, 'For 6 months'],
                [12, 'For a year'],
              ].map(([m, label]) => (
                <button key={m} type="button" disabled={busy} onClick={() => onAway(m as number)} className={linkBtn}>
                  {label}
                </button>
              ))}
            </span>
          </details>
        )}
        {type && (
          <button type="button" disabled={busy} onClick={onExpert} className={linkBtn}>
            {c.expert ? `Remove expert mark for ${type}` : `Mark as an expert in ${type}`}
          </button>
        )}
      </div>
    </li>
  );
}

export default function StaffView({
  data,
  query,
  onQuery,
  onChanged,
  goTo,
}: {
  data: Data;
  query: string;
  onQuery: (q: string) => void;
  onChanged: () => Promise<void>;
  goTo: (v: View, id?: number) => void;
}) {
  const b = useMemo(() => briefFromQuery(query), [query]);
  const [filters, setFilters] = useState<StaffFilters>(DEFAULT_STAFF_FILTERS);
  const [weights, setWeights] = useState<Weights>(DEFAULT_STAFF_WEIGHTS);
  const [showAll, setShowAll] = useState(false);
  const act = useAction(onChanged);
  const now = today();

  const [adding, setAdding] = useState(false);
  const [venueName, setVenueName] = useState('');
  const [venueAddress, setVenueAddress] = useState('');
  const venues = useMemo(() => venueOptions(sites, data.venues ?? [], data.events), [data.venues, data.events]);
  const venueLabel = (id: string) => venues.find((v) => v.id === id)?.name ?? id;

  const set = (patch: Partial<Brief>) => {
    setShowAll(false);
    onQuery(briefToQuery({ ...b, ...patch }));
  };
  const pickVenue = (value: string) => {
    if (value === '__new') return setAdding(true);
    set({ venue: value || null });
  };
  // Any one of venue, date, and type is enough to search. With none, there is nothing to rank by.
  const chosen = b.venue !== null || b.date !== null || b.type !== '';
  const coverage = (
    <CoverageView
      data={data}
      eventId={b.event ?? null}
      onEvent={(id) => set({ event: id })}
      onFind={(type, event) => set({ type, venue: event.site_id ?? b.venue, date: event.start_date ?? b.date })}
      onChanged={onChanged}
      goTo={goTo}
    />
  );
  const slot = slotLabel(b) || null;
  const venue = venues.find((v) => v.id === b.venue && v.lat !== null) as { lat: number; lng: number } | undefined;
  const miles = useMemo(() => milesTo(data.locations, venue), [data.locations, venue]);
  const candidates = useMemo(
    () => (chosen ? candidatesFor(data, b, weights, filters, now, miles) : []),
    [data, b, weights, filters, now, chosen, miles]
  );
  // How many people the type filter is leaving out, so it never hides them without saying so.
  const leftOut = useMemo(
    () =>
      chosen && b.type && !filters.showEveryone
        ? candidatesFor(data, b, weights, { ...filters, showEveryone: true }, now, miles).length - candidates.length
        : 0,
    [data, b, weights, filters, now, chosen, miles, candidates.length]
  );
  const depth = useMemo(() => benchDepth(data, now), [data, now]);
  const [show, setShow] = useState<'open' | 'accepted' | 'declined' | 'all'>('open');
  const allAsks = (data.outreach ?? []).filter((o) => o.goal === 'staff_slot');
  // Answered asks from past events pile up, so by default only the ones still waiting are shown.
  const asks = allAsks.filter(
    (o) =>
      show === 'all' || (show === 'open' ? o.status === 'suggested' || o.status === 'contacted' : o.status === show)
  );
  const askLabel = (o: Outreach) =>
    [o.slot, o.venue_id ? venueLabel(o.venue_id) : null, o.plan_date].filter(Boolean).join(' · ') || 'No details';
  const nameOf = (id: number) => data.people.find((p) => p.id === id)?.name ?? 'Someone';
  const shown = showAll ? candidates : candidates.slice(0, FIRST);
  const topDepth = Math.max(...depth.map((d) => d.ready), 1);
  const used: SegmentKey[] = [
    'experience',
    'availability',
    ...(b.venue ? ['nearness' as const] : []),
    ...(b.date ? ['timing' as const] : []),
  ];

  const shortlist = (personId: number) =>
    act.run(() =>
      createOutreach({
        person_id: personId,
        goal: 'staff_slot',
        status: 'suggested',
        venue_id: b.venue,
        plan_date: b.date,
        slot,
      })
    );

  const move = (o: Outreach, status: string) =>
    act.run(() =>
      saveOutreach(o.id, {
        person_id: o.person_id,
        goal: 'staff_slot',
        status,
        contacted_on: status === 'contacted' ? now : o.contacted_on,
        venue_id: o.venue_id,
        plan_date: o.plan_date,
        slot: o.slot,
      })
    );

  // Said no: kept as a declined ask, so the answer is on record and the person drops out of the list.
  const saidNo = (c: Candidate) =>
    c.ask &&
    text(c.ask.venue_id) === text(b.venue) &&
    text(c.ask.plan_date) === text(b.date) &&
    text(c.ask.slot) === b.type
      ? move(c.ask, 'declined')
      : act.run(() =>
          createOutreach({
            person_id: c.person.id,
            goal: 'staff_slot',
            status: 'declined',
            contacted_on: now,
            venue_id: b.venue,
            plan_date: b.date,
            slot,
          })
        );
  // Unavailable for a while: a snooze, which the engagement lists already respect.
  const away = (personId: number, months: number) => {
    const until = new Date(`${now}T00:00:00Z`);
    until.setUTCMonth(until.getUTCMonth() + months);
    return act.run(() =>
      createOutreach({
        person_id: personId,
        goal: 'invite_lead',
        status: 'snoozed',
        snooze_until: until.toISOString().slice(0, 10),
        note: 'Marked unavailable while staffing',
      })
    );
  };
  const back = (c: Candidate) =>
    act.run(async () => {
      if (c.unavailable) await deleteOutreach(c.unavailable.id);
      if (c.ask?.status === 'declined') await deleteOutreach(c.ask.id);
    });

  const chips: {
    key: 'ledHere' | 'mentorsOnly' | 'includeAway' | 'showEveryone';
    label: string;
  }[] = [
    ...(b.venue ? [{ key: 'ledHere' as const, label: 'Has led at this venue' }] : []),
    ...(b.type ? [{ key: 'showEveryone' as const, label: `Include people new to ${b.type}` }] : []),
    { key: 'mentorsOnly', label: 'Mentors only' },
    { key: 'includeAway', label: 'Include unavailable people' },
  ];
  // How many people each "include" chip would bring back, so a chip says what it is hiding.
  const bringsBack = useMemo(() => {
    const out: Partial<Record<(typeof chips)[number]['key'], number>> = {};
    if (!chosen) return out;
    for (const key of ['includeAway'] as const) {
      if (!filters[key])
        out[key] = candidatesFor(data, b, weights, { ...filters, [key]: true }, now, miles).length - candidates.length;
    }
    return out;
  }, [data, b, weights, filters, now, chosen, miles, candidates.length]);

  return (
    <div>
      {coverage}

      <div className="mb-5 flex flex-wrap items-end gap-x-4 gap-y-3 rounded-xl border border-gray-200 p-3 text-sm dark:border-gray-700">
        <label className="block">
          <span className="mb-1 block text-muted">Type</span>
          <select id="staff-type" value={b.type} onChange={(e) => set({ type: e.target.value })} className={inputCls}>
            <option value="">{b.kind === 'coordination' ? 'Any program' : 'Any type'}</option>
            {(b.kind === 'coordination' ? (data.coordinationTypes ?? []) : data.activityTypes).map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-muted">Kind</span>
          <select
            id="staff-kind"
            value={b.kind ?? ''}
            onChange={(e) => {
              const kind = (e.target.value || null) as SlotKind | null;
              // The Type list changes with the kind (programs, or subjects), so a type from the other list goes.
              const programs = data.coordinationTypes ?? [];
              const keep = kind === 'coordination' ? programs.includes(b.type) : !programs.includes(b.type);
              set({ kind, ...(keep ? {} : { type: '' }) });
            }}
            className={inputCls}
          >
            <option value="">Any kind</option>
            {KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-muted">Venue</span>
          <select
            id="staff-venue"
            value={b.venue ?? ''}
            onChange={(e) => pickVenue(e.target.value)}
            className={`${inputCls} max-w-56`}
          >
            <option value="">Any venue</option>
            {venues.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
            <option value="__new">Add a venue…</option>
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-muted">Date</span>
          <input
            id="staff-date"
            type="date"
            value={b.date ?? ''}
            onChange={(e) => set({ date: e.target.value || null })}
            className={inputCls}
          />
        </label>
        {chosen && (
          <button type="button" onClick={() => onQuery('')} className={`${linkBtn} pb-2`}>
            Clear
          </button>
        )}
      </div>
      {adding && (
        <form
          className="mb-5 flex flex-wrap items-end gap-x-4 gap-y-3 rounded-xl border border-gray-200 p-3 text-sm dark:border-gray-700"
          onSubmit={async (e) => {
            e.preventDefault();
            const { ok, value } = await act.run(() =>
              createVenue({ name: venueName.trim(), address: venueAddress.trim() })
            );
            if (ok && value) {
              setAdding(false);
              setVenueName('');
              setVenueAddress('');
              set({ venue: value.id });
            }
          }}
        >
          <label className="block">
            <span className="mb-1 block text-muted">Venue name</span>
            <input value={venueName} onChange={(e) => setVenueName(e.target.value)} className={inputCls} />
          </label>
          <label className="block">
            <span className="mb-1 block text-muted">Address</span>
            <input
              value={venueAddress}
              placeholder="609 Geigel Hill Rd, Ottsville, PA"
              onChange={(e) => setVenueAddress(e.target.value)}
              className={`${inputCls} w-80 max-w-full`}
            />
          </label>
          <button
            type="submit"
            disabled={act.busy || !venueName.trim() || !venueAddress.trim()}
            className={secondaryBtn + ' px-3 py-1'}
          >
            Add venue
          </button>
          <button type="button" onClick={() => setAdding(false)} className={linkBtn}>
            Cancel
          </button>
        </form>
      )}

      <div className="grid gap-5 lg:grid-cols-[1fr_22rem]">
        <div>
          {!chosen && (
            <div className="grid gap-3 sm:grid-cols-3">
              {(
                [
                  ['staff-type', 'Type', 'Who has led it'],
                  ['staff-venue', 'Venue', 'Who led or lives near'],
                  ['staff-date', 'Date', 'Who led that time of year'],
                ] as const
              ).map(([id, name, hint]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => document.getElementById(id)?.focus()}
                  className="rounded-xl border border-dashed border-gray-300 px-4 py-5 text-left hover:border-primary dark:border-gray-600"
                >
                  <span className="block font-heading text-lg">{name}</span>
                  <span className="block text-sm text-muted">{hint}</span>
                </button>
              ))}
            </div>
          )}
          {chosen && (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                {chips.map(({ key, label }) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={filters[key]}
                    onClick={() => setFilters({ ...filters, [key]: !filters[key] })}
                    className={`rounded-full border px-3 py-1 text-sm ${
                      filters[key]
                        ? 'border-transparent bg-(--aw-color-primary-strong) text-white'
                        : 'border-gray-300 text-muted hover:text-default dark:border-gray-600'
                    }`}
                  >
                    {label}
                    {!filters[key] && bringsBack[key] ? (
                      <span className="ml-1.5 tabular-nums opacity-70">+{bringsBack[key]}</span>
                    ) : null}
                  </button>
                ))}
              </div>
              {b.venue && miles.size > 0 && (
                <label className="mb-3 flex flex-wrap items-center gap-2 text-sm text-muted">
                  Live within
                  <select
                    value={filters.maxMiles ?? 0}
                    onChange={(e) => setFilters({ ...filters, maxMiles: Number(e.target.value) || null })}
                    className={inputCls}
                  >
                    <option value={0}>any distance</option>
                    {[25, 50, 100, 200].map((m) => (
                      <option key={m} value={m}>
                        {m} miles
                      </option>
                    ))}
                  </select>
                  of {venueLabel(b.venue)}. People with no known location stay in.
                </label>
              )}
              <details className="mb-3 text-sm">
                <summary className="cursor-pointer text-muted">Adjust the ranking</summary>
                <div className="mt-2 space-y-3">
                  <div
                    className="flex h-3 overflow-hidden rounded bg-primary/10"
                    role="img"
                    aria-label={`Share of the fit: ${used.map((k) => `${SEGMENT_NAMES[k]} ${weights[k]}`).join(', ')}`}
                  >
                    {used.map((k, i) => (
                      <span
                        key={k}
                        title={`${SEGMENT_NAMES[k]}: ${SEGMENT_HINT[k]}`}
                        className="block h-full border-r border-(--aw-color-bg-page) last:border-r-0"
                        style={{
                          width: `${
                            (weights[k] /
                              Math.max(
                                used.reduce((n, u) => n + weights[u], 0),
                                1
                              )) *
                            100
                          }%`,
                          opacity: 1 - i * 0.2,
                          background: 'var(--aw-color-primary-strong)',
                        }}
                      />
                    ))}
                  </div>
                  <div className="grid gap-x-5 gap-y-2 sm:grid-cols-2">
                    {used.map((k) => (
                      <label key={k} className="block" title={SEGMENT_HINT[k]}>
                        <span className="flex justify-between text-muted">
                          {SEGMENT_NAMES[k]}
                          <span className="tabular-nums text-default">{weights[k]}</span>
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={10}
                          step={0.5}
                          value={weights[k]}
                          onChange={(e) => setWeights({ ...weights, [k]: Number(e.target.value) })}
                          className="w-full"
                        />
                      </label>
                    ))}
                  </div>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                    <dt className="font-semibold uppercase tracking-wide text-muted">Always out</dt>
                    <dd>Asked not to be contacted</dd>
                    <dt className="font-semibold uppercase tracking-wide text-muted">Until included</dt>
                    <dd>Unavailable (hiatus, inactive, said no, set aside), no history in the type</dd>
                  </dl>
                </div>
              </details>
              <ErrorNote message={act.error} />
              <p className="mb-2 text-sm text-muted" aria-live="polite">
                {candidates.length} {candidates.length === 1 ? 'person' : 'people'}
                {b.type ? ` for ${b.type}` : ''}
                {b.venue ? ` at ${venueLabel(b.venue)}` : ''}
                {b.date ? ` on ${b.date}` : ''}
                {leftOut > 0 && (
                  <>
                    {'. '}
                    <button
                      type="button"
                      onClick={() => setFilters({ ...filters, showEveryone: true })}
                      className={linkBtn}
                    >
                      Show {leftOut} more with no history in {b.type}
                    </button>
                  </>
                )}
              </p>
              {candidates.length === 0 && (
                <p className="rounded-xl border border-gray-200 px-3 py-8 text-center text-muted dark:border-gray-700">
                  No one matches. Try turning off a filter.
                </p>
              )}
              <ul className="space-y-3">
                {shown.map((c, i) => (
                  <CandidateCard
                    key={c.person.id}
                    index={i}
                    c={c}
                    busy={act.busy}
                    type={b.type}
                    venueLabel={venueLabel}
                    onShortlist={() => shortlist(c.person.id)}
                    onExpert={() =>
                      act.run(async () => {
                        if (c.expert) await unmarkExpert(c.expert.id);
                        else await markExpert(c.person.id, b.type);
                      })
                    }
                    onOpen={() => goTo('people', c.person.id)}
                    onSaidNo={() => saidNo(c)}
                    onAway={(months) => away(c.person.id, months)}
                    onBack={() => back(c)}
                  />
                ))}
              </ul>
              {candidates.length > shown.length && (
                <button type="button" onClick={() => setShowAll(true)} className={`${linkBtn} mt-3`}>
                  Show all {candidates.length}
                </button>
              )}
            </>
          )}
        </div>

        <aside className="space-y-5">
          <section aria-label="Asks" className="rounded-xl border border-gray-200 p-3 dark:border-gray-700">
            <h2 className="font-heading text-heading text-lg">Who you are asking</h2>
            <p className="mb-2 text-xs text-muted">Everyone you have shortlisted or asked, from any search.</p>
            {allAsks.length > 0 && (
              <label className="mb-2 flex items-center gap-2 text-sm text-muted">
                Show
                <select value={show} onChange={(e) => setShow(e.target.value as typeof show)} className={inputCls}>
                  <option value="open">Waiting for an answer</option>
                  <option value="accepted">Said yes</option>
                  <option value="declined">Said no</option>
                  <option value="all">Everyone</option>
                </select>
              </label>
            )}
            {allAsks.length === 0 && <p className="text-sm text-muted">No one yet. Shortlist someone from the list.</p>}
            {allAsks.length > 0 && asks.length === 0 && <p className="text-sm text-muted">No one here.</p>}
            {(['accepted', 'contacted', 'suggested', 'declined'] as const).map((status) => {
              const rows = asks.filter((o) => o.status === status);
              if (!rows.length) return null;
              return (
                <div key={status} className="mt-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">{ASK_LABEL[status]}</h3>
                  <ul className="mt-1 space-y-1.5">
                    {rows.map((o) => (
                      <li key={o.id} className="rounded-lg bg-primary/5 px-2 py-1.5 text-sm">
                        <span className="font-medium">{nameOf(o.person_id)}</span>
                        <span className="block text-xs text-muted">
                          {askLabel(o)}
                          {o.contacted_on && ` · asked ${o.contacted_on}`}
                        </span>
                        <span className="mt-1 flex flex-wrap gap-x-3">
                          {status === 'suggested' && (
                            <button
                              type="button"
                              disabled={act.busy}
                              onClick={() => move(o, 'contacted')}
                              className={linkBtn}
                            >
                              Mark asked
                            </button>
                          )}
                          {status === 'contacted' && (
                            <>
                              <button
                                type="button"
                                disabled={act.busy}
                                onClick={() => move(o, 'accepted')}
                                className={linkBtn}
                              >
                                Said yes
                              </button>
                              <button
                                type="button"
                                disabled={act.busy}
                                onClick={() => move(o, 'declined')}
                                className={linkBtn}
                              >
                                Said no
                              </button>
                            </>
                          )}
                          {status === 'accepted' && (
                            <button type="button" onClick={() => goTo('events')} className={linkBtn}>
                              Record the role
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={act.busy}
                            onClick={() => act.run(() => deleteOutreach(o.id))}
                            aria-label={`Remove ${nameOf(o.person_id)} from the list`}
                            className={linkBtn}
                          >
                            Remove
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </section>

          <section aria-label="Bench depth" className="rounded-xl border border-gray-200 p-3 dark:border-gray-700">
            <h2 className="font-heading text-heading text-lg">Bench depth</h2>
            <p className="mb-2 text-xs text-muted">
              Active people who led each type in the last five years; the darker part of a bar is mentors. Thinnest
              first. Click a type to staff it.
            </p>
            <ul className="space-y-1">
              {depth.map((d, i) => (
                <li key={d.type}>
                  <button
                    type="button"
                    aria-pressed={b.type === d.type}
                    onClick={() => set({ type: b.type === d.type ? '' : d.type })}
                    className="grid w-full grid-cols-[6.5rem_1fr_auto] items-center gap-2 rounded px-1 py-0.5 text-left text-sm hover:bg-primary/5"
                  >
                    <span className={b.type === d.type ? 'font-semibold text-primary' : ''}>{d.type}</span>
                    <span className="h-2.5 overflow-hidden rounded bg-primary/10" aria-hidden="true">
                      <span
                        className={`ea-bar flex h-full overflow-hidden rounded ${d.ready < 3 ? 'bg-amber-500' : 'bg-(--aw-color-primary-strong)'}`}
                        style={{ width: `${(d.ready / topDepth) * 100}%`, '--i': i } as CSSProperties}
                      >
                        {d.mentors > 0 && (
                          <span className="h-full bg-black/35" style={{ width: `${(d.mentors / d.ready) * 100}%` }} />
                        )}
                      </span>
                    </span>
                    <span className="tabular-nums text-muted">
                      <strong className="text-default">{d.ready}</strong>
                      {d.mentors > 0 && ` (${d.mentors} ${d.mentors === 1 ? 'mentor' : 'mentors'})`}
                      {d.ready < 3 && <span className="sr-only"> (thin)</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
