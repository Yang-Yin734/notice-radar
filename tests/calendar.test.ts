import assert from 'node:assert/strict';
import test from 'node:test';
import { escapeIcsText, nextDayYmd, renderSchoolCalendar } from '../src/core/calendar.ts';
import type { CalendarNotice } from '../src/core/calendar.ts';

const notice = (over: Partial<CalendarNotice> = {}): CalendarNotice => ({
  id: 'ddl-1',
  sourceId: 'jwc',
  sourceName: '教务处·通知',
  school: 'uestc',
  title: '四六级报名，请按时缴费;详情见官网',
  url: 'https://www.jwc.uestc.edu.cn/info/1.htm',
  date: '2026-12-20',
  tag: '考试',
  deadline: '2026-12-31',
  ...over,
});

test('静态日历订阅：转义特殊字符、计算跨年次日并生成合法 RFC 5545 事件', () => {
  assert.equal(escapeIcsText('a,b;c\\d\ne'), 'a\\,b\\;c\\\\d\\ne');
  assert.equal(nextDayYmd('2026-12-31'), '20270101');
  assert.equal(nextDayYmd('2026-02-30'), null);

  const { ics, eventCount } = renderSchoolCalendar(
    { name: '电子科技大学 · DDL 日历', description: '全学期截止日订阅' },
    [
      notice({ id: 'no-ddl', deadline: undefined }),
      notice({ id: 'bad-ddl', deadline: '2026-02-30' }),
      notice({ id: 'ok-1', deadline: '2026-12-31' }),
      notice({ id: 'ok-2', deadline: '2026-12-28', title: '选课退补' }),
    ],
  );

  assert.equal(eventCount, 2);
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /X-WR-CALNAME:电子科技大学 · DDL 日历/);
  assert.match(ics, /DTSTART;VALUE=DATE:20261228\r\nDTEND;VALUE=DATE:20261229/);
  assert.match(ics, /DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101/);
  assert.match(ics, /TRIGGER:-P1D/);
  assert.match(ics, /四六级报名，请按时缴费\\;详情见官网/);
});
