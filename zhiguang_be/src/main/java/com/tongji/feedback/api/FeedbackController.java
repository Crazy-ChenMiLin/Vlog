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

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

/**
 * 站内反馈：直接创建 GitHub issue。
 * 需要登录；每用户限流在 Service 层做，避免刷爆仓库。
 */
@RestController
@RequestMapping("/api/v1/feedback")
@Tag(name = "反馈 · 站内反馈", description = "站内反馈提交，服务层按用户限流后创建 GitHub issue")
public class FeedbackController {

    private final FeedbackService feedbackService;

    public FeedbackController(FeedbackService feedbackService) {
        this.feedbackService = feedbackService;
    }

    @Operation(summary = "提交站内反馈", description = "需登录；服务层按用户限流，直接创建 GitHub issue，超限时返回错误提示。")
    @PostMapping("/issues")
    public FeedbackCreateResponse create(@Valid @RequestBody FeedbackCreateRequest request,
                                         @AuthenticationPrincipal Jwt jwt) {
        long userId = Long.parseLong(jwt.getSubject());
        return feedbackService.createIssue(request, userId);
    }
}
