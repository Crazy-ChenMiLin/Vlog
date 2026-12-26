package com.tongji.agentworkspace.model;

public record WorkspaceProject(long rowId, String id, long ownerId, String title, long updatedAtMs) {
}
