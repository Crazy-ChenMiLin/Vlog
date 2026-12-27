package com.tongji.agentworkspace.api.dto;

import com.fasterxml.jackson.annotation.JsonFormat;

import java.time.Instant;

public record ConversationSummaryResponse(String id, String title,
                                          @JsonFormat(shape = JsonFormat.Shape.STRING) Instant updatedAt) {
}
