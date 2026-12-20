#!/usr/bin/env bash
# 常驻节点 · 把应用更新包（version.json + notice-radar.apk）从 GitHub Pages
# 同步到本机 updates/ 目录，由 notice-radar-updates.service 静态托管，
# 让国内用户应用内更新直连本节点下载，不再走海外 CDN。
#
# 安全边界：
#   - 只从官方站点 https://yang-yin734.github.io/notice-radar-site/ 拉取；
#   - APK 必须与 version.json 里的 apkSha256 对得上才落盘，校验不过保留旧包；
#   - version.json 最后原子替换，客户端不会读到「新清单 + 旧包」；
#   - 本脚本失败不影响抓取/发布（独立 timer，publish 也不依赖它）。
#
# 手动跑：sudo -u radar bash /opt/notice-radar/deploy/update-mirror-sync.sh
set -euo pipefail

DATA_DIR="${DATA_DIR:-/var/lib/notice-radar}"
UPDATES_DIR="${NOTICE_RADAR_UPDATES_DIR:-$DATA_DIR/updates}"
SITE_BASE="${NOTICE_RADAR_SITE_BASE:-https://yang-yin734.github.io/notice-radar-site}"

mkdir -p "$UPDATES_DIR"
exec 9>"$DATA_DIR/update-mirror.lock"
if ! flock -n 9; then
  echo "▸ 上一轮更新包同步还在跑，本轮跳过"
  exit 0
fi

tmp="$(mktemp -d "$UPDATES_DIR/.sync.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT

curl -fsSL --retry 3 --connect-timeout 10 --max-time 60 \
  "$SITE_BASE/version.json" -o "$tmp/version.json"

read -r version sha < <(python3 - "$tmp/version.json" <<'PY'
import json, re, sys
m = json.load(open(sys.argv[1]))
version = str(m.get("version", ""))
sha = str(m.get("apkSha256", "")).lower()
assert m.get("app") == "notice-radar", "app mismatch"
assert re.fullmatch(r"\d+\.\d+\.\d+", version), "bad version"
assert re.fullmatch(r"[0-9a-f]{64}", sha), "bad sha256"
print(version, sha)
PY
)

# 本地已有同版本且校验通过就不用重复下包，只刷新清单
if [ -f "$UPDATES_DIR/notice-radar.apk" ] \
   && [ "$(sha256sum "$UPDATES_DIR/notice-radar.apk" | cut -d' ' -f1)" = "$sha" ]; then
  install -m 0644 "$tmp/version.json" "$UPDATES_DIR/.version.json.tmp"
  mv "$UPDATES_DIR/.version.json.tmp" "$UPDATES_DIR/version.json"
  echo "✓ 更新包已是 v$version，无需下载"
  exit 0
fi

curl -fsSL --retry 3 --connect-timeout 10 --max-time 600 \
  "$SITE_BASE/notice-radar.apk" -o "$tmp/notice-radar.apk"

actual="$(sha256sum "$tmp/notice-radar.apk" | cut -d' ' -f1)"
if [ "$actual" != "$sha" ]; then
  echo "✗ APK sha256 不一致（清单 $sha，实际 $actual），保留旧包" >&2
  exit 1
fi

install -m 0644 "$tmp/notice-radar.apk" "$UPDATES_DIR/.notice-radar.apk.tmp"
mv "$UPDATES_DIR/.notice-radar.apk.tmp" "$UPDATES_DIR/notice-radar.apk"
install -m 0644 "$tmp/version.json" "$UPDATES_DIR/.version.json.tmp"
mv "$UPDATES_DIR/.version.json.tmp" "$UPDATES_DIR/version.json"
echo "✓ 更新包已同步到本机镜像：v$version sha256=$sha"
