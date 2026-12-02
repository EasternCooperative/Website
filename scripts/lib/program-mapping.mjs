// The one list of programs (Evening Sing, Late Night, and so on). Each is coordinated, not led:
// it is recorded as a coordination role (migration 0020), never as a class or activity someone
// leads. The importers and the consolidation script share this so a retired mapping cannot
// come back by a re-run. src/__tests__/program-mapping.test.ts covers it.

import { STAFF_ACTIVITIES } from './event-staff.mjs';

/** The coordination activities, one per program, from the staff importer's list. */
export const PROGRAMS = STAFF_ACTIVITIES.filter((a) => a.scope === 'coordination');

/** The program a name looks like, or null. A suggestion to review, not a verdict. */
export const programFor = (name) => PROGRAMS.find((p) => p.match.test(String(name ?? ''))) ?? null;
