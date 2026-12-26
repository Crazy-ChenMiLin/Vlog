package com.tongji.agentworkspace.api.dto;

import com.fasterxml.jackson.annotation.JsonFormat;

import java.time.Instant;
import java.util.List;

public record ConversationDetailResponse(String id, String title,
                                         @JsonFormat(shape = JsonFormat.Shape.STRING) Instant updatedAt,
                                         List<MessageResponse> messages, boolean running) {
}
