import type { Notice } from '../types.ts';

export interface ActionCard {
  actionType: string;
  audience: string;
  deadline: string | null;
  hint: string;
}

const ACTION_KEYWORD_RE =
  /报名|选课|退课|补选|重修|申请|缴费|注册|补考|缓考|转专业|推免|保研|奖学金|助学金|评优|答辩|实习|体测|四六级|CET|征集|提交/;

/**
 * 通用规则办事摘要卡提取（零 AI 成本）：
 * 仅针对含截止日或命中明确办事关键词的通知生成结构化摘要，避免给普通新闻硬塞卡片。
 */
export function extractActionCard(notice: Pick<Notice, 'title' | 'tag' | 'sourceName' | 'deadline'>): ActionCard | null {
  const text = `${notice.title ?? ''} ${notice.tag ?? ''} ${notice.sourceName ?? ''}`;
  const hasDeadline = Boolean(notice.deadline);
  if (!hasDeadline && !ACTION_KEYWORD_RE.test(text)) return null;

  let actionType = '常规办理';
  if (/四六级|CET|补考|缓考|考试|答辩|体测/.test(text)) actionType = '考试与考核';
  else if (/选课|退课|补选|重修|微专业|辅修|转专业|注册/.test(text)) actionType = '选课与学籍';
  else if (/奖学金|助学金|资助|评优|推免|保研/.test(text)) actionType = '资助与评奖';
  else if (/报名|申请|缴费|征集|实习|提交/.test(text)) actionType = '报名与申请';

  let audience = '全体关注同学';
  if (/本科/.test(text) && !/研究|硕|博/.test(text)) audience = '本科生';
  else if (/研究|硕|博/.test(text) && !/本科/.test(text)) audience = '研究生';
  else if (/应届|毕业生/.test(text)) audience = '毕业生';
  else if (/新生/.test(text)) audience = '新生';

  const hint = hasDeadline
    ? `截止日期 ${notice.deadline}，建议核对原文确认材料与办理入口。`
    : '请点击原文确认具体办理时间、材料清单与系统入口。';

  return {
    actionType,
    audience,
    deadline: notice.deadline ?? null,
    hint,
  };
}
