package com.tongji.agentworkspace.model;

public record WorkspaceMessage(long id, String role, String content, long createdAtMs) {
}
