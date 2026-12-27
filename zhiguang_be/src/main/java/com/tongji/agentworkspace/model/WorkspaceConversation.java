package com.tongji.agentworkspace.model;

public record WorkspaceConversation(String id, long ownerId, String title, long updatedAtMs, boolean running) {
}
