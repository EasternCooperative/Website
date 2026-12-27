export type TuitionTier = { label?: string; amount: string; note?: string };
export type PricingTier = { label?: string; fullWeekend?: string; note?: string };
export type Accommodation = {
  name: string;
  description?: string;
  tiers: { label: string; amount: string; childAmount?: string }[];
};

export type EventSectionsInput = {
  date: Date;
  endDate?: Date;
  fee?: string;
  tuition?: TuitionTier[];
  accommodations?: Accommodation[];
  pricing?: PricingTier[];
  classes?: unknown[];
  cognitoFormId?: string;
  zeffyFormUrl?: string;
  registrationUrl?: string;
  registrationDeadline?: Date;
  showCancellationPolicy?: boolean;
  cancellationCutoffDate?: Date;
};

export type JumpLink = { href: string; label: string };
export type RegisterMode = 'cognito' | 'zeffy' | 'url' | 'none';
export type TuitionDisplay = 'card' | 'table' | 'none';

export type EventSections = {
  isPast: boolean;
  registrationClosed: boolean;
  pricingRows: PricingTier[];
  offerRows: PricingTier[];
  hasCosts: boolean;
  hasClasses: boolean;
  hasEmbeddedForm: boolean;
  jumpLinks: JumpLink[];
  showJumpNav: boolean;
  registerMode: RegisterMode;
  tuitionDisplay: TuitionDisplay;
  tuitionHasLabels: boolean;
  cancellationCutoff: Date | null;
};

// "Free" and non-numeric amounts count as 0; "$1,200" → 1200; "$885*" → 885;
// ranges like "$50–75" take the first number.
function parsePrice(amount: string | undefined): number {
  const m = amount?.replace(/,/g, '').match(/\d+(\.\d+)?/);
  return m ? Number(m[0]) : 0;
}

function formatPrice(n: number): string {
  return n === 0 ? 'Free' : `$${n.toLocaleString('en-US')}`;
}

export function computeEventSections(data: EventSectionsInput, now = new Date()): EventSections {
  const isPast = (data.endDate ?? data.date) < now;
  // Callers pass `now` as a calendar date, so the deadline day itself is still open.
  const registrationClosed = isPast || (!!data.registrationDeadline && data.registrationDeadline < now);

  const pricingRows = (data.pricing ?? []).filter((p) => p.label);
  // JSON-LD Offers need a flat list of priced tiers. Events with a simple age-based
  // price table use `pricing` directly. Events priced by tuition and/or a residential
  // accommodations breakdown don't need a second, redundant `pricing` array just to
  // feed structured data — derive offer rows from whichever of those is present
  // instead, so there's exactly one place each event's price lives.
  // Residential events charge tuition AND room & board, so each offer is a room tier
  // plus tuition: adults pay the highest tuition row, children the lowest.
  const tuitionValues = (data.tuition ?? []).map((t) => parsePrice(t.amount));
  const offerRows: PricingTier[] =
    pricingRows.length > 0
      ? pricingRows
      : data.tuition?.length && data.accommodations?.length
        ? data.accommodations.flatMap((a) =>
            a.tiers.flatMap((t) => {
              const rows: PricingTier[] = [
                {
                  label: `${a.name}, ${t.label}`,
                  fullWeekend: formatPrice(parsePrice(t.amount) + Math.max(...tuitionValues)),
                },
              ];
              if (t.childAmount) {
                rows.push({
                  label: `${a.name}, ${t.label} (child)`,
                  fullWeekend: formatPrice(parsePrice(t.childAmount) + Math.min(...tuitionValues)),
                });
              }
              return rows;
            })
          )
        : data.tuition?.length
          ? data.tuition.map((t) => ({ label: t.label ?? 'Tuition', fullWeekend: t.amount, note: t.note }))
          : (data.accommodations ?? []).flatMap((a) =>
              a.tiers.map((t) => ({ label: `${a.name} — ${t.label}`, fullWeekend: t.amount }))
            );

  const hasCosts = !!(data.fee || data.tuition?.length || data.accommodations?.length || pricingRows.length);
  const hasClasses = !!data.classes?.length;
  const hasEmbeddedForm = !registrationClosed && !!(data.cognitoFormId || data.zeffyFormUrl);

  const jumpLinks: JumpLink[] = [
    hasCosts && { href: '#costs', label: 'Costs' },
    hasClasses && { href: '#schedule', label: 'Schedule' },
    hasEmbeddedForm && { href: '#registration', label: 'Register' },
  ].filter(Boolean) as JumpLink[];

  const showJumpNav = jumpLinks.length >= 2;

  let registerMode: RegisterMode = 'none';
  if (!registrationClosed) {
    if (data.cognitoFormId) registerMode = 'cognito';
    else if (data.zeffyFormUrl) registerMode = 'zeffy';
    else if (data.registrationUrl) registerMode = 'url';
  }

  const tuitionCount = data.tuition?.length ?? 0;
  let tuitionDisplay: TuitionDisplay = 'none';
  if (tuitionCount === 1) tuitionDisplay = 'card';
  else if (tuitionCount > 1) tuitionDisplay = 'table';

  // Only meaningful when display === 'table'
  const tuitionHasLabels = tuitionDisplay === 'table' && !!data.tuition?.some((t) => t.label);

  let cancellationCutoff: Date | null = null;
  if (data.cancellationCutoffDate) {
    cancellationCutoff = data.cancellationCutoffDate;
  } else if (data.showCancellationPolicy) {
    cancellationCutoff = new Date(data.date);
    cancellationCutoff.setUTCDate(cancellationCutoff.getUTCDate() - 21);
  }

  return {
    isPast,
    registrationClosed,
    pricingRows,
    offerRows,
    hasCosts,
    hasClasses,
    hasEmbeddedForm,
    jumpLinks,
    showJumpNav,
    registerMode,
    tuitionDisplay,
    tuitionHasLabels,
    cancellationCutoff,
  };
}
