#!/usr/bin/env node
// Checks a database export for the problems a load can leave behind. Read only, local only.
//
//   node scripts/verify-leadership-data.mjs <ecrs-leadership.sql>
//
// Make the export with `wrangler d1 export ecrs-leadership --remote --output <file>`. Prints
// one line per finding and counts only, never a name. Exits 1 when anything turns up, so run
// it after every load and read what it lists: some findings are known and fine (an event with
// no dated page yet), and the rest should be fixed before the next load.

import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { audit, overlapCount } from './lib/load-checks.mjs';

const file = process.argv[2];
if (!file) {
  console.error('usage: verify-leadership-data.mjs <ecrs-leadership.sql>');
  process.exit(2);
}
const db = new DatabaseSync(':memory:');
db.exec(readFileSync(file, 'utf8'));
const findings = audit(db);
for (const f of findings) console.log(`${f.count}\t${f.check}`);
console.log(
  `${overlapCount(db)}\tperson and event pairs that both lead and coordinate (review: each should be two real jobs)`
);
console.log(findings.length ? `${findings.length} kind(s) of finding.` : 'No findings.');
process.exitCode = findings.length ? 1 : 0;
