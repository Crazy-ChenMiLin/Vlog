package com.tongji.comment.api;

import com.tongji.auth.tokenservice.JwtService;
import com.tongji.common.exception.BusinessException;
import com.tongji.common.exception.ErrorCode;
import com.tongji.comment.api.dto.CommentResponse;
import com.tongji.comment.api.dto.CreateCommentRequest;
import com.tongji.comment.service.CommentService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import java.util.List;

@RestController
@RequestMapping("/api/v1/comments")
@Tag(name = "评论 · 帖子评论", description = "帖子评论的创建与按帖子分页查询")
@Validated
@RequiredArgsConstructor
public class CommentController {

    private final CommentService commentService;
    private final JwtService jwtService;
    private final com.tongji.agent.service.AgentTriggerService agentTriggerService;

    @Operation(summary = "发表评论", description = "需 Bearer 令牌；postId 需为合法数字，评论提交成功后触发 Agent 处理，成功返回 204。")
    @PostMapping
    public ResponseEntity<Void> create(@Valid @RequestBody CreateCommentRequest request,
                                       @AuthenticationPrincipal Jwt jwt) {
        long userId = jwtService.extractUserId(jwt);
        long postId;
        try {
            postId = Long.parseLong(request.postId());
        } catch (NumberFormatException e) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "postId 非法");
        }
        // v5 §19.3: the comment is committed first; the Agent runs afterwards.
        long commentId = commentService.create(postId, userId, request.content());
        agentTriggerService.onCommentCreated(commentId, postId, userId, request.content());
        return ResponseEntity.noContent().build();
    }

    @Operation(summary = "分页查询帖子评论", description = "公开接口；按 postId 分页返回主评论，并在每条主评论的 replies 中附带 @知光 回复，page 从 1 开始，size 默认 20。")
    @GetMapping
    public List<CommentResponse> list(@RequestParam("postId") long postId,
                                @RequestParam(value = "page", defaultValue = "1") int page,
                                @RequestParam(value = "size", defaultValue = "20") int size) {
        return commentService.listByPostId(postId, page, size);
    }
}
