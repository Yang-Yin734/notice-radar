#!/usr/bin/env bash
# 常驻节点 · 全量抓取（全部已接入学校，校级 + 学院）
#
# 为什么在节点跑而不是 GitHub Actions：1248 份配置逐份串行，一轮几十分钟，
# Actions 的 poll job 30 分钟上限内跑不完「轮询其他学校」，后面的重建目录/
# 整站同步永远轮不到——实测选校目录停在 2026-12-14，active 只剩 224 所，
# 新接入的学校在软件里像没同步进来。节点在境内、成功率高，分片并行一轮
# 约十几分钟。发布仍走 publish-site.sh：它按主 history 自动发现学校，
# 以后新接学校不用改这里（配置拉下来就自动进分片）。
#
# 分片：每片独立 state/history（并发写同一文件会互相覆盖），跑完用
# tools/merge-history.mjs union 合并进主 history。电子科大主链路仍由
# poll.sh（5 分钟）+ poll-math.sh（浏览器源）负责，这里跳过 uestc* 避免
# 两份 state 记同一批源；浏览器源（requiresBrowser）在此自动跳过，
# 由 poll-math.sh 的真 Chrome 低频抓。
#
# 手动跑：sudo -u radar bash /opt/notice-radar/deploy/poll-all.sh
set -uo pipefail

APP_DIR="${APP_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
DATA_DIR="${DATA_DIR:-/var/lib/notice-radar}"
SHARDS="${SHARDS:-12}"
export UV_THREADPOOL_SIZE="${UV_THREADPOOL_SIZE:-64}"
ALL_DIR="$DATA_DIR/all"
LOG="$DATA_DIR/poll-all.log"

cd "$APP_DIR" || { echo "进不去 $APP_DIR" >&2; exit 1; }
mkdir -p "$ALL_DIR"
exec 9>"$DATA_DIR/poll-all.lock"
if ! flock -n 9; then
  echo "▸ 上一轮全量抓取还在跑，本轮跳过"
  exit 0
fi
if [ -f "$LOG" ] && [ "$(stat -c%s "$LOG" 2>/dev/null || echo 0)" -gt 5000000 ]; then
  mv -f "$LOG" "$LOG.1"
fi
log() { printf '%s %s\n' "$(date '+%F %T')" "$*" >>"$LOG"; }

# 配置同步：只读拉取，失败沿用当前配置继续抓
if [ -d .git ]; then
  git pull --ff-only --quiet >>"$LOG" 2>&1 && log "配置已同步 $(git rev-parse --short HEAD)" \
    || log "! git pull 失败，沿用当前配置"
fi

# 按文件名哈希分片：同一学校的多份配置尽量同片，state 记账不打架
ls config/schools/*.yaml | grep -v '/uestc' > "$ALL_DIR/configs.txt"
total=$(wc -l < "$ALL_DIR/configs.txt")
log "==== poll-all 开始：$total 份配置，$SHARDS 片并行 ===="
for i in $(seq 0 $((SHARDS - 1))); do
  awk -v i="$i" -v n="$SHARDS" 'NR % n == i' "$ALL_DIR/configs.txt" > "$ALL_DIR/shard-$i.txt"
done

run_shard() {
  local i="$1" cfg ok=0 fail=0
  mkdir -p "$ALL_DIR/shard-$i"
  while IFS= read -r cfg; do
    if timeout 90s node src/cli.ts run --config="$cfg" \
        --state="$ALL_DIR/shard-$i/state.json" --no-notify \
        --delay=300 --timeout=12000 --concurrency=3 --fetch-retries=0 \
        >>"$ALL_DIR/shard-$i.log" 2>&1; then
      ok=$((ok + 1))
    else
      fail=$((fail + 1))
      echo "✗ $cfg 本轮未完成，保留上次归档" >>"$ALL_DIR/shard-$i.log"
    fi
  done < "$ALL_DIR/shard-$i.txt"
  echo "shard-$i 完成：成功 $ok / 未完成 $fail" >>"$LOG"
}
pids=()
for i in $(seq 0 $((SHARDS - 1))); do
  run_shard "$i" &
  pids+=($!)
done
for pid in "${pids[@]}"; do wait "$pid" || true; done

# 合并进主 history，publish-site.sh 下一轮（5 分钟内）自动发布全部学校
node tools/merge-history.mjs --into="$DATA_DIR/history.json" \
  "$ALL_DIR"/shard-*/history.json >>"$LOG" 2>&1 \
  && log "✓ poll-all 完成并已合并主归档" \
  || { log "✗ 合并分片归档失败"; exit 1; }
