#!/usr/bin/env bash
# 常驻节点 · 把电子科大数据发布到公开站（uestc.json + feeds/uestc.xml + dashboard-data.json 电子科大部分）。
#
# 为什么单独一个 timer，而不是挂在 poll 后面：
#   抓取成功与发布成功是两件事。发布失败不能把抓取判红，抓取失败也不该挡住
#   上一轮已抓到的数据上站。这里每 5 分钟独立跑，靠 flock 互斥、靠语义哈希幂等。
#
# 安全边界：
#   - 只用一把仅对 notice-radar-site 可写的部署密钥（与读私有源码仓的密钥分离）；
#   - site checkout 放在 DATA_DIR（仓库外），不会污染 /opt/notice-radar 的 git pull；
#   - 合并走 tools/merge-school-site.mjs：公开归档只增不减，校验不过不推；
#   - 只提交三个文件：dashboard 只替换电子科大条目、其余学校原样保留（Actions schedule 被限流，全站汇总靠节点保鲜）；version.json/APK 不碰；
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

merge_once() {
  local out_json="$1" out_feed="$2" attempt
  for attempt in 1 2 3; do
    if node "$APP_DIR/tools/merge-school-site.mjs" \
      --base="$SITE_DIR/data/schools/uestc.json" \
      --incoming="$HISTORY_FILE" \
      --runs="$RUNS_FILE" \
      --out-json="$out_json" \
      --out-feed="$out_feed"; then
      return 0
    fi
    # poll 写 history/runs 不是原子写，偶发读到半截 JSON 时等一下再读；
    # 真数据损坏则三轮后报错退出，绝不拿坏数据覆盖公开站。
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

write_state() {
  local summary="$1" tmp="$STATE_FILE.tmp-$$"
  node -e '
    const fs = require("fs");
    const summary = JSON.parse(process.argv[1]);
    fs.writeFileSync(process.argv[2], JSON.stringify({
      semanticHash: summary.semanticHash,
      itemsHash: summary.itemsHash,
      checksHash: summary.checksHash,
      total: summary.total,
      lastPublishedAt: new Date().toISOString(),
    }, null, 2) + "\n");
  ' "$summary" "$tmp"
  mv "$tmp" "$STATE_FILE"
}

tmp_dir=$(mktemp -d)
trap 'rm -rf "$tmp_dir"' EXIT

for attempt in 1 2 3; do
  sync_site
  summary=$(merge_once "$tmp_dir/uestc.json" "$tmp_dir/uestc.xml")
  dash_summary=$(node "$APP_DIR/tools/rebuild-dashboard.mjs" \
    --dashboard="$SITE_DIR/dashboard-data.json" \
    --school="$tmp_dir/uestc.json" \
    --out="$tmp_dir/dashboard-data.json")
  dash_changed=$(summary_field "$dash_summary" changed)
  total=$(summary_field "$summary" total)
  added=$(summary_field "$summary" addedIds)
  changed_items=$(summary_field "$summary" changedItems)
  semantic_hash=$(summary_field "$summary" semanticHash)
  last_hash=$(state_field semanticHash)
  last_published=$(state_field lastPublishedAt)

  if [ "$DRY_RUN" = "1" ]; then
    echo "▸ dry-run：合并后 $total 条，新增 id：${added:-（无）}"
    echo "$summary"
    exit 0
  fi

  if [ "$semantic_hash" = "$last_hash" ] && [ "$dash_changed" != "true" ] && [ "$FORCE" != "1" ]; then
    echo "▸ 公开数据无变化（$total 条），跳过发布"
    exit 0
  fi

  if [ "$changed_items" != "true" ] && [ "$dash_changed" != "true" ] && [ "$FORCE" != "1" ] && [ -n "$last_published" ]; then
    age=$(node -e 'const t=Date.parse(process.argv[1]); process.stdout.write(Number.isFinite(t)?String(Math.floor((Date.now()-t)/1000)):"999999")' "$last_published")
    if [ "$age" -lt 600 ]; then
      echo "▸ 只有检查时间变新，距上次发布 ${age}s（<600s），本轮不发心跳"
      exit 0
    fi
  fi

  install -m 0644 "$tmp_dir/uestc.json" "$SITE_DIR/data/schools/uestc.json"
  install -m 0644 "$tmp_dir/uestc.xml" "$SITE_DIR/feeds/uestc.xml"
  install -m 0644 "$tmp_dir/dashboard-data.json" "$SITE_DIR/dashboard-data.json"
  git -C "$SITE_DIR" add -- data/schools/uestc.json feeds/uestc.xml dashboard-data.json
  if git -C "$SITE_DIR" diff --cached --quiet; then
    write_state "$summary"
    echo "▸ 产物与公开站一致（$total 条），跳过推送"
    exit 0
  fi

  git -C "$SITE_DIR" \
    -c user.name='notice-radar-bot' \
    -c user.email='notice-radar-bot@users.noreply.github.com' \
    commit -q -m "chore(site): 节点发布电子科大数据（$total 条）"
  if git -C "$SITE_DIR" push -q origin main; then
    write_state "$summary"
    echo "✓ 已发布电子科大数据到公开站（$total 条，新增 id：${added:-（无）}）"
    exit 0
  fi

  echo "▸ 推送被拒（多半是 Actions 刚同步过），重新拉取并重做合并（第 $attempt/3 次）" >&2
  [ "$attempt" -lt 3 ] && sleep $((attempt * 10))
done

echo "✗ 发布失败：3 次推送均被拒，下一轮 timer 会重试" >&2
exit 1
