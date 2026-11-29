#!/usr/bin/env node
// Builds offers SQL from a cached call-for-leaders form.
//
//   node scripts/engagement/build-offers.mjs --form 126 --event-id 12 --people db-people.json [--decisions review.csv]
//
// Reads ~/Documents/ECRS/engagement-export/cognito/form-<n>-raw.json (no Cognito requests) and
// writes offers-<n>.sql and offers-<n>-review.csv beside it. Leaders it cannot match are
// imported with no person and listed in the review file: fill in `match:<person id>` or
// `skip` in its `decision` column and rerun with --decisions. The SQL is rerunnable.
// Rehearse it on a local copy of production, and ask before applying it to the real one.

import { readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { csv, norm, parseCsv } from '../lib/leadership-history.mjs';
import { matchLeaders, offerStatements, proposalsFrom } from '../lib/offers-import.mjs';

const args = process.argv.slice(2);
const opt = (name) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined);
const form = opt('form');
const eventId = Number(opt('event-id'));
if (!/^\d+$/.test(form ?? '') || !Number.isInteger(eventId) || eventId < 1 || !opt('people')) {
  console.error(
    'Usage: --form 126 --event-id <event id in the database> --people db-people.json [--decisions review.csv]'
  );
  process.exit(1);
}
const dir = path.join(os.homedir(), 'Documents/ECRS/engagement-export/cognito');
const cache = JSON.parse(readFileSync(path.join(dir, `form-${form}-raw.json`), 'utf8'));
if (!cache.complete) console.warn('Warning: the pull did not finish, so some entries may be missing.');
const people = JSON.parse(readFileSync(path.resolve(opt('people')), 'utf8'));
const decisions = {};
if (opt('decisions')) {
  const [head, ...lines] = parseCsv(readFileSync(path.resolve(opt('decisions')), 'utf8'));
  const col = (n) => head.indexOf(n);
  for (const l of lines) if (l[col('decision')]) decisions[norm(l[col('name')])] = l[col('decision')].trim();
}

const { rows, review } = matchLeaders(proposalsFrom(cache), people, decisions);
const sqlFile = path.join(dir, `offers-${form}.sql`);
writeFileSync(sqlFile, offerStatements(eventId, rows).join('\n') + '\n', { mode: 0o600 });
const reviewFile = path.join(dir, `offers-${form}-review.csv`);
writeFileSync(
  reviewFile,
  ['name,email,decision', ...review.map((r) => [r.name, r.email, r.decision].map(csv).join(','))].join('\n') + '\n',
  { mode: 0o600 }
);
const matched = rows.filter((r) => r.personId !== null).length;
console.log(`${rows.length} offers: ${matched} matched to a person, ${rows.length - matched} not.`);
console.log(`${review.length} leaders to review in ${reviewFile}`);
console.log(`SQL: ${sqlFile} (rehearse locally first; names and emails are private)`);
