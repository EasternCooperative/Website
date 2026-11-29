/** Turning a phone's motion into something the marbles can feel. Pure helpers; the wiring is in MarbleFunnel. */

/** Below this much of gravity along the screen the phone is lying flat, and there is no "down" to follow. */
export const FLAT = 0.3;
/** Within this much sideways of straight down (or up) the marbles just fall straight, so a steady hand does not drift. */
export const SNAP = 0.12;

/** Acceleration (m/s², gravity removed) below which movement is just carrying the phone. */
export const SHAKE_FLOOR = 10;
/** Acceleration at which a shake is as strong as it gets. */
export const SHAKE_CEILING = 30;

/**
 * Which way is down on the screen, from the phone's orientation (the `beta` and `gamma` of a
 * DeviceOrientationEvent) and how far the screen is rotated. Returns a unit vector in canvas
 * terms (x right, y down), so turning the phone upside down gives { x: 0, y: -1 } and the marbles
 * fall toward the top. Null when the phone is flat or the reading is missing; keep the last gravity.
 */
export function gravityFrom(
  beta: number | null | undefined,
  gamma: number | null | undefined,
  angle = 0
): { x: number; y: number } | null {
  if (typeof beta !== 'number' || typeof gamma !== 'number' || !Number.isFinite(beta + gamma)) return null;
  const b = (beta * Math.PI) / 180;
  const g = (gamma * Math.PI) / 180;
  // Gravity in the phone's own frame (x right, y up the screen), from the standard rotation order.
  const dx = Math.sin(g) * Math.cos(b);
  const dy = -Math.sin(b);
  // Rotate into the frame of the page, which turns when the phone is in landscape.
  const turns = (((Math.round((Number.isFinite(angle) ? angle : 0) / 90) % 4) + 4) % 4) as 0 | 1 | 2 | 3;
  const [sx, sy] = [
    [dx, dy],
    [-dy, dx],
    [-dx, -dy],
    [dy, -dx],
  ][turns];
  const x = sx;
  const y = -sy; // canvas y points down
  const m = Math.hypot(x, y);
  if (m < FLAT) return null;
  if (Math.abs(x / m) < SNAP) return { x: 0, y: Math.sign(y) || 1 };
  return { x: x / m, y: y / m };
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
