package com.tongji.feedback.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * 站内反馈创建 issue 的入参。
 */
public record FeedbackCreateRequest(
        @NotBlank @Size(min = 4, max = 120) String title,
        @NotBlank @Size(min = 10, max = 4000) String body,
        @Pattern(regexp = "bug|feature|other") String kind,
        @Size(max = 500) String pageUrl,
        @Size(max = 1000) String expectation,
        @Size(max = 1000) String steps) {}
