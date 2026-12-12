package com.tongji.feedback.api.dto;

/**
 * 站内反馈创建 issue 的出参：GitHub issue 编号与页面地址。
 */
public record FeedbackCreateResponse(int number, String url) {}
