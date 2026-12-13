#!/usr/bin/env node
// Rebuild index.json from registry/** and status/verified.json. Deterministic output (sorted) so
// unchanged registries produce byte-identical files.
// Usage: node scripts/build-index.mjs [--check]   (--check exits 1 when index.json is stale)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, VERIFIED_PATH, TAXONOMY, listEntryFiles, readJson } from './lib.mjs';

const verified = readJson(VERIFIED_PATH, {});
const components = [];
for (const file of listEntryFiles()) {
  const e = readJson(join(ROOT, file));
  if (e.status === 'deprecated') continue;
  const v = verified[e.id];
  components.push({
    id: e.id,
    name: e.name,
    repo: e.repo,
    description: e.description,
    category: e.category,
    subcategory: e.subcategory || '',
    tags: e.tags || [],
    license: e.license || '',
    track: e.track || 'release',
    ...(e.pinnedVersion ? { pinnedVersion: e.pinnedVersion } : {}),
    kind: e.recipe?.kind || null,
    status: e.status || (e.recipe ? 'active' : 'needs-recipe'),
    verified: Boolean(v?.ok),
    ...(v?.ok ? { verifiedAt: v.at, verifiedVersion: v.version || '' } : {}),
    stars: e.meta?.stars ?? 0,
    ...(e.meta?.latestRelease ? { latestRelease: e.meta.latestRelease } : {}),
    ...(e.meta?.pushedAt ? { pushedAt: e.meta.pushedAt } : {}),
    archived: Boolean(e.meta?.archived),
    ...(e.recipe ? { recipe: e.recipe } : {}),
    path: file,
  });
}
components.sort((a, b) => a.category.localeCompare(b.category) || b.stars - a.stars || a.id.localeCompare(b.id));

const counts = Object.fromEntries(TAXONOMY.map(([id]) => [id, components.filter((c) => c.category === id).length]));
const index = {
  schemaVersion: 1,
  name: 'Fatestars-Library',
  repo: 'https://github.com/fatestars-com/Fatestars-Library',
  categories: TAXONOMY.map(([id, label]) => ({ id, label, count: counts[id] })),
  total: components.length,
  components,
};
const text = JSON.stringify(index, null, 2) + '\n';
const out = join(ROOT, 'index.json');

if (process.argv.includes('--check')) {
  const current = existsSync(out) ? readFileSync(out, 'utf8') : '';
  if (current !== text) {
    console.error('index.json 已过期，请运行 node scripts/build-index.mjs');
    process.exit(1);
  }
  console.log('index.json 是最新的。');
} else {
  writeFileSync(out, text);
  console.log(`index.json: ${components.length} 个组件`);
}
