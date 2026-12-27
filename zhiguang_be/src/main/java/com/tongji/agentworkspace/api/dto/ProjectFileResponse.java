package com.tongji.agentworkspace.api.dto;

import com.fasterxml.jackson.annotation.JsonFormat;

import java.time.Instant;

public record ProjectFileResponse(String id, String name, String content,
                                  @JsonFormat(shape = JsonFormat.Shape.STRING) Instant createdAt) {
}
