package com.tongji.agentworkspace.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import static com.tongji.agentworkspace.constant.WorkspaceConstant.MAX_TITLE_LENGTH;

public record ConversationCreateRequest(
        @NotBlank(message = "会话标题不能为空") @Size(max = MAX_TITLE_LENGTH, message = "会话标题不能超过 120 字") String title) {
}
