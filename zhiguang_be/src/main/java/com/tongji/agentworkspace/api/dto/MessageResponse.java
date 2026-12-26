package com.tongji.agentworkspace.api.dto;

import com.fasterxml.jackson.annotation.JsonFormat;
import io.swagger.v3.oas.annotations.media.Schema;

import java.time.Instant;

public record MessageResponse(String id, @Schema(allowableValues = {"user", "assistant"}) String role, String content,
                              @JsonFormat(shape = JsonFormat.Shape.STRING) Instant createdAt) {
}
