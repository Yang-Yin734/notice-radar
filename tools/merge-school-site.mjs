/**
 * 把一所学校的公开归档与另一份归档做只增不减的 union 合并。
 *
 * 两个调用方共用这一份逻辑，避免规则漂移：
 *   1. GitHub Actions 同步整站前：公开站现有 <校>.json + 本轮生成的 <校>.json
 *      （tools/preserve-site-schools.mjs 对全部学校做，节点先发布的数据不被整站同步盖掉）；
 *   2. 广州节点发布时：公开站现有 <校>.json + 节点 history.json/runs.json
 *      （节点抓到的每所学校都发布，不再只发电子科大；公开站还没有的学校用
 *      --school-id/--name 合成空基线，--aliases 处理标识码与短 id 的对应）。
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
import { collapseDuplicateNotices, contentCore, fixNoticeDate, sameEvent } from '../src/core/normalize.ts';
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
  // 日期修正采用新值：incoming 已过 fixNoticeDate，existing 的错年日期不能靠
  // union「只增不减」活下去。id 不变，微信水位线/已读收藏不受影响。
  const fixedExisting = fixNoticeDate(existing);
  const fixedIncoming = fixNoticeDate({ ...incoming, firstSeenAt: existing.firstSeenAt ?? incoming.firstSeenAt });
  if (fixedIncoming.date && fixedIncoming.date !== merged.date) merged.date = fixedIncoming.date;
  else if (fixedExisting.date !== merged.date) merged.date = fixedExisting.date;
  if (fixedIncoming.title && fixedIncoming.title.length >= 4) merged.title = fixedIncoming.title;
  else merged.title = fixedExisting.title;
  if (!merged.date && (fixedExisting.dateSuspect || fixedIncoming.dateSuspect)) {
    merged.dateSuspect = fixedExisting.dateSuspect || fixedIncoming.dateSuspect;
  }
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
    (item.school === incoming.school && item.url && item.url === incoming.url && (item.date || item.dateSuspect) && (item.date || item.dateSuspect) === (incoming.date || incoming.dateSuspect)),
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

function validate(base, merged, allowedLost = new Set()) {
  if (!base?.school || !Array.isArray(base.items)) throw new Error('base 不是单校 JSON（缺 school/items）');
  const ids = merged.items.map((item) => item.id);
  if (new Set(ids).size !== ids.length) throw new Error('合并结果出现重复 id，中止');
  const mergedIds = new Set(ids);
  const lost = base.items.filter((item) => !mergedIds.has(item.id) && !allowedLost.has(item.id));
  if (lost.length) throw new Error(`合并会丢失 ${lost.length} 条已有归档，中止`);
  if (merged.total !== merged.items.length || merged.total < base.items.length - allowedLost.size) {
    throw new Error('合并条数校验失败，中止');
  }
  if (merged.items.some((item) => item.school !== base.school)) throw new Error('合并结果混入其他学校条目，中止');
  const bySourceTotal = merged.bySource.reduce((sum, row) => sum + row.count, 0);
  const unitsTotal = merged.units.reduce((sum, row) => sum + row.count, 0);
  if (bySourceTotal !== merged.total || unitsTotal !== merged.total) throw new Error('合并聚合计数不一致，中止');
}

export function mergeSchoolData(baseInput, incomingInput, incomingChecks = {}, now = new Date(), options = {}) {
  const base = clone(baseInput);
  // 同一所学校在不同链路可能用不同 id：抓取配置里写学校标识码（如安徽大学
  // 4134010357），公开站目录用 curated 短 id（ahu）。aliases 是这所学校的其他
  // id，合并时统一改写成 base.school，避免同一所学校拆成两份归档。
  const aliases = new Set((options.aliases ?? []).filter((a) => a && a !== base.school));
  const isThisSchool = (school) => school === base.school || aliases.has(school);
  const incomingItems = Array.isArray(incomingInput?.items) ? incomingInput.items : [];
  // 基线存量先自愈：错年日期/日期块标题在合并入口就纠正，
  // 否则 union 只增不减会把错误条目一轮轮带回来，永远收敛不了。
  const fixedBase = clone(base.items ?? []).map((item) =>
    fixNoticeDate(isThisSchool(item.school) && item.school !== base.school ? { ...item, school: base.school } : item),
  );
  // 错年版与修正版已并存的，折叠成一条（保留更早 id）；被折叠掉的 id 是
  // 唯一允许从归档消失的，validate 据此放行，其余丢失仍中止发布。
  const items = collapseDuplicateNotices(fixedBase);
  const keptIds = new Set(items.map((item) => item.id));
  const collapsedIds = new Set(fixedBase.filter((item) => !keptIds.has(item.id)).map((item) => item.id));
  const addedIds = [];

  // 匹配索引：逐条线性扫 sameEvent 在大校（上千条）上是 O(n²)，
  // 776 校发布曾逼近 5 分钟超时。按 id / 内容核建索引，只比同核候选。
  const byId = new Map(items.map((item) => [item.id, item]));
  const byCore = new Map();
  const byUrl = new Map();
  const indexItem = (item) => {
    byId.set(item.id, item);
    const core = contentCore(item.title);
    const list = byCore.get(core);
    if (list) list.push(item);
    else byCore.set(core, [item]);
    if (item.url) {
      const urls = byUrl.get(item.url);
      if (urls) urls.push(item);
      else byUrl.set(item.url, [item]);
    }
  };
  for (const item of items) indexItem(item);
  const findIndexed = (incoming) => {
    const byIdHit = byId.get(incoming.id);
    if (byIdHit) return byIdHit;
    const candidates = [
      ...(byCore.get(contentCore(incoming.title)) ?? []),
      ...(incoming.url ? byUrl.get(incoming.url) ?? [] : []),
    ];
    return candidates.find((item) =>
      sameEvent(item, incoming) ||
      (item.school === incoming.school && item.url && item.url === incoming.url && (item.date || item.dateSuspect) && (item.date || item.dateSuspect) === (incoming.date || incoming.dateSuspect)),
    );
  };

  for (const raw of incomingItems) {
    if (!raw?.id || !isThisSchool(raw.school)) continue;
    const incoming = fixNoticeDate({ ...clone(raw), school: base.school, unit: raw.unit || unitOf(raw.sourceName) });
    const match = findIndexed(incoming);
    if (match) {
      Object.assign(match, mergeItem(match, incoming));
    } else {
      items.push(incoming);
      indexItem(incoming);
      addedIds.push(incoming.id);
    }
  }

  items.sort((a, b) =>
    String(b.date ?? '').localeCompare(String(a.date ?? '')) ||
    timeOf(b.firstSeenAt) - timeOf(a.firstSeenAt) ||
    String(a.id).localeCompare(String(b.id)),
  );

  // sourceCatalog 同样只增不减：节点先发布的新校目录可能是空的（base 是合成的），
  // Actions 后生成的目录要能补进来；反过来节点学院源目录也不能被校级目录盖掉。
  const catalogById = new Map();
  for (const entry of [...(base.sourceCatalog ?? []), ...(incomingInput?.sourceCatalog ?? [])]) {
    if (entry?.id) catalogById.set(entry.id, clone(entry));
  }
  const sourceCatalog = [...catalogById.values()];
  const { bySource, units } = aggregates(items, sourceCatalog);
  const checksFromIncoming = { ...(incomingInput?.sourceChecks ?? {}), ...incomingChecks };
  const sourceChecks = mergeChecks(base.sourceChecks ?? {}, checksFromIncoming);

  const merged = {
    school: base.school,
    name: base.name || incomingInput?.name || base.school,
    province: base.province || incomingInput?.province || '',
    city: base.city || incomingInput?.city || '',
    generatedAt: base.generatedAt,
    total: items.length,
    bySource,
    units,
    sourceCatalog,
    sourceChecks,
    items,
  };
  validate(base, merged, collapsedIds);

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
  for (const required of ['incoming', 'out-json', 'out-feed']) {
    if (!args[required]) throw new Error(`缺少 --${required}=路径`);
  }
  const aliases = (args.aliases ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  let base;
  if (args.base && fs.existsSync(args.base)) {
    base = readJson(args.base);
  } else if (args['school-id'] && args.name) {
    // 公开站还没有这所学校（节点先抓到、Actions 还没生成过）：合成一份空归档做
    // union 基线。条数护栏照常：合并结果为 0 时下面直接报错，不发布空学校。
    base = {
      school: args['school-id'],
      name: args.name,
      province: args.province ?? '',
      city: args.city ?? '',
      generatedAt: '1970-01-01T00:00:00.000Z',
      total: 0,
      bySource: [],
      units: [],
      sourceCatalog: [],
      sourceChecks: {},
      items: [],
    };
  } else {
    throw new Error('缺少 --base=路径（或用 --school-id/--name 合成空基线）');
  }
  const incoming = readJson(args.incoming);
  let checks = {};
  if (args.runs) {
    const runs = readJson(args.runs);
    const prefixes = [base.school, ...aliases].map((id) => `${id}:`);
    checks = Object.fromEntries(
      Object.entries(runs.checks ?? {})
        .filter(([key]) => prefixes.some((p) => key.startsWith(p)))
        .map(([key, value]) => [key.slice(key.indexOf(':') + 1), value]),
    );
  }
  const now = args.now ? new Date(args.now) : new Date();
  if (!Number.isFinite(now.getTime())) throw new Error('--now 不是合法时间');
  const { data, summary } = mergeSchoolData(base, incoming, checks, now, { aliases });
  if (data.total === 0) throw new Error(`${base.school} 合并后 0 条，拒绝发布空学校`);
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
