/**
 * 把一所学校的公开归档与另一份归档做只增不减的 union 合并。
 *
 * 两个调用方共用这一份逻辑，避免规则漂移：
 *   1. GitHub Actions 同步整站前：公开站现有 uestc.json + 本轮生成的 uestc.json；
 *   2. 广州节点发布时：公开站现有 uestc.json + 节点 history.json/runs.json。
 *
 * 合并口径：
 *   - 已有条目一条不删；同 id 合并字段；
 *   - id 不同但 sameEvent（内容核相同 + 日期差 ≤2 天）或同 URL 同日期，视为同一件事，
 *     保留已有条目的 id/来源，把 alsoIn 并集、firstSeenAt 取较早者；
 *   - total/bySource/units 重算，sourceCatalog 原样保留；
 *   - sourceChecks 逐源取 checkedAt 较新的一份，lastSuccessAt 取两者较晚者。
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { sameEvent } from '../src/core/normalize.ts';
import { renderRssFeed } from '../src/core/feed.ts';

function unitOf(sourceName) {
  const head = String(sourceName ?? '').split('·')[0]?.trim();
  return head || '其它';
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])]));
  }
  return value;
}

function hash(value) {
  return createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
}

function timeOf(value) {
  const ms = Date.parse(value ?? '');
  return Number.isFinite(ms) ? ms : -Infinity;
}

function earlier(a, b) {
  if (!a) return b;
  if (!b) return a;
  return timeOf(a) <= timeOf(b) ? a : b;
}

function later(a, b) {
  if (!a) return b;
  if (!b) return a;
  return timeOf(a) >= timeOf(b) ? a : b;
}

function mergeItem(existing, incoming) {
  const merged = { ...existing };
  const alsoIn = new Set([...(existing.alsoIn ?? []), ...(incoming.alsoIn ?? [])]);
  if (incoming.sourceName && incoming.sourceName !== existing.sourceName) alsoIn.add(incoming.sourceName);
  alsoIn.delete(existing.sourceName);
  merged.alsoIn = [...alsoIn];

  const firstSeenAt = earlier(existing.firstSeenAt, incoming.firstSeenAt);
  if (firstSeenAt) merged.firstSeenAt = firstSeenAt;

  for (const field of ['tag', 'category', 'tier', 'deadline']) {
    if (incoming[field] != null && incoming[field] !== '' && (merged[field] == null || merged[field] === '' || field === 'tier')) {
      merged[field] = incoming[field];
    }
  }
  merged.unit = existing.unit || unitOf(existing.sourceName);
  return merged;
}

function findMatch(items, incoming) {
  const byId = items.find((item) => item.id === incoming.id);
  if (byId) return byId;
  return items.find((item) =>
    sameEvent(item, incoming) ||
    (item.school === incoming.school && item.url && item.url === incoming.url && item.date && item.date === incoming.date),
  );
}

function mergeChecks(baseChecks = {}, incomingChecks = {}) {
  const out = {};
  for (const sourceId of new Set([...Object.keys(baseChecks), ...Object.keys(incomingChecks)])) {
    const base = baseChecks[sourceId];
    const incoming = incomingChecks[sourceId];
    if (!base) { out[sourceId] = clone(incoming); continue; }
    if (!incoming) { out[sourceId] = clone(base); continue; }
    const newest = timeOf(incoming.checkedAt) >= timeOf(base.checkedAt) ? incoming : base;
    out[sourceId] = {
      ...clone(newest),
      lastSuccessAt: later(base.lastSuccessAt, incoming.lastSuccessAt),
    };
  }
  return out;
}

function aggregates(items, sourceCatalog = []) {
  const bySource = [];
  for (const item of items) {
    let row = bySource.find((entry) => entry.sourceId === item.sourceId);
    if (!row) {
      row = { sourceId: item.sourceId, sourceName: item.sourceName, count: 0 };
      bySource.push(row);
    }
    row.count += 1;
  }

  const units = [];
  for (const name of new Set(sourceCatalog.map((source) => source.unit || unitOf(source.name)))) {
    units.push({ id: name, name, sources: [], count: 0 });
  }
  for (const item of items) {
    const name = item.unit || unitOf(item.sourceName);
    let unit = units.find((entry) => entry.name === name);
    if (!unit) {
      unit = { id: name, name, sources: [], count: 0 };
      units.push(unit);
    }
    if (item.sourceName && !unit.sources.includes(item.sourceName)) unit.sources.push(item.sourceName);
    unit.count += 1;
  }
  units.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh'));
  return { bySource, units };
}

function validate(base, merged) {
  if (!base?.school || !Array.isArray(base.items)) throw new Error('base 不是单校 JSON（缺 school/items）');
  const ids = merged.items.map((item) => item.id);
  if (new Set(ids).size !== ids.length) throw new Error('合并结果出现重复 id，中止');
  const mergedIds = new Set(ids);
  const lost = base.items.filter((item) => !mergedIds.has(item.id));
  if (lost.length) throw new Error(`合并会丢失 ${lost.length} 条已有归档，中止`);
  if (merged.total !== merged.items.length || merged.total < base.items.length) {
    throw new Error('合并条数校验失败，中止');
  }
  if (merged.items.some((item) => item.school !== base.school)) throw new Error('合并结果混入其他学校条目，中止');
  const bySourceTotal = merged.bySource.reduce((sum, row) => sum + row.count, 0);
  const unitsTotal = merged.units.reduce((sum, row) => sum + row.count, 0);
  if (bySourceTotal !== merged.total || unitsTotal !== merged.total) throw new Error('合并聚合计数不一致，中止');
}

export function mergeSchoolData(baseInput, incomingInput, incomingChecks = {}, now = new Date()) {
  const base = clone(baseInput);
  const incomingItems = Array.isArray(incomingInput?.items) ? incomingInput.items : [];
  const items = clone(base.items ?? []);
  const addedIds = [];

  for (const raw of incomingItems) {
    if (!raw?.id || raw.school !== base.school) continue;
    const incoming = { ...clone(raw), unit: raw.unit || unitOf(raw.sourceName) };
    const match = findMatch(items, incoming);
    if (match) {
      Object.assign(match, mergeItem(match, incoming));
    } else {
      items.push(incoming);
      addedIds.push(incoming.id);
    }
  }

  items.sort((a, b) =>
    String(b.date ?? '').localeCompare(String(a.date ?? '')) ||
    timeOf(b.firstSeenAt) - timeOf(a.firstSeenAt) ||
    String(a.id).localeCompare(String(b.id)),
  );

  const sourceCatalog = clone(base.sourceCatalog ?? incomingInput?.sourceCatalog ?? []);
  const { bySource, units } = aggregates(items, sourceCatalog);
  const checksFromIncoming = { ...(incomingInput?.sourceChecks ?? {}), ...incomingChecks };
  const sourceChecks = mergeChecks(base.sourceChecks ?? {}, checksFromIncoming);

  const merged = {
    school: base.school,
    name: base.name,
    province: base.province ?? '',
    city: base.city ?? '',
    generatedAt: base.generatedAt,
    total: items.length,
    bySource,
    units,
    sourceCatalog,
    sourceChecks,
    items,
  };
  validate(base, merged);

  const semantic = { ...merged };
  delete semantic.generatedAt;
  const baseSemantic = { ...base };
  delete baseSemantic.generatedAt;
  const changed = hash(semantic) !== hash(baseSemantic);
  if (changed) merged.generatedAt = now.toISOString();

  return {
    data: merged,
    summary: {
      school: merged.school,
      total: merged.total,
      baseTotal: base.items.length,
      addedIds,
      changed,
      changedItems: hash(items) !== hash(base.items),
      changedChecks: hash(sourceChecks) !== hash(base.sourceChecks ?? {}),
      semanticHash: hash(semantic),
      itemsHash: hash(items),
      checksHash: hash(sourceChecks),
      generatedAt: merged.generatedAt,
    },
  };
}

export function renderSchoolFeed(data) {
  return renderRssFeed(
    {
      title: `${data.name} · 校园通知雷达`,
      link: 'https://yang-yin734.github.io/notice-radar-site/',
      feedUrl: `https://yang-yin734.github.io/notice-radar-site/feeds/${data.school}.xml`,
      description: `${data.name}公开通知自动归档订阅源（RSS 2.0）`,
      generatedAt: data.generatedAt,
    },
    data.items,
    80,
  );
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeAtomic(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, file);
}

function parseArgs(argv) {
  const out = {};
  for (const arg of argv) {
    if (arg === '--dry-run') out.dryRun = true;
    else if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq < 0) throw new Error(`参数缺少 =：${arg}`);
      out[arg.slice(2, eq)] = arg.slice(eq + 1);
    } else throw new Error(`未知参数：${arg}`);
  }
  return out;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  for (const required of ['base', 'incoming', 'out-json', 'out-feed']) {
    if (!args[required]) throw new Error(`缺少 --${required}=路径`);
  }
  const base = readJson(args.base);
  const incoming = readJson(args.incoming);
  let checks = {};
  if (args.runs) {
    const runs = readJson(args.runs);
    checks = Object.fromEntries(
      Object.entries(runs.checks ?? {})
        .filter(([key]) => key.startsWith(`${base.school}:`))
        .map(([key, value]) => [key.slice(base.school.length + 1), value]),
    );
  }
  const now = args.now ? new Date(args.now) : new Date();
  if (!Number.isFinite(now.getTime())) throw new Error('--now 不是合法时间');
  const { data, summary } = mergeSchoolData(base, incoming, checks, now);
  if (!args.dryRun) {
    writeAtomic(args['out-json'], `${JSON.stringify(data, null, 1)}\n`);
    writeAtomic(args['out-feed'], renderSchoolFeed(data));
  }
  process.stdout.write(`${JSON.stringify(summary)}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`✗ ${error?.message ?? error}`);
    process.exit(1);
  }
}
