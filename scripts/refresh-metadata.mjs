#!/usr/bin/env node
// Daily metadata refresh: stars, last push, latest release, archived. Writes the "meta" block of
// each entry. Requires GITHUB_TOKEN (the default Actions token is enough; 1 request per entry).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, listEntryFiles, readJson, gh, parseRepoUrl } from './lib.mjs';

let changed = 0;
let failed = 0;
for (const file of listEntryFiles()) {
  const abs = join(ROOT, file);
  const entry = readJson(abs);
  const repo = parseRepoUrl(entry.repo);
  if (!repo) continue;
  const r = await gh(`/repos/${repo.owner}/${repo.name}`);
  if (!r.ok) {
    failed++;
    console.warn(`${entry.id}: HTTP ${r.status}`);
    continue;
  }
  const rel = await gh(`/repos/${repo.owner}/${repo.name}/releases/latest`);
  const meta = {
    stars: r.json.stargazers_count ?? 0,
    pushedAt: r.json.pushed_at || '',
    ...(rel.ok && rel.json?.tag_name ? { latestRelease: rel.json.tag_name } : {}),
    archived: Boolean(r.json.archived),
  };
  const before = JSON.stringify({ ...entry.meta, refreshedAt: undefined });
  const after = JSON.stringify({ ...meta, refreshedAt: undefined });
  if (before !== after) {
    entry.meta = { ...meta, refreshedAt: new Date().toISOString().slice(0, 10) };
    if (!entry.license && r.json.license?.spdx_id && r.json.license.spdx_id !== 'NOASSERTION') entry.license = r.json.license.spdx_id;
    writeFileSync(abs, JSON.stringify(entry, null, 2) + '\n');
    changed++;
  }
}
console.log(`metadata refreshed: ${changed} changed, ${failed} failed`);
