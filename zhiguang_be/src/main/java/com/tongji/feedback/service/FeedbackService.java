package com.tongji.feedback.service;

import com.tongji.feedback.api.dto.FeedbackCreateRequest;
import com.tongji.feedback.api.dto.FeedbackCreateResponse;

/**
 * 站内反馈：创建 GitHub issue。
 */
public interface FeedbackService {

    /**
     * 创建 GitHub issue。
     *
     * @param request 反馈内容
     * @param userId  当前登录用户 ID
     * @return issue 编号与页面地址
     */
    FeedbackCreateResponse createIssue(FeedbackCreateRequest request, long userId);
}
