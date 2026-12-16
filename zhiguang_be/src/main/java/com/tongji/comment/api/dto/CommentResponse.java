package com.tongji.comment.api.dto;

import io.swagger.v3.oas.annotations.media.Schema;

import java.time.Instant;
import java.util.List;

public record CommentResponse(
        Long id,
        Long postId,
        Long userId,
        /** USER or AGENT — lets the UI mark "知光 Agent" replies. */
        @Schema(description = "评论作者类型：USER=普通用户，AGENT=知光 Agent")
        String authorType,
        @Schema(description = "所回复的评论 ID（Agent 回复时指向触发评论）")
        Long replyCommentId,
        @Schema(description = "所回复评论的作者昵称")
        String replyToNickname,
        String content,
        String nickname,
        String avatar,
        Instant createTime,
        @Schema(description = "挂在该评论下的回复列表（如 @知光 的回复）")
        List<CommentResponse> replies
) {
    public CommentResponse(Long id, Long postId, Long userId, String authorType,
                           String content, String nickname, String avatar, Instant createTime) {
        this(id, postId, userId, authorType, null, null, content, nickname, avatar, createTime, List.of());
    }
}
