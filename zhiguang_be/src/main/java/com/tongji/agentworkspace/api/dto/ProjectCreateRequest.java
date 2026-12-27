package com.tongji.agentworkspace.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import static com.tongji.agentworkspace.constant.WorkspaceConstant.MAX_TITLE_LENGTH;

public record ProjectCreateRequest(@NotBlank @Size(max = MAX_TITLE_LENGTH) String title) {
}
