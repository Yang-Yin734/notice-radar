#!/usr/bin/env python3
"""Publish approved college pilot feeds and static docs mirror snapshots to COS."""

import argparse
import hashlib
import json
import os
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import urlopen


BUCKET = os.environ.get("COS_BUCKET", "").strip()
REGION = os.environ.get("COS_REGION", "ap-guangzhou").strip() or "ap-guangzhou"
PREVIEW_BASE = "http://127.0.0.1:18765"
PREVIEW = f"{PREVIEW_BASE}/data/schools"
PUBLIC = f"https://{BUCKET}.cos.{REGION}.myqcloud.com" if BUCKET else ""
DEFAULT_DOCS_DIR = "/var/lib/notice-radar/staging/app/docs"
DEFAULT_HASH_STATE = "/tmp/notice-radar-cos-mirror-hashes.json"
MAX_MIRROR_BYTES = 4 * 1024 * 1024
MAX_MIRROR_FILES = 2500

SOURCES = {
    "zzu": {
        "csai-notices": "www7.zzu.edu.cn",
        "eie-notices": "www5.zzu.edu.cn",
    },
    "uestc": {"sem-mba-notices": "www.mba.uestc.edu.cn"},
}
FIELDS = ("id", "sourceId", "sourceName", "title", "url", "date",
          "firstSeenAt", "category", "unit")
EXCLUDED = ("名单", "公示", "招标", "采购", "招聘", "中标", "成交")


def read_json(url):
    with urlopen(url, timeout=8) as response:
        return json.load(response)


def read_bytes(url):
    with urlopen(url, timeout=15) as response:
        return response.read()


def snapshot(school, raw):
    if raw["school"] != school or not raw["generatedAt"]:
        raise ValueError(f"Invalid school snapshot: {school}")
    approved = SOURCES[school]
    items = []
    for item in raw["items"]:
        source = item.get("sourceId")
        if source not in approved:
            continue
        link = urlsplit(item["url"])
        if (link.scheme != "https" or link.hostname != approved[source]
                or link.username or link.password or link.query
                or any(word in item["title"] for word in EXCLUDED)):
            continue
        if not all(item.get(key) for key in ("id", "title", "firstSeenAt", "unit")):
            raise ValueError(f"Missing notice fields: {school}/{source}")
        items.append({key: item[key] for key in FIELDS if key in item})
    if set(approved) != {item["sourceId"] for item in items}:
        raise ValueError(f"One or more pilot feeds are empty: {school}")
    return {"school": school, "generatedAt": raw["generatedAt"],
            "total": len(items), "items": items}


def upload(client, school, feed):
    key = f"{school}.json"
    try:
        previous = read_json(f"{PUBLIC}/{key}")
    except HTTPError as error:
        if error.code != 404:
            raise
        previous = {}
    if previous.get("items") == feed["items"]:
        return "unchanged"
    if previous.get("generatedAt", "") > feed["generatedAt"]:
        raise ValueError(f"Refusing to replace newer COS data: {school}")
    client.put_object(
        Bucket=BUCKET,
        Key=key,
        Body=json.dumps(feed, ensure_ascii=False, separators=(",", ":")).encode(),
        ContentType="application/json; charset=utf-8",
        CacheControl="public, max-age=60",
        ACL="public-read",
    )
    return "published"


def collect_mirror_from_dir(docs_dir: Path):
    """从本地目录收集要同步到 mirror/ 的文件，返回 (key, content_type, bytes)。"""
    entries = []
    dash = docs_dir / "dashboard-data.json"
    if dash.is_file():
        entries.append(("mirror/dashboard-data.json", "application/json; charset=utf-8", dash.read_bytes()))
    schools_dir = docs_dir / "data" / "schools"
    if schools_dir.is_dir():
        for path in sorted(schools_dir.glob("*.json")):
            entries.append((f"mirror/data/schools/{path.name}", "application/json; charset=utf-8", path.read_bytes()))
    root_feed = docs_dir / "feed.xml"
    if root_feed.is_file():
        entries.append(("mirror/feed.xml", "application/rss+xml; charset=utf-8", root_feed.read_bytes()))
    feeds_dir = docs_dir / "feeds"
    if feeds_dir.is_dir():
        for path in sorted(feeds_dir.glob("*.xml")):
            entries.append((f"mirror/feeds/{path.name}", "application/rss+xml; charset=utf-8", path.read_bytes()))
        feeds_idx = feeds_dir / "index.json"
        if feeds_idx.is_file():
            entries.append(("mirror/feeds/index.json", "application/json; charset=utf-8", feeds_idx.read_bytes()))
    root_cal = docs_dir / "calendar.ics"
    if root_cal.is_file():
        entries.append(("mirror/calendar.ics", "text/calendar; charset=utf-8", root_cal.read_bytes()))
    cals_dir = docs_dir / "calendars"
    if cals_dir.is_dir():
        for path in sorted(cals_dir.glob("*.ics")):
            entries.append((f"mirror/calendars/{path.name}", "text/calendar; charset=utf-8", path.read_bytes()))
        cals_idx = cals_dir / "index.json"
        if cals_idx.is_file():
            entries.append(("mirror/calendars/index.json", "application/json; charset=utf-8", cals_idx.read_bytes()))
    return validate_mirror_entries(entries)


def collect_mirror_from_http(base_url: str):
    """通过本地 HTTP 服务收集要同步到 mirror/ 的文件（适配 systemd DynamicUser 沙盒）。"""
    base = base_url.rstrip("/")
    entries = []

    def try_fetch(rel_path, ctype, required=False):
        try:
            body = read_bytes(f"{base}/{rel_path}")
            entries.append((f"mirror/{rel_path}", ctype, body))
            return body
        except HTTPError as err:
            if err.code == 404 and not required:
                return None
            raise

    try_fetch("dashboard-data.json", "application/json; charset=utf-8", required=True)
    try_fetch("data/schools/active-index.json", "application/json; charset=utf-8", required=False)
    idx_raw = try_fetch("data/schools/index.json", "application/json; charset=utf-8", required=True)
    idx_obj = json.loads(idx_raw.decode("utf-8"))
    for school in idx_obj.get("schools", []):
        if school.get("status") == "active" and school.get("file"):
            rel = f"data/schools/{school['file']}"
            try_fetch(rel, "application/json; charset=utf-8", required=False)

    try_fetch("feed.xml", "application/rss+xml; charset=utf-8", required=False)
    feeds_raw = try_fetch("feeds/index.json", "application/json; charset=utf-8", required=False)
    if feeds_raw:
        feeds_obj = json.loads(feeds_raw.decode("utf-8"))
        for entry in feeds_obj.get("feeds", []):
            rel = str(entry.get("feed") or "").lstrip("/")
            if rel.startswith("feeds/") and rel.endswith(".xml"):
                try_fetch(rel, "application/rss+xml; charset=utf-8", required=False)

    try_fetch("calendar.ics", "text/calendar; charset=utf-8", required=False)
    cals_raw = try_fetch("calendars/index.json", "application/json; charset=utf-8", required=False)
    if cals_raw:
        cals_obj = json.loads(cals_raw.decode("utf-8"))
        for entry in cals_obj.get("calendars", []):
            rel = str(entry.get("calendar") or "").lstrip("/")
            if rel.startswith("calendars/") and rel.endswith(".ics"):
                try_fetch(rel, "text/calendar; charset=utf-8", required=False)

    return validate_mirror_entries(entries)


def validate_mirror_entries(entries):
    valid = []
    for key, ctype, body in entries:
        if key.endswith("/version.json") or key == "version.json":
            continue
        size = len(body)
        if size <= 0 or size > MAX_MIRROR_BYTES:
            raise ValueError(f"Mirror file size out of range ({size} bytes): {key}")
        valid.append((key, ctype, body))
    if len(valid) > MAX_MIRROR_FILES:
        raise ValueError(f"Too many mirror files ({len(valid)} > {MAX_MIRROR_FILES})")
    return valid


def load_hash_cache(cache_path: Path):
    if not cache_path.is_file():
        return {}
    try:
        data = json.loads(cache_path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def sync_mirror(client, entries, cache_path: Path, publish: bool):
    prev_hashes = load_hash_cache(cache_path)
    next_hashes = dict(prev_hashes)
    uploaded = 0
    skipped = 0
    for key, ctype, body in entries:
        digest = hashlib.sha256(body).hexdigest()
        if prev_hashes.get(key) == digest:
            skipped += 1
            continue
        if publish:
            client.put_object(
                Bucket=BUCKET,
                Key=key,
                Body=body,
                ContentType=ctype,
                CacheControl="public, max-age=120",
                ACL="public-read",
            )
            next_hashes[key] = digest
        uploaded += 1
    if publish and uploaded > 0:
        cache_path.parent.mkdir(parents=True, exist_ok=True)
        cache_path.write_text(json.dumps(next_hashes, indent=2, sort_keys=True), encoding="utf-8")
    action = "published" if publish else "pending"
    print(f"mirror: {action}={uploaded}, unchanged={skipped}, total={len(entries)}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--publish", action="store_true", help="Write COS objects")
    parser.add_argument("--sync-mirror", action="store_true", help="Sync docs snapshots under mirror/ prefix")
    parser.add_argument("--docs-dir", default=DEFAULT_DOCS_DIR, help="Path to generated docs directory")
    parser.add_argument("--mirror-base", default=PREVIEW_BASE, help="HTTP base URL for mirror source when docs-dir is not accessible")
    parser.add_argument("--hash-cache", default=DEFAULT_HASH_STATE, help="Path to local SHA-256 cache file")
    args = parser.parse_args()

    feeds = {school: snapshot(school, read_json(f"{PREVIEW}/{school}.json"))
             for school in SOURCES}
    client = None
    if args.publish:
        if not BUCKET:
            raise ValueError("Missing COS_BUCKET environment variable")
        from qcloud_cos import CosConfig, CosS3Client

        client = CosS3Client(CosConfig(
            Region=REGION,
            SecretId=os.environ["COS_SECRET_ID"],
            SecretKey=os.environ["COS_SECRET_KEY"],
            Token=os.environ.get("COS_SESSION_TOKEN"),
        ))
    for school, feed in feeds.items():
        status = upload(client, school, feed) if args.publish else "validated"
        print(f"{school}: {status}, {feed['total']} notices")

    if args.sync_mirror:
        docs_dir = Path(args.docs_dir)
        entries = collect_mirror_from_dir(docs_dir) if os.access(docs_dir, os.R_OK) else collect_mirror_from_http(args.mirror_base)
        sync_mirror(client, entries, Path(args.hash_cache), args.publish)


if __name__ == "__main__":
    main()
