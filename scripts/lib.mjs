// Shared helpers for Fatestars-Library scripts. Node >= 20, no dependencies.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const REGISTRY_DIR = join(ROOT, 'registry');
export const SCHEMA_PATH = join(ROOT, 'schema', 'component.schema.json');
export const VERIFIED_PATH = join(ROOT, 'status', 'verified.json');

export const TAXONOMY = [
  ['productivity', '效率工具'],
  ['docs-knowledge', '文档与知识'],
  ['data-viz', '数据与可视化'],
  ['dev-tools', '开发工具'],
  ['ai-agents', 'AI 与智能体'],
  ['design-creative', '设计与创意'],
  ['media-entertainment', '媒体与娱乐'],
  ['games', '游戏'],
  ['system-network', '系统与网络'],
  ['education', '教育与学习'],
];

export function readJson(path, fallback) {
  try {
    return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
  } catch (e) {
    if (fallback !== undefined) return fallback;
    throw e;
  }
}

/** All entry files as repo-relative POSIX paths (registry/<category>/<id>.json). */
export function listEntryFiles() {
  const out = [];
  if (!existsSync(REGISTRY_DIR)) return out;
  for (const cat of readdirSync(REGISTRY_DIR)) {
    const dir = join(REGISTRY_DIR, cat);
    if (!statSync(dir).isDirectory()) continue;
    for (const f of readdirSync(dir)) {
      if (f.endsWith('.json')) out.push(toPosix(relative(ROOT, join(dir, f))));
    }
  }
  return out.sort();
}

export function toPosix(p) {
  return p.split(sep).join('/');
}

/* ---------------- Minimal JSON-Schema (2020-12 subset) validator ---------------- */

function typeOf(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (Number.isInteger(v)) return 'integer';
  return typeof v;
}

function resolveRef(root, ref) {
  if (!ref.startsWith('#/')) throw new Error(`Unsupported $ref ${ref}`);
  return ref
    .slice(2)
    .split('/')
    .reduce((node, key) => node?.[key], root);
}

export function validateSchema(value, schema, root = schema, path = '$') {
  const errors = [];
  const push = (msg) => errors.push(`${path}: ${msg}`);
  if (schema.$ref) return validateSchema(value, resolveRef(root, schema.$ref), root, path);
  if (schema.type) {
    const t = typeOf(value);
    const ok = schema.type === t || (schema.type === 'number' && (t === 'integer' || t === 'number'));
    if (!ok) return [`${path}: 应为 ${schema.type}，实际为 ${t}`];
  }
  if ('const' in schema && value !== schema.const) push(`必须等于 ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value)) push(`取值必须是 ${schema.enum.join(' / ')} 之一，实际为 ${JSON.stringify(value)}`);
  if (typeof value === 'string') {
    if (schema.minLength != null && [...value].length < schema.minLength) push(`长度不能少于 ${schema.minLength}`);
    if (schema.maxLength != null && [...value].length > schema.maxLength) push(`长度不能超过 ${schema.maxLength}`);
    if (schema.pattern && !new RegExp(schema.pattern, 'u').test(value)) push(`不符合格式 ${schema.pattern}`);
  }
  if (Array.isArray(value)) {
    if (schema.maxItems != null && value.length > schema.maxItems) push(`最多 ${schema.maxItems} 项`);
    if (schema.uniqueItems && new Set(value.map((v) => JSON.stringify(v))).size !== value.length) push('存在重复项');
    if (schema.items) value.forEach((v, i) => errors.push(...validateSchema(v, schema.items, root, `${path}[${i}]`)));
  }
  if (typeOf(value) === 'object') {
    for (const k of schema.required || []) if (!(k in value)) push(`缺少必填字段 "${k}"`);
    const props = schema.properties || {};
    for (const [k, v] of Object.entries(value)) {
      if (props[k]) errors.push(...validateSchema(v, props[k], root, `${path}.${k}`));
      else if (schema.additionalProperties === false) push(`不允许的字段 "${k}"`);
      else if (typeof schema.additionalProperties === 'object') errors.push(...validateSchema(v, schema.additionalProperties, root, `${path}.${k}`));
    }
  }
  for (const sub of schema.allOf || []) {
    if (sub.if) {
      const matches = validateSchema(value, sub.if, root, path).length === 0;
      if (matches && sub.then) errors.push(...validateSchema(value, sub.then, root, path));
      else if (!matches && sub.else) errors.push(...validateSchema(value, sub.else, root, path));
    } else {
      errors.push(...validateSchema(value, sub, root, path));
    }
  }
  return errors;
}

/* ---------------- GitHub API ---------------- */

export async function gh(path, { method = 'GET', body, token = process.env.GITHUB_TOKEN } = {}) {
  const res = await fetch(path.startsWith('http') ? path : `https://api.github.com${path}`, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'fatestars-library',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* non-json */
  }
  return { status: res.status, ok: res.ok, json, text };
}

export function parseRepoUrl(url) {
  const m = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(String(url || '').trim());
  return m ? { owner: m[1], name: m[2], url: `https://github.com/${m[1]}/${m[2]}` } : null;
}

export function appendSummary(markdown) {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) {
    import('node:fs').then(({ appendFileSync }) => appendFileSync(file, markdown + '\n'));
  }
}

export async function setOutput(name, value) {
  const file = process.env.GITHUB_OUTPUT;
  if (!file) return;
  const { appendFileSync } = await import('node:fs');
  const delim = `EOF_${Math.random().toString(36).slice(2)}`;
  appendFileSync(file, `${name}<<${delim}\n${value}\n${delim}\n`);
}
