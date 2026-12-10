/**
 * Copy the Sveltia CMS bundle from node_modules into public/admin/ so the
 * admin page serves it same-origin at a version pinned by package.json
 * (updated via Dependabot) instead of a floating CDN URL.
 *
 * Since v5.4 the bundle lazy-loads features from a sibling `chunks/` directory
 * and, if that is missing, silently falls back to unpkg.com at runtime. Copy
 * the chunks too so the admin stays fully same-origin.
 *
 * Runs via the predev/prebuild npm scripts. The copies are gitignored.
 */

import { cp, copyFile, rm } from 'node:fs/promises';

const src = new URL('../node_modules/@sveltia/cms/dist/sveltia-cms.js', import.meta.url);
const dest = new URL('../public/admin/sveltia-cms.js', import.meta.url);

const chunksSrc = new URL('../node_modules/@sveltia/cms/dist/chunks/', import.meta.url);
const chunksDest = new URL('../public/admin/chunks/', import.meta.url);

await copyFile(src, dest);
await rm(chunksDest, { recursive: true, force: true });
await cp(chunksSrc, chunksDest, { recursive: true });
console.log('copy-sveltia-cms: copied sveltia-cms.js and chunks/ to public/admin/');
