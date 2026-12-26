package com.tongji.agentworkspace.api.dto;

import com.fasterxml.jackson.annotation.JsonFormat;

import java.time.Instant;
import java.util.List;

public record AdminConversationPageResponse(List<ItemResponse> items, long total, int page, int size) {
    public record ItemResponse(String id, String title, @JsonFormat(shape = JsonFormat.Shape.STRING) Instant updatedAt,
                               String ownerId) {
    }
}
