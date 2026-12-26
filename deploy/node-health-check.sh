#!/usr/bin/env bash
# 检查本机所有 notice-radar systemd 服务与定时器是否存在 failed 状态。
# 若配置了 NOTICE_RADAR_WEBHOOK，将故障摘要推送到 webhook；否则输出到 stdout 并返回非零。
set -euo pipefail

failed_units=()
while IFS= read -r line; do
  unit=$(awk '{print $1}' <<<"$line")
  [ -n "$unit" ] && failed_units+=("$unit")
done < <(systemctl list-units 'notice-radar*' --state=failed --no-legend --no-pager 2>/dev/null || true)

if [ "${#failed_units[@]}" -eq 0 ]; then
  echo "OK: 所有 notice-radar systemd 单元均无 failed 状态"
  exit 0
fi

summary="⚠️ notice-radar 节点检测到 ${#failed_units[@]} 个失败单元：${failed_units[*]}"
details=""
for u in "${failed_units[@]}"; do
  snippet=$(journalctl -u "$u" -n 5 --no-pager 2>/dev/null || true)
  details+=$'\n'"--- ${u} ---"$'\n'"${snippet}"$'\n'
done

echo "$summary"
echo "$details"

if [ -n "${NOTICE_RADAR_WEBHOOK:-}" ]; then
  PAYLOAD=$(SUMMARY="$summary" DETAILS="$details" node -e '
    process.stdout.write(JSON.stringify({
      msg_type: "text",
      content: { text: (process.env.SUMMARY + "\n" + process.env.DETAILS).slice(0, 3000) }
    }));
  ')
  curl -fsS --max-time 10 -H 'Content-Type: application/json' -d "$PAYLOAD" "$NOTICE_RADAR_WEBHOOK" >/dev/null || true
fi

exit 1
