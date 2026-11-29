/** Turning a phone's motion into something the marbles can feel. Pure helpers; the wiring is in MarbleFunnel. */

/** Sideways gravity at full tilt, as a fraction of the downward pull. Enough to slide a pile, never to climb a wall. */
export const MAX_SIDEWAYS = 0.7;
/** Degrees of left/right lean that are ignored, so a phone held "straight" does not drift. */
export const DEAD_ZONE = 4;
/** Degrees of lean for full sideways gravity. */
export const FULL_TILT = 50;
/** Acceleration (m/s², gravity removed) below which movement is just carrying the phone. */
export const SHAKE_FLOOR = 10;
/** Acceleration at which a shake is as strong as it gets. */
export const SHAKE_CEILING = 30;

/** Sideways gravity for a left/right lean in degrees (the `gamma` of a portrait phone). */
export function gravityX(gamma: number | null | undefined): number {
  if (typeof gamma !== 'number' || !Number.isFinite(gamma)) return 0;
  const lean = Math.abs(gamma) - DEAD_ZONE;
  if (lean <= 0) return 0;
  return Math.sign(gamma) * Math.min(1, lean / (FULL_TILT - DEAD_ZONE)) * MAX_SIDEWAYS;
}

type Vec = { x: number | null; y: number | null; z: number | null } | null | undefined;

const magnitude = (v: Vec) => (v && v.x !== null && v.y !== null && v.z !== null ? Math.hypot(v.x, v.y, v.z) : null);

/** 0 for ordinary movement, up to 1 for a hard shake. */
export function shakeStrength(e: { acceleration?: Vec; accelerationIncludingGravity?: Vec }): number {
  const own = magnitude(e.acceleration);
  // Some phones only report the reading with gravity in it; take that away.
  const m = own ?? Math.abs((magnitude(e.accelerationIncludingGravity) ?? 9.8) - 9.8);
  if (!Number.isFinite(m) || m < SHAKE_FLOOR) return 0;
  return Math.min(1, (m - SHAKE_FLOOR) / (SHAKE_CEILING - SHAKE_FLOOR));
}
