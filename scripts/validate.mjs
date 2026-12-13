#!/usr/bin/env node
// Validate registry entries: JSON schema, file location, duplicates and (optionally) GitHub metadata.
// Usage: node scripts/validate.mjs [--remote] [registry/<category>/<id>.json ...]
//   no files  -> validate every entry
//   --remote  -> also query the GitHub API (repo exists, not archived, not a fork of an existing entry)
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, SCHEMA_PATH, listEntryFiles, readJson, validateSchema, gh, parseRepoUrl, appendSummary, TAXONOMY } from './lib.mjs';

const args = process.argv.slice(2);
const remote = args.includes('--remote');
const requested = args.filter((a) => !a.startsWith('--')).map((a) => a.replace(/\\/g, '/'));
const schema = readJson(SCHEMA_PATH);
const all = listEntryFiles();
const targets = requested.length ? requested.filter((f) => f.startsWith('registry/') && f.endsWith('.json')) : all;

const problems = new Map(); // file -> string[]
const warn = new Map();
const add = (map, file, msg) => map.set(file, [...(map.get(file) || []), msg]);

// Index every entry by repo for duplicate detection
const byRepo = new Map();
for (const f of all) {
  const e = readJson(join(ROOT, f), null);
  const key = e?.repo?.toLowerCase();
  if (key) byRepo.set(key, [...(byRepo.get(key) || []), f]);
}

const categories = new Set(TAXONOMY.map(([id]) => id));

for (const file of targets) {
  const abs = join(ROOT, file);
  if (!existsSync(abs)) continue; // deleted in this change
  let entry;
  try {
    entry = readJson(abs);
  } catch (e) {
    add(problems, file, `JSON 解析失败：${e.message}`);
    continue;
  }
  for (const err of validateSchema(entry, schema)) add(problems, file, err);

  const parts = file.split('/');
  if (parts.length !== 3) add(problems, file, '文件必须位于 registry/<category>/<owner>__<repo>.json');
  const [, category, fname] = parts;
  if (!categories.has(category)) add(problems, file, `未知分类目录 "${category}"`);
  if (entry.category && entry.category !== category) add(problems, file, `category 字段 "${entry.category}" 与所在目录 "${category}" 不一致`);
  const repo = parseRepoUrl(entry.repo);
  if (!repo) add(problems, file, 'repo 必须是 https://github.com/<owner>/<repo>');
  else {
    const expectedId = `${repo.owner}__${repo.name}`;
    if (entry.id !== expectedId) add(problems, file, `id 应为 "${expectedId}"`);
    if (fname !== `${expectedId}.json`) add(problems, file, `文件名应为 "${expectedId}.json"`);
  }
  const dups = byRepo.get(entry.repo?.toLowerCase()) || [];
  if (dups.length > 1) add(problems, file, `仓库重复登记：${dups.join(', ')}`);
  if (!entry.recipe && entry.status !== 'needs-recipe') add(warn, file, '没有 recipe，建议把 status 设为 needs-recipe');

  if (remote && repo) {
    const r = await gh(`/repos/${repo.owner}/${repo.name}`);
    if (r.status === 404) add(problems, file, '仓库不存在或不是公开仓库');
    else if (r.ok) {
      if (r.json.archived) add(warn, file, '仓库已归档（archived），后续不会有更新');
      if (r.json.full_name.toLowerCase() !== `${repo.owner}/${repo.name}`.toLowerCase()) {
        add(problems, file, `仓库已更名为 ${r.json.full_name}，请使用新地址`);
      }
      if (r.json.fork) add(warn, file, `这是 ${r.json.parent?.full_name || '其它仓库'} 的 fork，请确认不是重复项目`);
      if (!r.json.license) add(warn, file, '仓库没有声明开源许可证');
    } else add(warn, file, `GitHub API 返回 HTTP ${r.status}，跳过远程检查`);
  }
}

const lines = [`## 组件条目校验`, '', `检查了 ${targets.length} 个条目。`, ''];
for (const [f, list] of problems) lines.push(`### [错误] ${f}`, ...list.map((m) => `- ${m}`), '');
for (const [f, list] of warn) lines.push(`### [提醒] ${f}`, ...list.map((m) => `- ${m}`), '');
if (!problems.size) lines.push('全部通过。');
const report = lines.join('\n');
console.log(report);
appendSummary(report);
process.exit(problems.size ? 1 : 0);
