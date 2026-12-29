#!/usr/bin/env bash
# 常驻节点 · 把节点抓到的每所学校数据发布到公开站
# （data/schools/<id>.json + feeds/<id>.xml + dashboard-data.json + 选校目录 index.json）。
#
# 为什么单独一个 timer，而不是挂在 poll 后面：
#   抓取成功与发布成功是两件事。发布失败不能把抓取判红，抓取失败也不该挡住
#   上一轮已抓到的数据上站。这里每 5 分钟独立跑，靠 flock 互斥、靠语义哈希幂等。
#
# 发布哪些学校：以节点 history.json 里实际抓到的学校为准自动发现
# （电子科大 + poll-math.sh 的浏览器源学校，如华东师大、安徽大学），
# 以后 poll 配置加了学校不用改这里。抓取配置里写学校标识码的
# （如安徽大学 4134010357），按 curated.json 映射到公开站短 id（ahu）发布。
#
# 安全边界：
#   - 只用一把仅对 notice-radar-site 可写的部署密钥（与读私有源码仓的密钥分离）；
#     GitHub 部署密钥是仓库级写权限，没有路径级限制——本脚本只 add 下面列出的
#     数据文件，version.json/APK 不碰；
#   - site checkout 放在 DATA_DIR（仓库外），不会污染 /opt/notice-radar 的 git pull；
#   - 合并走 tools/merge-school-site.mjs：公开归档只增不减（union），
#     条数校验不过不推；dashboard/index 只刷本节点学校的条目，其余原样保留；
#   - 条目变化立刻发；只有 sourceChecks 变新时最多每 10 分钟发一次心跳，
#     避免 checkedAt 每 5 分钟变一次就产生一个提交。
#
# 手动跑：sudo -u radar bash /opt/notice-radar/deploy/publish-site.sh
# 只看将要发布什么：... publish-site.sh --dry-run
set -euo pipefail

APP_DIR="${APP_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
DATA_DIR="${DATA_DIR:-/var/lib/notice-radar}"
SITE_DIR="${NOTICE_RADAR_SITE_DIR:-$DATA_DIR/site}"
SITE_REMOTE="${NOTICE_RADAR_SITE_REMOTE:-git@github.com:Yang-Yin734/notice-radar-site.git}"
SITE_KEY="${NOTICE_RADAR_SITE_KEY:-$DATA_DIR/.ssh/notice-radar-site-deploy}"
STATE_FILE="${NOTICE_RADAR_PUBLISH_STATE:-$DATA_DIR/publish-state.json}"
HISTORY_FILE="${NOTICE_RADAR_HISTORY:-$DATA_DIR/history.json}"
RUNS_FILE="${NOTICE_RADAR_RUNS:-$DATA_DIR/runs.json}"
DRY_RUN=0
FORCE=0
CHECK_ONLY=0

while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1; shift ;;
    --force) FORCE=1; shift ;;
    --check) CHECK_ONLY=1; shift ;;
    *) echo "未知参数：$1" >&2; exit 2 ;;
  esac
done

mkdir -p "$DATA_DIR"
exec 9>"$DATA_DIR/publish.lock"
if ! flock -n 9; then
  echo "▸ 上一轮发布还在跑，本轮跳过"
  exit 0
fi

if [ ! -f "$SITE_KEY" ]; then
  echo "▸ 还没有公开站发布密钥（$SITE_KEY），跳过发布；抓取不受影响"
  [ "$CHECK_ONLY" = "1" ] && exit 2
  exit 0
fi
[ "$CHECK_ONLY" = "1" ] && { echo "✓ 发布密钥已就位：$SITE_KEY"; exit 0; }

export GIT_SSH_COMMAND="ssh -i $SITE_KEY -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o BatchMode=yes"
export GIT_TERMINAL_PROMPT=0

if [ ! -d "$SITE_DIR/.git" ]; then
  mkdir -p "$(dirname "$SITE_DIR")"
  git clone --depth 1 --branch main "$SITE_REMOTE" "$SITE_DIR" >/dev/null
fi

# checkout 是发布专用目录：每轮先回到远端 main，失败残留的本地改动直接丢弃，
# 合并永远以远端当前公开归档为基线。
sync_site() {
  git -C "$SITE_DIR" remote set-url origin "$SITE_REMOTE"
  git -C "$SITE_DIR" fetch --depth 1 origin main >/dev/null
  git -C "$SITE_DIR" checkout -q -B main origin/main
  git -C "$SITE_DIR" reset --hard -q origin/main
}

# 发现节点抓到的学校，输出 \x1f 分隔：短id / 别名(逗号) / 校名 / 省 / 市 / 节点条数
# （不用 tab：bash read 会把连续的 IFS 空白折叠，空别名/空城市会让字段错位）
# 校名/省/市取公开站选校目录（教育部名单），查不到的学校校名为空，调用方决定跳过。
discover_schools() {
  node -e '
    const fs = require("fs");
    const history = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    const curated = JSON.parse(fs.readFileSync(process.argv[2], "utf8")).schools ?? {};
    const index = JSON.parse(fs.readFileSync(process.argv[3], "utf8"));
    const idByCode = new Map(Object.entries(curated).filter(([, c]) => c.code).map(([id, c]) => [c.code, id]));
    const entryById = new Map((index.schools ?? []).map((s) => [s.id, s]));
    const groups = new Map();
    for (const item of history.items ?? []) {
      if (!item.school) continue;
      const canonical = idByCode.get(item.school) ?? item.school;
      const group = groups.get(canonical) ?? { aliases: new Set(), count: 0 };
      if (item.school !== canonical) group.aliases.add(item.school);
      group.count += 1;
      groups.set(canonical, group);
    }
    for (const [id, group] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
      const entry = entryById.get(id) ?? {};
      const clean = (v) => String(v ?? "").replace(/[\x1f\n]/g, " ");
      console.log([id, [...group.aliases].join(","), clean(entry.name), clean(entry.province), clean(entry.city), group.count].join("\x1f"));
    }
  ' "$HISTORY_FILE" "$APP_DIR/config/schools/curated.json" "$SITE_DIR/data/schools/index.json"
}


# 把主 history/runs 按学校预拆成小文件：全量抓取后主归档 776 所/19050 条，
# merge_school 若每所都重读整份归档，一轮发布要十几分钟（5 分钟 timer 永远
# 排队）。拆一次、每所只读自己的那份，发布回到分钟级。
split_incoming() {
  mkdir -p "$tmp_dir/incoming" "$tmp_dir/runs"
  node -e '
    const fs = require("fs");
    const path = require("path");
    const [historyFile, runsFile, curatedFile, outHist, outRuns] = process.argv.slice(1);
    const history = JSON.parse(fs.readFileSync(historyFile, "utf8"));
    const curated = JSON.parse(fs.readFileSync(curatedFile, "utf8")).schools ?? {};
    const idByCode = new Map(Object.entries(curated).filter(([, c]) => c.code).map(([id, c]) => [c.code, id]));
    const bySchool = new Map();
    for (const item of history.items ?? []) {
      if (!item.school) continue;
      const canonical = idByCode.get(item.school) ?? item.school;
      if (!bySchool.has(canonical)) bySchool.set(canonical, []);
      bySchool.get(canonical).push(item);
    }
    for (const [id, items] of bySchool) {
      fs.writeFileSync(path.join(outHist, id + ".json"), JSON.stringify({ items }));
    }
    let checks = {};
    try { checks = JSON.parse(fs.readFileSync(runsFile, "utf8")).checks ?? {}; } catch {}
    const runsBySchool = new Map();
    for (const [key, value] of Object.entries(checks)) {
      const school = key.slice(0, key.indexOf(":"));
      const canonical = idByCode.get(school) ?? school;
      if (!runsBySchool.has(canonical)) runsBySchool.set(canonical, {});
      runsBySchool.get(canonical)[key] = value;
    }
    for (const [id, c] of runsBySchool) {
      fs.writeFileSync(path.join(outRuns, id + ".json"), JSON.stringify({ checks: c }));
    }
  ' "$HISTORY_FILE" "$RUNS_FILE" "$APP_DIR/config/schools/curated.json" "$tmp_dir/incoming" "$tmp_dir/runs"
}

# 合并一所学校：公开站已有归档做基线；还没有的用校名合成空基线。
# poll 写 history/runs 不是原子写，偶发读到半截 JSON 时等一下再读；
# 真数据损坏则三轮后报错退出，绝不拿坏数据覆盖公开站。
merge_school() {
  local id="$1" aliases="$2" name="$3" province="$4" city="$5" attempt
  local base_args=()
  if [ -f "$SITE_DIR/data/schools/$id.json" ]; then
    base_args=(--base="$SITE_DIR/data/schools/$id.json")
  else
    base_args=(--school-id="$id" --name="$name" --province="$province" --city="$city")
  fi
  local incoming="$HISTORY_FILE" runs="$RUNS_FILE"
  [ -f "$tmp_dir/incoming/$id.json" ] && incoming="$tmp_dir/incoming/$id.json"
  [ -f "$tmp_dir/runs/$id.json" ] && runs="$tmp_dir/runs/$id.json"
  for attempt in 1 2 3; do
    if node "$APP_DIR/tools/merge-school-site.mjs" \
      "${base_args[@]}" \
      --aliases="$aliases" \
      --incoming="$incoming" \
      --runs="$runs" \
      --out-json="$tmp_dir/$id.json" \
      --out-feed="$tmp_dir/$id.xml"; then
      return 0
    fi
    [ "$attempt" -lt 3 ] && sleep 2
  done
  return 1
}

summary_field() {
  node -e '
    const summary = JSON.parse(process.argv[1]);
    const value = summary[process.argv[2]];
    process.stdout.write(Array.isArray(value) ? value.join(",") : String(value ?? ""));
  ' "$1" "$2"
}

state_field() {
  [ -f "$STATE_FILE" ] || return 0
  node -e '
    try {
      const state = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
      process.stdout.write(String(state[process.argv[2]] ?? ""));
    } catch {}
  ' "$STATE_FILE" "$1"
}

# $1=组合语义哈希 $2=各校 summary 的 JSON 数组文件（776 校时 summaries 有几百 KB，
# 经 argv 传会 Argument list too long，一律走文件）
write_state() {
  local combined_hash="$1" summaries="$2" tmp="$STATE_FILE.tmp-$$"
  node -e '
    const fs = require("fs");
    const summaries = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
    fs.writeFileSync(process.argv[3], JSON.stringify({
      semanticHash: process.argv[1],
      schools: Object.fromEntries(summaries.map((s) => [s.school, {
        total: s.total,
        semanticHash: s.semanticHash,
      }])),
      lastPublishedAt: new Date().toISOString(),
    }, null, 2) + "\n");
  ' "$combined_hash" "$summaries" "$tmp"
  mv "$tmp" "$STATE_FILE"
}

tmp_dir=$(mktemp -d)
trap 'rm -rf "$tmp_dir"' EXIT

for attempt in 1 2 3; do
  sync_site
  summaries=()
  school_files=()
  publish_paths=()
  totals_text=""
  changed_items="false"
  # 先单独跑发现：history 半截 JSON 时在这里报错退出，而不是静默跳过发布。
  discover_schools > "$tmp_dir/schools.tsv"
  split_incoming
  while IFS=$'\x1f' read -r id aliases name province city node_count; do
    [ -n "$id" ] || continue
    if [ ! -f "$SITE_DIR/data/schools/$id.json" ] && [ -z "$name" ]; then
      echo "▸ $id 不在公开站选校目录里且站点无归档，跳过发布（节点有 $node_count 条）" >&2
      continue
    fi
    summary=$(merge_school "$id" "$aliases" "$name" "$province" "$city")
    summaries+=("$summary")
    school_files+=(--school="$tmp_dir/$id.json")
    publish_paths+=("data/schools/$id.json" "feeds/$id.xml")
    total=$(summary_field "$summary" total)
    [ "${#summaries[@]}" -le 3 ] && totals_text="${totals_text:+$totals_text · }$id $total 条"
    [ "$(summary_field "$summary" changedItems)" = "true" ] && changed_items="true"
    if [ "$DRY_RUN" = "1" ]; then
      echo "▸ dry-run：$id（${name:-$id}）节点 $node_count 条，合并后 $total 条，新增 id：$(summary_field "$summary" addedIds)"
    fi
  done < "$tmp_dir/schools.tsv"

  [ "${#summaries[@]}" -gt 3 ] && totals_text="$totals_text · 等 ${#summaries[@]} 校"
  if [ "${#summaries[@]}" -eq 0 ]; then
    echo "▸ 节点 history 里没有可发布的学校，跳过"
    exit 0
  fi

  dash_summary=$(node "$APP_DIR/tools/rebuild-dashboard.mjs" \
    --dashboard="$SITE_DIR/dashboard-data.json" \
    "${school_files[@]}" \
    --out="$tmp_dir/dashboard-data.json")
  index_summary=$(node "$APP_DIR/tools/patch-school-index.mjs" \
    --index="$SITE_DIR/data/schools/index.json" \
    "${school_files[@]}" \
    --out="$tmp_dir/index.json")
  # 同步生成精简的 active-index.json（仅已接入学校，供 App/Web 选校首屏极速加载）
  node -e '
    const fs = require("fs");
    const full = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    const activeOnly = { ...full, schools: (full.schools || []).filter((s) => s.status === "active") };
    fs.writeFileSync(process.argv[2], JSON.stringify(activeOnly));
  ' "$tmp_dir/index.json" "$tmp_dir/active-index.json"
  dash_changed=$(summary_field "$dash_summary" changed)
  index_changed=$(summary_field "$index_summary" changed)
  summaries_json="$tmp_dir/summaries.json"
  printf '%s\n' "${summaries[@]}" | node -e '
    const fs = require("fs");
    const lines = fs.readFileSync(0, "utf8").trim().split("\n");
    fs.writeFileSync(process.argv[1], JSON.stringify(lines.map((l) => JSON.parse(l))));
  ' "$summaries_json"
  semantic_hash=$(node -e '
    const { createHash } = require("crypto");
    const summaries = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const parts = summaries.map((s) => `${s.school}:${s.semanticHash}`).sort();
    process.stdout.write(createHash("sha256").update(parts.join("\n")).digest("hex"));
  ' "$summaries_json")
  last_hash=$(state_field semanticHash)
  last_published=$(state_field lastPublishedAt)

  # 网页外壳（index.html + sw.js）也由节点同步，不再只靠 Actions poll 整站同步：
  # poll 经常超时被取消，外壳会长期停在旧版，而 version.json 已是新版，
  # 页面提示「刷新即可更新」却永远刷不上去（2026-12-16 v0.19.0 实测）。
  # 节点每轮 git pull 拿最新源码，外壳随数据一起发；版本守卫防节点代码
  # 偶发落后时把站点新外壳盖回旧版。
  shell_changed=false
  if [ -f "$APP_DIR/docs/index.html" ] && ! cmp -s "$APP_DIR/docs/index.html" "$SITE_DIR/index.html"; then
    if node -e '
      const fs = require("fs");
      const ver = (p) => { try { const m = fs.readFileSync(p, "utf8").match(/v(\d+)\.(\d+)\.(\d+)/g); return m ? m.map((s) => s.slice(1).split(".").map(Number)).sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2])[0] : [0, 0, 0]; } catch { return [0, 0, 0]; } };
      const a = ver(process.argv[1]), b = ver(process.argv[2]);
      process.exit(a[0] !== b[0] ? (a[0] > b[0] ? 0 : 1) : a[1] !== b[1] ? (a[1] > b[1] ? 0 : 1) : a[2] >= b[2] ? 0 : 1);
    ' "$APP_DIR/docs/index.html" "$SITE_DIR/index.html"; then
      shell_changed=true
    else
      echo "▸ 节点外壳版本低于公开站，跳过外壳同步（等 git pull 跟上）" >&2
    fi
  fi
  if [ -f "$APP_DIR/docs/sw.js" ] && ! cmp -s "$APP_DIR/docs/sw.js" "$SITE_DIR/sw.js"; then
    shell_changed=true
  fi

  if [ "$DRY_RUN" = "1" ]; then
    echo "▸ dry-run：dashboard 变化=$dash_changed，index 变化=$index_changed，外壳变化=$shell_changed（$totals_text）"
    exit 0
  fi

  if [ "$semantic_hash" = "$last_hash" ] && [ "$dash_changed" != "true" ] && [ "$index_changed" != "true" ] && [ "$shell_changed" != "true" ] && [ "$FORCE" != "1" ]; then
    echo "▸ 公开数据无变化（$totals_text），跳过发布"
    exit 0
  fi

  if [ "$changed_items" != "true" ] && [ "$dash_changed" != "true" ] && [ "$index_changed" != "true" ] && [ "$shell_changed" != "true" ] && [ "$FORCE" != "1" ] && [ -n "$last_published" ]; then
    age=$(node -e 'const t=Date.parse(process.argv[1]); process.stdout.write(Number.isFinite(t)?String(Math.floor((Date.now()-t)/1000)):"999999")' "$last_published")
    if [ "$age" -lt 600 ]; then
      echo "▸ 只有检查时间变新，距上次发布 ${age}s（<600s），本轮不发心跳"
      exit 0
    fi
  fi

  mkdir -p "$SITE_DIR/data/schools" "$SITE_DIR/feeds"
  for path in "${publish_paths[@]}"; do
    install -m 0644 "$tmp_dir/$(basename "$path")" "$SITE_DIR/$path"
  done
  install -m 0644 "$tmp_dir/dashboard-data.json" "$SITE_DIR/dashboard-data.json"
  install -m 0644 "$tmp_dir/index.json" "$SITE_DIR/data/schools/index.json"
  install -m 0644 "$tmp_dir/active-index.json" "$SITE_DIR/data/schools/active-index.json"
  shell_paths=()
  if [ "$shell_changed" = "true" ]; then
    install -m 0644 "$APP_DIR/docs/index.html" "$SITE_DIR/index.html"
    shell_paths+=(index.html)
    if [ -f "$APP_DIR/docs/sw.js" ]; then
      install -m 0644 "$APP_DIR/docs/sw.js" "$SITE_DIR/sw.js"
      shell_paths+=(sw.js)
    fi
  fi
  git -C "$SITE_DIR" add -- "${publish_paths[@]}" dashboard-data.json data/schools/index.json data/schools/active-index.json "${shell_paths[@]}"
  if git -C "$SITE_DIR" diff --cached --quiet; then
    write_state "$semantic_hash" "$summaries_json"
    echo "▸ 产物与公开站一致（$totals_text），跳过推送"
    exit 0
  fi

  git -C "$SITE_DIR" \
    -c user.name='notice-radar-bot' \
    -c user.email='notice-radar-bot@users.noreply.github.com' \
    commit -q -m "chore(site): 节点发布学校数据（$totals_text）"
  if git -C "$SITE_DIR" push -q origin main; then
    write_state "$semantic_hash" "$summaries_json"
    echo "✓ 已发布到公开站（$totals_text）"
    exit 0
  fi

  echo "▸ 推送被拒（多半是 Actions 刚同步过），重新拉取并重做合并（第 $attempt/3 次）" >&2
  [ "$attempt" -lt 3 ] && sleep $((attempt * 10))
done

echo "✗ 发布失败：3 次推送均被拒，下一轮 timer 会重试" >&2
exit 1
