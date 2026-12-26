import type { Notice } from '../types.ts';

export interface CalendarMeta {
  name: string;
  description: string;
  prodId?: string;
}

export type CalendarNotice = Notice & { firstSeenAt?: string };

/** RFC 5545 TEXT 字段转义。 */
export function escapeIcsText(input: string): string {
  return String(input ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/** 校验 YYYY-MM-DD 是否合法日历日期并返回次日 YYYYMMDD（供全天事件 DTEND 使用）。 */
export function nextDayYmd(ymd: string): string | null {
  const raw = String(ymd ?? '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const ms = Date.parse(`${raw}T00:00:00Z`);
  if (!Number.isFinite(ms)) return null;
  const check = new Date(ms).toISOString().slice(0, 10);
  if (check !== raw) return null;
  return new Date(ms + 86_400_000).toISOString().slice(0, 10).replace(/-/g, '');
}

/** 渲染标准 RFC 5545 静态订阅日历（供 iOS / macOS / Google Calendar 直接订阅）。 */
export function renderSchoolCalendar(
  meta: CalendarMeta,
  items: CalendarNotice[],
  limit = 120,
): { ics: string; eventCount: number } {
  const withDeadline = items
    .filter((it) => Boolean(it.deadline && nextDayYmd(it.deadline)))
    .sort((a, b) => String(a.deadline).localeCompare(String(b.deadline)))
    .slice(0, Math.max(0, limit));

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${meta.prodId ?? '-//notice-radar//Campus DDL Calendar//ZH'}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(meta.name)}`,
    `X-WR-CALDESC:${escapeIcsText(meta.description)}`,
    'X-WR-TIMEZONE:Asia/Shanghai',
  ];

  for (const it of withDeadline) {
    const startDate = String(it.deadline).slice(0, 10);
    const endCompact = nextDayYmd(startDate);
    if (!endCompact) continue;
    const startCompact = startDate.replace(/-/g, '');
    const uid = `${String(it.id || startCompact).replace(/[^A-Za-z0-9_-]/g, '')}@notice-radar`;
    const descParts = [`来源：${it.sourceName}`, `原文：${it.url}`];
    if (it.tag) descParts.push(`分类：${it.tag}`);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTART;VALUE=DATE:${startCompact}`,
      `DTEND;VALUE=DATE:${endCompact}`,
      `SUMMARY:${escapeIcsText(`【截止】${it.title}`)}`,
      `DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`,
      `URL:${it.url}`,
      'BEGIN:VALARM',
      'TRIGGER:-P1D',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeIcsText(`明天截止：${it.title}`)}`,
      'END:VALARM',
      'END:VEVENT',
    );
  }

  lines.push('END:VCALENDAR', '');
  return { ics: lines.join('\r\n'), eventCount: withDeadline.length };
}
