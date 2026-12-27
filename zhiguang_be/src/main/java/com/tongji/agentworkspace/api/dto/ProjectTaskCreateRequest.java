package com.tongji.agentworkspace.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import static com.tongji.agentworkspace.constant.WorkspaceConstant.MAX_PROMPT_LENGTH;

public record ProjectTaskCreateRequest(@NotBlank @Size(max = MAX_PROMPT_LENGTH) String instruction) {
}
