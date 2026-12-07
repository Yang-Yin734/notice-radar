#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSchoolConfigs } from '../src/core/config.ts';
import { DEFAULT_RUNS_FILE, loadRuns } from '../src/core/runs.ts';
import { auditSources, renderAuditMarkdown } from '../src/core/source-audit.ts';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const wantJson = args.includes('--json');

const configs = loadSchoolConfigs(path.join(repo, 'config', 'schools'));
const configured = [];
for (const cfg of configs) {
  for (const s of cfg.sources) {
    if (!s.enabled) continue;
    configured.push({
      schoolId: cfg.school,
      schoolName: cfg.name,
      sourceId: s.id,
      sourceName: s.name,
      url: s.url,
      requiresBrowser: s.requiresBrowser,
    });
  }
}

const runs = loadRuns(path.join(repo, DEFAULT_RUNS_FILE));
const report = auditSources(configured, runs);

if (wantJson) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(renderAuditMarkdown(report));
}
