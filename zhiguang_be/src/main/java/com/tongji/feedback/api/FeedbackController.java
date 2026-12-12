package com.tongji.feedback.api;

import com.tongji.feedback.api.dto.FeedbackCreateRequest;
import com.tongji.feedback.api.dto.FeedbackCreateResponse;
import com.tongji.feedback.service.FeedbackService;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 站内反馈：直接创建 GitHub issue。
 * 需要登录；每用户限流在 Service 层做，避免刷爆仓库。
 */
@RestController
@RequestMapping("/api/v1/feedback")
public class FeedbackController {

    private final FeedbackService feedbackService;

    public FeedbackController(FeedbackService feedbackService) {
        this.feedbackService = feedbackService;
    }

    @PostMapping("/issues")
    public FeedbackCreateResponse create(@Valid @RequestBody FeedbackCreateRequest request,
                                         @AuthenticationPrincipal Jwt jwt) {
        long userId = Long.parseLong(jwt.getSubject());
        return feedbackService.createIssue(request, userId);
    }
}
