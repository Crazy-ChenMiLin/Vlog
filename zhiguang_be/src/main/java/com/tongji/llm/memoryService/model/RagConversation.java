package com.tongji.llm.memoryService.model;

import lombok.Data;

import java.time.LocalDateTime;

@Data
public class RagConversation {
    private Long id;
    private Long userId;
    private String scope;
    private Long postId;
    private String title;
    /** Pending AgentOS workflow state for resume generation, null when idle. */
    private String agentosWorkflowId;
    private String agentosRunId;
    private String agentosSessionId;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
