package com.tongji.agentworkspace.api.dto;

import com.fasterxml.jackson.annotation.JsonFormat;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.tongji.agentworkspace.enums.ProjectTaskStatusEnum;

import java.time.Instant;
import java.util.List;

public record ProjectDetailResponse(String id, String title,
                                    @JsonFormat(shape = JsonFormat.Shape.STRING) Instant updatedAt,
                                    List<FileSummaryResponse> files, List<TaskResponse> tasks) {
    public record FileSummaryResponse(String id, String name,
                                      @JsonFormat(shape = JsonFormat.Shape.STRING) Instant createdAt) {
    }

    public record TaskResponse(String id, String instruction, ProjectTaskStatusEnum status,
                               @JsonFormat(shape = JsonFormat.Shape.STRING) Instant createdAt,
                               @JsonInclude(JsonInclude.Include.NON_NULL) String fileId) {
    }
}
