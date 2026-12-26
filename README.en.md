# notice-radar

**Turn university notice pages — which have no RSS and often sit behind anti-bot WAFs — into a subscribable, keyword-filtered feed you can push to your phone.**

Config-driven · serverless (GitHub Actions) · no login · add your school in 5 minutes

[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![web](https://img.shields.io/badge/web-open-B23A2E.svg)](https://yang-yin734.github.io/notice-radar-site/)

> This repository is **public**. The web app, per-school snapshots, and Android APK are also mirrored to the public distribution repo [notice-radar-site](https://github.com/Yang-Yin734/notice-radar-site).

## Why

Chinese university notices are scattered across the registrar, the graduate school, the news site and dozens of department columns. Most offer no RSS, and many return a `202` JS-challenge page to anything that isn't a real browser. Missing a course-drop window or a scholarship deadline is expensive.

Measured on 2026-09-27 (direct fetch, no browser):

| Source | Result | Parseable |
|---|---|---|
| Registrar (important / student affairs) | 200, 25–29 KB | yes |
| News site (notices) | 200, 86 KB | yes |
| Graduate school | 200, 32 KB, JS challenge present | flaky |
| Department sites | 202, 2.4 KB challenge page | no — and we do not bypass it |
| Public RSSHub | 10.5 s timeout | no |

## Quick start

Node ≥ 22.18 required (we rely on Node's native TypeScript support — no build step).

```bash
git clone https://github.com/OWNER/notice-radar.git
cd notice-radar
npm install
npm run doctor         # health check every source
npm run run -- --dry   # print the digest, no state write, no push
NOTICE_RADAR_WEBHOOK=https://... npm run run   # actually send (webhook / email; see "Push channels")
```

## Commands

| Command | Purpose |
|---|---|
| `radr doctor` | Per-source status, size, timing and parsed item count |
| `radr run` | fetch → parse → keyword filter → dedupe → digest → push → save state |
| `radr list` | List configured sources |
| `radr run --dry` | No state write, no push |

## Add your school

Most sites need only YAML (`adapter: html-list`) — see [docs/add-your-school.md](docs/add-your-school.md). If the markup is unusual, copy `src/adapters/uestc/jwc.ts` and register it in `src/adapters/index.ts`.

## Highlights (v0.19.x–v0.20.0)

- **Scale**: 1,248 school/department YAML presets in `config/schools/`, covering 836+ universities nationwide (407 with department-level feeds) out of the 3,167-school directory — live per-school counts are generated in [docs/schools.md](docs/schools.md).
- **Fast school picker**: Lightweight `data/schools/active-index.json` loads first; web lazy-loads the full 3,167-school `index.json` on search, and Android merges with its bundled index.
- **Calendar subscriptions (RFC 5545)**: Static `calendar.ics` and per-school `calendars/<id>.ics` deadline feeds, with one-click subscription links in both web and Android.
- **Action summary cards & group broadcast**: Rule-based inline action cards highlight key deadline/material details on the web dashboard; one-click copy formats notices for class group chats on web and Android.
- **Reliable dates & updates**: Future-date zero-tolerance defense separates publish dates from fetch dates; Android updates prefer the domestic mirror with SHA-256 verification and a foreground download service.

## Serverless by design

`.github/workflows/poll.yml` runs every 30 minutes with a time-budgeted rotating queue (`POLL_OTHER_BUDGET_SEC`, default 720s) and commits the seen-ID state back to `data/state.json`, so no server or database is needed. To receive pushes, enable a generic channel in your config (`webhook` or `email`) and add its credential as a repository secret (e.g. `NOTICE_RADAR_WEBHOOK`, `SMTP_URL`). Optional self-hosted node health checks live in `deploy/node-health-check.sh`.

Caveats: GitHub cron is UTC, has a 5-minute minimum, and runs late; scheduled workflows are disabled after 60 days of repository inactivity.

Tests run against **recorded real HTML fixtures**, so a site redesign tells you immediately whether the parser or the network broke.

## Scope and ethics

No login-required pages, no CAPTCHA/WAF bypass, no personal data collection, no server, no telemetry. Public pages only, one request at a time with a delay. **You are responsible for checking each target site's `robots.txt` and terms of use** — this project does not parse or enforce them. Not affiliated with any university.

MIT licensed.
