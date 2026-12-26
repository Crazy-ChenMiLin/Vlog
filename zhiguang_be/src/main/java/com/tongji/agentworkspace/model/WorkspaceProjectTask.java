package com.tongji.agentworkspace.model;

import com.tongji.agentworkspace.enums.ProjectTaskStatusEnum;

public record WorkspaceProjectTask(long id, String instruction, ProjectTaskStatusEnum status, long createdAtMs,
                                   Long fileId) {
}
