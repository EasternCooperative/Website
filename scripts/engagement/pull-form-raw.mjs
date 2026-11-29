#!/usr/bin/env node
// Pulls every entry of ONE Cognito form, once, with all of its fields, into a private cache.
//
//   node scripts/engagement/pull-form-raw.mjs --form 126 [--gap 50]
//
// Entries hold names, emails, and other personal details, so the cache lives in the private
// export folder (owner-only), never in the repository. Every request goes through the shared
// budget (scripts/lib/cognito-budget.mjs), so this stops before a cap is crossed. Rerunning
// reads the cache and asks about nothing it already knows.

import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeGet } from '../lib/cognito-api.mjs';
import { budget } from '../lib/cognito-budget.mjs';
import { pullRaw } from '../lib/cognito-raw-pull.mjs';

const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const formId = opt('form');
if (!/^\d+$/.test(formId ?? '')) {
  console.error('Give the form number: --form 126');
  process.exit(1);
}
const gap = Number(opt('gap', 50));
const home = os.homedir();
const dir = path.join(home, 'Documents/ECRS/engagement-export/cognito');
const file = path.join(dir, `form-${formId}-raw.json`);
mkdirSync(dir, { recursive: true, mode: 0o700 });

let cache;
try {
  cache = JSON.parse(readFileSync(file, 'utf8'));
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
  cache = { formId, entries: {}, misses: [], complete: false };
}
if (cache.complete) {
  console.log(`Form ${formId} is already cached in ${file}. Nothing to ask Cognito.`);
  process.exit(0);
}

const token =
  process.env.COGNITO_API_KEY ?? readFileSync(path.join(home, '.config/ecrs/cognito-api.key'), 'utf8').trim();
const before = budget.used.month;
console.log(`Cognito requests recorded this month before this run: ${before}.`);
const save = (c) => {
  writeFileSync(file, JSON.stringify(c), { mode: 0o600 });
  chmodSync(file, 0o600);
};
try {
  const r = await pullRaw(makeGet(token), cache, { gap, save });
  console.log(`Done: ${r.found} entries (highest number ${r.highest}), ${r.requests} requests this run.`);
  console.log(`Month total now ${budget.used.month}. Cache: ${file} (personal details: keep out of the repo).`);
} catch (e) {
  save(cache);
  console.error(`${e.message}\nProgress is saved; rerunning resumes without re-asking.`);
  process.exit(1);
}
