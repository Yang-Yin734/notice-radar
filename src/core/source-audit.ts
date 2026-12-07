import type { RunsState } from './runs.ts';
import { scopedKey } from './runs.ts';

export type AuditStatus = 'healthy' | 'flaky' | 'broken' | 'stale';

export interface ConfiguredSourceInput {
  schoolId: string;
  schoolName: string;
  sourceId: string;
  sourceName: string;
  url: string;
  requiresBrowser?: boolean;
}

export interface AuditedSource {
  schoolId: string;
  schoolName: string;
  sourceId: string;
  sourceName: string;
  url: string;
  status: AuditStatus;
  recentFailStreak: number;
  recentOkRate: number | null;
  lastOutcome: string | null;
  lastSuccessAt: string | null;
  reason: string;
}

export interface AuditReport {
  generatedAt: string;
  total: number;
  counts: Record<AuditStatus, number>;
  sources: AuditedSource[];
}

function trailingFailStreak(history: ('ok' | 'fail')[]): number {
  let count = 0;
  for (let i = history.length - 1; i >= 0; i -= 1) {
    if (history[i] === 'fail') count += 1;
    else break;
  }
  return count;
}

export function auditSources(
  configured: ConfiguredSourceInput[],
  runs: RunsState,
  nowMs = Date.now(),
): AuditReport {
  const counts: Record<AuditStatus, number> = { healthy: 0, flaky: 0, broken: 0, stale: 0 };
  const staleWindowMs = 7 * 86_400_000;

  const sources: AuditedSource[] = configured.map((src) => {
    const key = scopedKey(src.schoolId, src.sourceId);
    const history = runs.sources[key] ?? [];
    const check = runs.checks?.[key];
    const streak = trailingFailStreak(history);
    const recentOkRate = history.length
      ? history.filter((x) => x === 'ok').length / history.length
      : null;
    const lastSuccessAt = check?.lastSuccessAt ?? null;
    const lastOutcome = check?.outcome ?? null;
    const lastSuccessMs = lastSuccessAt ? Date.parse(lastSuccessAt) : NaN;
    const ageMs = Number.isFinite(lastSuccessMs) ? nowMs - lastSuccessMs : null;

    let status: AuditStatus = 'healthy';
    let reason = '近期抓取正常';

    if (streak >= 3 || (check && check.outcome !== 'ok' && check.items === 0 && (streak >= 2 || !check.lastSuccessAt))) {
      status = 'broken';
      reason = streak >= 3 ? `连续失败 ${streak} 次` : `检查异常（${check?.outcome ?? 'unknown'}）且无历史成功记录`;
    } else if (!src.requiresBrowser && ageMs !== null && ageMs > staleWindowMs) {
      status = 'stale';
      const days = Math.floor(ageMs / 86_400_000);
      reason = `超过 ${days} 天未成功更新`;
    } else if (streak > 0 || (check && check.outcome !== 'ok')) {
      status = 'flaky';
      reason = streak > 0 ? `近期末尾连续失败 ${streak} 次` : `最近一次结果为 ${check?.outcome}`;
    } else if (!check && history.length === 0) {
      status = 'stale';
      reason = '尚无运行记录';
    }

    counts[status] += 1;
    return {
      schoolId: src.schoolId,
      schoolName: src.schoolName,
      sourceId: src.sourceId,
      sourceName: src.sourceName,
      url: src.url,
      status,
      recentFailStreak: streak,
      recentOkRate,
      lastOutcome,
      lastSuccessAt,
      reason,
    };
  });

  return {
    generatedAt: new Date(nowMs).toISOString(),
    total: sources.length,
    counts,
    sources,
  };
}

export function renderAuditMarkdown(report: AuditReport): string {
  const lines = [
    '## 全校源健康巡检摘要',
    '',
    `- 总源数：**${report.total}** · 正常 **${report.counts.healthy}** · 抖动 **${report.counts.flaky}** · 失效 **${report.counts.broken}** · 长期未更 **${report.counts.stale}**`,
    '',
  ];

  const attention = report.sources.filter((s) => s.status !== 'healthy');
  if (attention.length === 0) {
    lines.push('所有启用源状态均健康。');
    return lines.join('\n');
  }

  lines.push('| 状态 | 学校 | 栏目 | 原因 | 链接 |');
  lines.push('|---|---|---|---|---|');
  for (const s of attention.slice(0, 80)) {
    const label = s.status === 'broken' ? '❌ broken' : s.status === 'stale' ? '⏳ stale' : '⚠ flaky';
    lines.push(`| ${label} | ${s.schoolName} (${s.schoolId}) | ${s.sourceName} | ${s.reason} | [原文](${s.url}) |`);
  }
  if (attention.length > 80) {
    lines.push('', `> 其余 ${attention.length - 80} 条异常源已省略，可用 \`--json\` 查看完整清单。`);
  }
  return lines.join('\n');
}
