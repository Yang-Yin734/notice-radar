// 检查线上数据是否持续更新。抓取工作流成功不等于网页数据仍然新鲜。
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface FreshnessVerdict {
  ok: boolean;
  ageMinutes: number | null;
  problem: string | null;
}

export function evaluateFreshness(payload: unknown, now = new Date(), maxAgeMinutes = 360): FreshnessVerdict {
  const data = payload && typeof payload === 'object' ? payload as { generatedAt?: unknown; total?: unknown } : {};
  const stamp = typeof data.generatedAt === 'string' ? Date.parse(data.generatedAt) : NaN;
  if (!Number.isFinite(stamp)) return { ok: false, ageMinutes: null, problem: '数据缺少有效 generatedAt' };
  if (typeof data.total !== 'number' || data.total < 1) {
    return { ok: false, ageMinutes: null, problem: '归档条数为空或无效' };
  }
  const ageMinutes = Math.round((now.getTime() - stamp) / 60_000);
  if (ageMinutes < -10) return { ok: false, ageMinutes, problem: '数据生成时间晚于当前时间超过 10 分钟' };
  if (ageMinutes > maxAgeMinutes) {
    return { ok: false, ageMinutes, problem: `线上数据已 ${ageMinutes} 分钟未更新（阈值 ${maxAgeMinutes} 分钟）` };
  }
  return { ok: true, ageMinutes, problem: null };
}

async function main(): Promise<number> {
  const pkg = await import('../package.json', { with: { type: 'json' } });
  const url = new URL('dashboard-data.json', pkg.default.homepage).toString();
  try {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const verdict = evaluateFreshness(await response.json());
    console.log(`数据新鲜度：${verdict.ageMinutes ?? '?'} 分钟；${verdict.ok ? '正常' : verdict.problem}`);
    return verdict.ok ? 0 : 1;
  } catch (error) {
    console.error(`读取线上数据失败：${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(await main());
}
