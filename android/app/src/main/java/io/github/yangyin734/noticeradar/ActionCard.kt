package io.github.yangyin734.noticeradar

data class ActionCard(
    val actionType: String,
    val audience: String,
    val deadline: String?,
    val hint: String,
)

private val ACTION_WORDS = listOf(
    "报名", "选课", "退课", "补选", "重修", "申请", "缴费", "注册",
    "补考", "缓考", "转专业", "推免", "保研", "奖学金", "助学金",
    "评优", "答辩", "实习", "体测", "四六级", "CET", "征集", "提交",
)

private val EXAM_WORDS = listOf("四六级", "CET", "补考", "缓考", "考试", "答辩", "体测")
private val COURSE_WORDS = listOf("选课", "退课", "补选", "重修", "微专业", "辅修", "转专业", "注册")
private val AWARD_WORDS = listOf("奖学金", "助学金", "资助", "评优", "推免", "保研")
private val APPLY_WORDS = listOf("报名", "申请", "缴费", "征集", "实习", "提交")
private val GRAD_WORDS = listOf("应届", "毕业生")

/**
 * 规则版办事摘要卡（与网页版 `src/core/action-card.ts` 口径一致）。
 * 普通新闻且无截止日、无附件、无办事入口时返回 null。
 */
fun extractActionCard(notice: Notice): ActionCard? {
    val text = "${notice.title} ${notice.tag.orEmpty()} ${notice.sourceName}"
    val hasAny: (List<String>) -> Boolean = { words -> words.any { text.contains(it) } }
    if (notice.deadline.isNullOrBlank() &&
        notice.attachments.isEmpty() &&
        notice.actionUrl.isNullOrBlank() &&
        !hasAny(ACTION_WORDS)
    ) {
        return null
    }
    val actionType = when {
        hasAny(EXAM_WORDS) -> "考试与考核"
        hasAny(COURSE_WORDS) -> "选课与学籍"
        hasAny(AWARD_WORDS) -> "资助与评奖"
        hasAny(APPLY_WORDS) -> "报名与申请"
        else -> "常规办理"
    }
    val audience = when {
        text.contains("本科") && !text.contains("研究") -> "本科生"
        text.contains("研究") && !text.contains("本科") -> "研究生"
        hasAny(GRAD_WORDS) -> "毕业生"
        text.contains("新生") -> "新生"
        else -> "全体关注同学"
    }
    val hint = if (!notice.deadline.isNullOrBlank()) {
        "截止 ${notice.deadline}，请核对原文材料与入口"
    } else {
        "请查看原文确认办理时间与材料要求"
    }
    return ActionCard(
        actionType = actionType,
        audience = audience,
        deadline = notice.deadline,
        hint = hint,
    )
}
