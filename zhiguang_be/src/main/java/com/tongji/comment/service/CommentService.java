package com.tongji.comment.service;

import com.tongji.comment.api.dto.CommentResponse;
import com.tongji.comment.mapper.CommentMapper;
import com.tongji.comment.model.Comment;
import com.tongji.comment.model.CommentRow;
import com.tongji.knowpost.id.SnowflakeIdGenerator;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Service
@RequiredArgsConstructor
public class CommentService {

    private final CommentMapper commentMapper;
    private final SnowflakeIdGenerator idGenerator;

    /** @return the id of the stored comment, so the caller can trigger an Agent run. */
    public Long create(Long postId, Long userId, String content) {
        long id = idGenerator.nextId();
        commentMapper.insert(Comment.builder()
                .id(id)
                .postId(postId)
                .userId(userId)
                .content(content)
                .createTime(Instant.now())
                .build());
        return id;
    }

    /**
     * 按页查询主评论，并将关联到对应主评论的回复（如 @知光 Agent 回复）聚合并挂接在 replies 下返回。
     */
    public List<CommentResponse> listByPostId(long postId, int page, int size) {
        int limit = Math.min(Math.max(size, 1), 50);
        int offset = Math.max(page - 1, 0) * limit;
        List<CommentRow> topLevel = commentMapper.listTopLevelByPostId(postId, limit, offset);
        if (topLevel == null || topLevel.isEmpty()) {
            return List.of();
        }

        List<Long> parentIds = topLevel.stream().map(CommentRow::id).toList();
        List<CommentRow> replies = commentMapper.listRepliesByParentIds(postId, parentIds);
        Map<Long, List<CommentResponse>> repliesByParent = new LinkedHashMap<>();
        if (replies != null) {
            for (CommentRow row : replies) {
                if (row.replyCommentId() == null) {
                    continue;
                }
                repliesByParent
                        .computeIfAbsent(row.replyCommentId(), ignored -> new ArrayList<>())
                        .add(toResponse(row, List.of()));
            }
        }

        return topLevel.stream()
                .map(row -> toResponse(row, List.copyOf(repliesByParent.getOrDefault(row.id(), List.of()))))
                .toList();
    }

    private CommentResponse toResponse(CommentRow row, List<CommentResponse> replies) {
        return new CommentResponse(
                row.id(),
                row.postId(),
                row.userId(),
                row.authorType(),
                row.replyCommentId(),
                row.replyToNickname(),
                row.content(),
                row.nickname(),
                row.avatar(),
                row.createTime(),
                replies
        );
    }
}
