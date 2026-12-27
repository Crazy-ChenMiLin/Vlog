package com.tongji.agentworkspace.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import static com.tongji.agentworkspace.constant.WorkspaceConstant.MAX_PROMPT_LENGTH;

public record MessageCreateRequest(
        @NotBlank(message = "消息不能为空") @Size(max = MAX_PROMPT_LENGTH, message = "消息不能超过 8000 字") String content) {
}
