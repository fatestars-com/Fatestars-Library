#!/usr/bin/env node
// Convert a "submit-component" issue into a registry entry file.
// Reads the issue from $GITHUB_EVENT_PATH and sets step outputs:
//   mode   = pr | needs-recipe | duplicate | invalid
//   path   = registry/<category>/<id>.json (mode=pr)
//   id, repo, message (markdown reply for the issue)
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { ROOT, SCHEMA_PATH, readJson, validateSchema, listEntryFiles, parseRepoUrl, setOutput, gh, TAXONOMY } from './lib.mjs';

const event = readJson(process.env.GITHUB_EVENT_PATH || process.argv[2]);
const issue = event.issue;
const body = String(issue?.body || '');

/** Issue forms render each field as "### <label>\n\n<value>". */
function sections(md) {
  const out = {};
  const parts = md.split(/^###\s+/m).slice(1);
  for (const p of parts) {
    const nl = p.indexOf('\n');
    const label = p.slice(0, nl).trim();
    let value = p.slice(nl + 1).trim();
    if (value === '_No response_') value = '';
    out[label] = value;
  }
  return out;
}

const s = sections(body);
const pick = (...keys) => {
  for (const [label, v] of Object.entries(s)) if (keys.some((k) => label.includes(k))) return v;
  return '';
};
const repoUrl = (pick('仓库地址', 'Repository').match(/https:\/\/github\.com\/[^\s)]+/) || [''])[0];
const reason = pick('推荐理由', 'Reason');
const rawEntry = pick('条目', 'Entry');
const repo = parseRepoUrl(repoUrl);

async function done(mode, extra = {}) {
  await setOutput('mode', mode);
  for (const [k, v] of Object.entries(extra)) await setOutput(k, v);
  console.log(mode, extra);
  process.exit(0);
}

if (!repo) {
  await done('invalid', { message: '没有识别到有效的 GitHub 仓库地址（需要形如 https://github.com/owner/repo）。请编辑 issue 后机器人会重新处理。' });
}

for (const f of listEntryFiles()) {
  const e = readJson(join(ROOT, f), {});
  if (e.repo?.toLowerCase() === repo.url.toLowerCase()) {
    await done('duplicate', { path: f, message: `这个仓库已经在组件库中了：\`${f}\`。如需更新配方，请直接对该文件提交 PR。` });
  }
}

let entry = null;
const jsonText = (rawEntry.match(/```(?:json)?\s*([\s\S]*?)```/) || [null, rawEntry])[1].trim();
if (jsonText) {
  try {
    entry = JSON.parse(jsonText);
  } catch (e) {
    await done('invalid', { message: `组件条目 JSON 解析失败：${e.message}` });
  }
}

if (!entry?.recipe?.kind) {
  await done('needs-recipe', {
    repo: repo.url,
    message:
      '感谢推荐！这个提交还没有构建配方（recipe），已加上 `needs-recipe` 标签。\n\n' +
      '任何人都可以认领：在 Fatestars 桌面端打开「组件库 → 待认领」，让 AI 在本地构建成功后一键提交 PR（PR 描述中会自动带上 `Closes #' +
      issue.number +
      '`）。',
  });
}

// Normalise and validate the submitted entry
const meta = await gh(`/repos/${repo.owner}/${repo.name}`);
entry.id = `${repo.owner}__${repo.name}`;
entry.repo = repo.url;
entry.$schema = '../../schema/component.schema.json';
if (!entry.name) entry.name = repo.name;
if (!entry.description && meta.ok) entry.description = meta.json.description || repo.name;
if (!entry.license && meta.ok && meta.json.license?.spdx_id) entry.license = meta.json.license.spdx_id;
if (reason && !entry.reason) entry.reason = reason.slice(0, 500);
entry.submittedBy = issue.user?.login || entry.submittedBy || 'unknown';
entry.status = 'pending-review';
delete entry.meta;
if (!TAXONOMY.some(([id]) => id === entry.category)) entry.category = 'productivity';

const errors = validateSchema(entry, readJson(SCHEMA_PATH));
if (errors.length) {
  await done('invalid', { message: '组件条目没有通过校验：\n\n' + errors.map((e) => `- ${e}`).join('\n') });
}

const path = `registry/${entry.category}/${entry.id}.json`;
const ORDER = ['$schema', 'id', 'name', 'repo', 'description', 'category', 'tags', 'license', 'track', 'pinnedVersion', 'homepage', 'submittedBy', 'reason', 'status', 'recipe'];
entry = Object.fromEntries([...ORDER.filter((k) => k in entry).map((k) => [k, entry[k]]), ...Object.entries(entry).filter(([k]) => !ORDER.includes(k))]);
mkdirSync(dirname(join(ROOT, path)), { recursive: true });
writeFileSync(join(ROOT, path), JSON.stringify(entry, null, 2) + '\n');
await done('pr', { path, id: entry.id, repo: repo.url, message: '' });
