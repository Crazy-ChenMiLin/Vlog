package com.tongji.agent.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * Agent runtime settings (v5 §19).
 *
 * <p>The AgentOS run is synchronous — AgentOS holds the HTTP connection until
 * the whole agent turn finishes — so the Java side must impose its own, shorter
 * timeout (120s by default) and never wait forever. A Java timeout does NOT
 * cancel the upstream run (v5 §19.4).</p>
 *
 * <p>The timeout also has to stay under Cloudflare's ~140s idle cutoff: the
 * AgentOS instance is published through a Cloudflare Tunnel, and a longer wait
 * gets the connection dropped mid-run.</p>
 */
@Component
@ConfigurationProperties(prefix = "agent")
public class AgentProperties {

    /** Base URL of the AgentOS instance, e.g. https://agent.chenmilin.xyz */
    private String agentosBaseUrl = "";
    /** AgentOS agent id that answers questions about the post itself. */
    private String agentosAgentId = "zhiguang-post-answerer";
    /**
     * AgentOS agent id that answers data questions by running read-only SQL.
     * Kept separate from {@link #agentosAgentId} on purpose: the SQL agent holds
     * database tools, and routing it by intent is what keeps it from answering
     * ordinary post questions with query results.
     */
    private String agentosSqlAgentId = "post-analytics";
    /** Whether data questions may reach the SQL agent at all. */
    private boolean sqlEnabled = true;
    /**
     * AgentOS workflow id used by the right-side chat dialog for resume PDFs.
     * AgentOsClient holds an allowlist, so a mistyped value fails instead of
     * starting some other workflow from a chat message.
     */
    private String agentosResumeWorkflowId = "resume-builder";
    /**
     * How long one chat turn may wait for a resume workflow to pause/finish
     * (seconds). While waiting, the SSE stream emits keepalive pings so the
     * 60s idle timeout and Cloudflare's idle cutoff are not tripped.
     */
    private int resumeWaitSeconds = 240;
    /**
     * ServiceAccount bearer token for AgentOS. Empty in RUNTIME_ENV=dev (the
     * AgentOS REST API is anonymous there); required in production, otherwise
     * anyone who knows the hostname can run our agents and burn our tokens.
     */
    private String agentosToken = "";
    /** Hard cap on one Agent turn. */
    private int timeoutSeconds = 120;
    /** Bounded worker pool — a hot post must not create unbounded threads. */
    private int poolSize = 4;
    private int queueCapacity = 100;
    /** Fixed account backing Agent comments (comments.user_id is a FK). */
    private long commentUserId = 999999999L;

    public String getAgentosBaseUrl() { return agentosBaseUrl; }
    public void setAgentosBaseUrl(String v) { this.agentosBaseUrl = v; }
    public String getAgentosAgentId() { return agentosAgentId; }
    public void setAgentosAgentId(String v) { this.agentosAgentId = v; }
    public String getAgentosSqlAgentId() { return agentosSqlAgentId; }
    public void setAgentosSqlAgentId(String v) { this.agentosSqlAgentId = v; }
    public boolean isSqlEnabled() { return sqlEnabled; }
    public void setSqlEnabled(boolean v) { this.sqlEnabled = v; }
    public String getAgentosResumeWorkflowId() { return agentosResumeWorkflowId; }
    public void setAgentosResumeWorkflowId(String v) { this.agentosResumeWorkflowId = v; }
    public int getResumeWaitSeconds() { return resumeWaitSeconds; }
    public void setResumeWaitSeconds(int v) { this.resumeWaitSeconds = v; }
    public String getAgentosToken() { return agentosToken; }
    public void setAgentosToken(String v) { this.agentosToken = v; }
    public int getTimeoutSeconds() { return timeoutSeconds; }
    public void setTimeoutSeconds(int v) { this.timeoutSeconds = v; }
    public int getPoolSize() { return poolSize; }
    public void setPoolSize(int v) { this.poolSize = v; }
    public int getQueueCapacity() { return queueCapacity; }
    public void setQueueCapacity(int v) { this.queueCapacity = v; }
    public long getCommentUserId() { return commentUserId; }
    public void setCommentUserId(long v) { this.commentUserId = v; }
}
