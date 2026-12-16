package com.tongji.comment.model;

import java.time.Instant;

/**
 * 评论查询结果行（内部在 Service 层按父评论聚合组装成 CommentResponse）。
 */
public record CommentRow(
        Long id,
        Long postId,
        Long userId,
        String authorType,
        Long replyCommentId,
        String replyToNickname,
        String content,
        String nickname,
        String avatar,
        Instant createTime
) {}
