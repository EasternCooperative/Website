import { useId } from 'react';
import { STEP_YEARS, TARGET_LABELS, type JourneyRow, type StepDetail } from './model';

/**
 * Where one person is on the path: attended, volunteered, led an activity, led a class,
 * each with the year it first happened, plus event staff, serving on a committee or the board, and the
 * step they are aiming for. A filled dot is reached, a ring is not yet, a dashed ring is the
 * target. The words carry the meaning, so it reads without color.
 */
export default function JourneyStrip({
  row,
  details = {},
}: {
  row: JourneyRow;
  /** What is behind a pill (by step id), shown on hover or keyboard focus. */
  details?: Partial<Record<string, StepDetail>>;
}) {
  const uid = useId();
  const steps = [
    ...STEP_YEARS.map((s) => ({
      id: s.id as string,
      label: s.label,
      year: row[s.key] as number | null,
      reached: row[s.key] !== null,
    })),
    {
      id: 'staff',
      label: 'Event staff',
      year: row.first_staff_year,
      reached: row.staff_led > 0,
    },
    {
      id: 'serving',
      label: row.on_board_now ? 'On the board' : 'Serving',
      year: row.first_service_year,
      reached: row.service_terms > 0,
    },
  ];
  const aimed = row.target === 'committee' || row.target === 'board' ? 'serving' : row.target;
  return (
    <ol aria-label="Journey" className="mt-3 flex flex-wrap gap-x-1 gap-y-2">
      {steps.map((s, i) => {
        const target = !s.reached && s.id === aimed;
        const detail = s.reached ? details[s.id] : undefined;
        return (
          <li key={s.id} className="group relative flex items-center gap-1">
            {i > 0 && <span aria-hidden="true" className="mx-0.5 h-px w-3 bg-gray-300 dark:bg-gray-600" />}
            <span
              tabIndex={detail ? 0 : undefined}
              aria-describedby={detail ? `${uid}-${s.id}` : undefined}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs focus-visible:outline-2 focus-visible:outline-primary ${
                s.reached
                  ? 'border-transparent bg-primary/15 text-default'
                  : target
                    ? 'border-dashed border-primary text-primary'
                    : 'border-gray-300 text-muted dark:border-gray-600'
              }`}
            >
              <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true" className="shrink-0 text-primary">
                {s.reached ? (
                  <circle cx="5" cy="5" r="4.5" fill="currentColor" />
                ) : (
                  <circle
                    cx="5"
                    cy="5"
                    r="3.8"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.2"
                    strokeDasharray={target ? '2 1.6' : undefined}
                    opacity={target ? 1 : 0.45}
                  />
                )}
              </svg>
              <span>
                {s.label}
                <span className="sr-only">{s.reached ? '' : target ? ', aiming for this' : ', not yet'}</span>
                {s.reached && s.year ? <span className="text-muted"> {s.year}</span> : null}
              </span>
            </span>
            {detail && (
              <span
                role="tooltip"
                id={`${uid}-${s.id}`}
                className="pointer-events-none invisible absolute left-0 top-full z-30 mt-1 w-72 max-w-[80vw] rounded-lg border border-gray-200 bg-page p-2 text-xs shadow-lg group-focus-within:visible group-hover:visible dark:border-gray-700"
              >
                <strong className="block">{detail.heading}</strong>
                <ul className="mt-1 space-y-0.5">
                  {detail.lines.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
                {detail.more > 0 && <span className="mt-1 block text-muted">and {detail.more} more</span>}
              </span>
            )}
          </li>
        );
      })}
      {row.target && <li className="sr-only">Aiming to: {TARGET_LABELS[row.target]}</li>}
    </ol>
  );
}
