#!/usr/bin/env node
// Merge trial-build results into status/verified.json.
// Usage: node scripts/record-verified.mjs trial-results.json
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { VERIFIED_PATH, readJson } from './lib.mjs';

const file = process.argv[2] || 'trial-results.json';
if (!existsSync(file)) {
  console.log('no trial results');
  process.exit(0);
}
let results = readJson(file, []);
if (!Array.isArray(results)) results = [results];
const verified = readJson(VERIFIED_PATH, {});
const at = new Date().toISOString().slice(0, 10);
for (const r of results) {
  if (r.skipped) { delete verified[r.id]; continue; }
  verified[r.id] = { ok: Boolean(r.ok), version: r.version || '', at, message: String(r.message || '').slice(0, 200) };
}
const sorted = Object.fromEntries(Object.keys(verified).sort().map((k) => [k, verified[k]]));
mkdirSync(dirname(VERIFIED_PATH), { recursive: true });
writeFileSync(VERIFIED_PATH, JSON.stringify(sorted, null, 2) + '\n');
console.log(`recorded ${results.length} results`);
