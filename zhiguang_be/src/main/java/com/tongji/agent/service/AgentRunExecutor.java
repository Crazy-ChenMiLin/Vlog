package com.tongji.agent.service;

import com.tongji.agent.client.AgentOsClient;
import com.tongji.agent.config.AgentProperties;
import com.tongji.agent.internal.AgentPostLookupService;
import com.tongji.agent.internal.AgentPostView;
import com.tongji.agent.mapper.AgentRunMapper;
import com.tongji.agent.model.AgentRun;
import com.tongji.agent.model.AgentRunStatus;
import jakarta.annotation.PreDestroy;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.*;

/**
 * Bounded background executor for Agent Runs (v5 §19.3).
 *
 * <p>A hot post must never create unbounded threads, so the pool and its queue
 * are both fixed. Work beyond the queue is rejected and the run is marked
 * FAILED rather than silently dropped.</p>
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class AgentRunExecutor {

    /** AgentOS has no context of its own about zhiguang posts, so the prompt carries everything. */
    private static final int MAX_POST_CONTENT = 8000;

    private final AgentRunMapper agentRunMapper;
    private final AgentOsClient agentOsClient;
    private final AgentPostLookupService postLookupService;
    private final AgentProperties props;
    private final AgentRunFinishService finishService;
    private final AgentIntentRouter intentRouter;

    /**
     * Maps a route to the configured AgentOS agent id.
     *
     * <p>Data questions fall back to the post answerer when SQL is disabled, so
     * turning the feature off degrades to "I cannot look that up" instead of
     * failing the run.</p>
     */
    private String agentIdFor(AgentIntentRouter.Route route) {
        if (route == AgentIntentRouter.Route.DATA && props.isSqlEnabled()) {
            return props.getAgentosSqlAgentId();
        }
        return props.getAgentosAgentId();
    }

    private ExecutorService pool;

    private synchronized ExecutorService pool() {
        if (pool == null) {
            pool = new ThreadPoolExecutor(
                    props.getPoolSize(),
                    props.getPoolSize(),
                    60L, TimeUnit.SECONDS,
                    new ArrayBlockingQueue<>(props.getQueueCapacity()),
                    new ThreadPoolExecutor.AbortPolicy()
            );
        }
        return pool;
    }

    public void submit(long runId) {
        try {
            pool().submit(() -> run(runId));
        } catch (RejectedExecutionException e) {
            log.warn("agent run {} rejected: queue full", runId);
            agentRunMapper.markFinished(runId, AgentRunStatus.FAILED.name(), "Agent 队列已满，请稍后重试");
        }
    }

    void run(long runId) {
        // Atomic claim: only one worker may proceed (v5 §19.6).
        if (agentRunMapper.claim(runId) != 1) {
            log.info("agent run {} already claimed — skipping", runId);
            return;
        }
        AgentRun run = agentRunMapper.findById(runId);
        if (run == null) return;

        Instant start = Instant.now();
        try {
            AgentIntentRouter.Route route = intentRouter.route(questionOf(run));
            String agentId = agentIdFor(route);
            // The session key carries the route so a data follow-up does not
            // land in the post answerer's history and vice versa.
            String sessionKey = (route == AgentIntentRouter.Route.DATA ? "data:" : "post:")
                    + run.getPostId();
            log.info("agent run {} routed to {} ({})", runId, agentId, route);

            String reply = agentOsClient.ask(
                    agentId,
                    sessionKey,
                    run.getActorUserId(),
                    promptFor(run, route));
            finishService.finishSuccess(runId, reply);
            log.info("agent run {} succeeded in {} ms", runId, Duration.between(start, Instant.now()).toMillis());
        } catch (Exception e) {
            boolean timeout = e.getCause() instanceof java.net.http.HttpTimeoutException
                    || e instanceof java.util.concurrent.TimeoutException
                    || (e.getMessage() != null && e.getMessage().contains("超时"));
            String status = timeout ? AgentRunStatus.TIMEOUT.name() : AgentRunStatus.FAILED.name();
            String userMessage = timeout
                    ? "知光 Agent：本次处理超时，请稍后重试。"
                    : "知光 Agent：本次处理失败，请稍后重试。";
            // v5 §19.5: never silent, never retried automatically.
            finishService.finishFailure(runId, status, userMessage, e.getMessage());
            log.warn("agent run {} {} after {} ms: {}", runId, status,
                    Duration.between(start, Instant.now()).toMillis(), e.getMessage());
        }
    }

    /**
     * Builds the whole prompt from what zhiguang already knows.
     *
     * <p>The post body is fetched here rather than letting the agent call back
     * for it: {@link AgentPostLookupService} already handles paid-post
     * degradation, object-storage reads and read-failure reporting. Sending the
     * text inline keeps the AgentOS side stateless and the failure surface in
     * one place.</p>
     *
     * <p>A data question does not include the post body: the SQL analyst has no
     * use for it, and sending it would let the model mix the two sources into
     * one answer.</p>
     */
    private String promptFor(AgentRun run, AgentIntentRouter.Route route) {
        StringBuilder sb = new StringBuilder();
        if (route == AgentIntentRouter.Route.DATA) {
            sb.append("【数据查询请求】").append(questionOf(run)).append('\n');
            return sb.toString();
        }
        try {
            AgentPostView post = postLookupService.getForAgent(run.getPostId());
            sb.append("【帖子标题】").append(nullToEmpty(post.title())).append('\n');
            String author = nullToEmpty(post.authorNickname());
            if (!author.isBlank()) sb.append("【作者】").append(author).append('\n');
            String tags = nullToEmpty(post.tags());
            if (!tags.isBlank()) sb.append("【标签】").append(tags).append('\n');
            sb.append("【正文】\n").append(abbreviate(nullToEmpty(post.content()))).append('\n');
        } catch (RuntimeException e) {
            // Post unreadable (deleted, storage down): tell the agent so it can
            // say something useful instead of hallucinating the content.
            log.warn("post {} unreadable for agent run {}: {}", run.getPostId(), run.getId(), e.getMessage());
            sb.append("【帖子正文】读取失败：").append(abbreviate(e.getMessage())).append('\n');
        }
        sb.append('\n').append("【用户问题】").append(questionOf(run)).append('\n');
        return sb.toString();
    }

    private static String questionOf(AgentRun run) {
        String q = run.getQuestion();
        return q == null || q.isBlank() ? "请阅读并总结本帖内容。" : q;
    }

    private static String nullToEmpty(String s) {
        return s == null ? "" : s;
    }

    private static String abbreviate(String s) {
        if (s == null) return "";
        String trimmed = s.trim();
        return trimmed.length() <= MAX_POST_CONTENT
                ? trimmed
                : trimmed.substring(0, MAX_POST_CONTENT) + "\n…（正文过长已截断）";
    }

    @PreDestroy
    public void shutdown() {
        if (pool != null) pool.shutdownNow();
    }
}
