package com.tongji.agent.service;

import org.springframework.stereotype.Component;

import java.util.List;
import java.util.regex.Pattern;

/**
 * Decides which AgentOS agent should answer an @知光 comment.
 *
 * <p>Two agents exist and they must not be confused:</p>
 * <ul>
 *   <li>the post answerer reads the inlined post body and talks about that post;</li>
 *   <li>the SQL analyst runs read-only queries against the business database.</li>
 * </ul>
 *
 * <p>Sending a data question to the post answerer yields "I only answer
 * questions about this post"; sending a post question to the analyst burns a
 * database round-trip and produces an answer unrelated to the thread. So the
 * route is decided here, deterministically, before any model call.</p>
 *
 * <p>Deliberately keyword-based rather than model-based: this runs on every
 * comment, must be cheap, and must be predictable enough to test. A wrong
 * classification only costs a worse answer — it cannot leak data, because the
 * SQL agent is itself read-only and the caller decides what prompt it sees.</p>
 */
@Component
public class AgentIntentRouter {

    /** Which agent answers. */
    public enum Route {
        /** Questions about the post in the thread. */
        POST,
        /** Questions that need database numbers. */
        DATA
    }

    /**
     * Signals that the user wants numbers out of the database.
     *
     * <p>Kept narrow on purpose. "这篇文章讲了什么" must not match; "现在有多少
     * 篇文章" must. Chinese has no word boundaries, so these are plain substring
     * matches on the normalised question.</p>
     */
    private static final List<String> DATA_KEYWORDS = List.of(
            "多少", "几条", "几个", "几篇", "统计", "总数", "数量", "占比",
            "最近一个月", "最近一周", "最近7天", "最近30天", "上个月", "本月",
            "排名", "排行", "最多", "最少", "平均", "分布",
            "购买记录", "订单", "销量", "收入", "营收",
            "注册用户", "活跃用户", "新增用户", "登录"
    );

    /**
     * Signals that the user is asking about the post itself, even if the
     * sentence also contains a number word ("这篇文章有多少字" is about the post).
     * These win over {@link #DATA_KEYWORDS}.
     */
    private static final List<String> POST_KEYWORDS = List.of(
            "这篇", "本文", "文中", "文章讲", "帖子讲", "作者", "总结", "概括",
            "讲了什么", "说了什么", "什么意思", "核心观点", "主要观点", "要点"
    );

    /** Explicit data prefix, e.g. "@知光查数据". Always wins. */
    private static final Pattern EXPLICIT_DATA =
            Pattern.compile("^(查数据|查询数据|数据[:：]|sql[:：])", Pattern.CASE_INSENSITIVE);

    /**
     * @param question the user's question, already stripped of the @知光 mention
     * @return which agent should answer
     */
    public Route route(String question) {
        if (question == null || question.isBlank()) {
            return Route.POST;
        }
        String q = question.strip();

        // An explicit prefix is an instruction, not something to infer.
        if (EXPLICIT_DATA.matcher(q).find()) {
            return Route.DATA;
        }

        // "about this post" beats a stray number word.
        for (String k : POST_KEYWORDS) {
            if (q.contains(k)) {
                return Route.POST;
            }
        }

        for (String k : DATA_KEYWORDS) {
            if (q.contains(k)) {
                return Route.DATA;
            }
        }

        // Default to the post answerer: most comments are about the thread, and
        // it is the safer of the two (no database access).
        return Route.POST;
    }
}
