package com.tongji.comment.service;

import com.tongji.comment.api.dto.CommentResponse;
import com.tongji.comment.mapper.CommentMapper;
import com.tongji.comment.model.CommentRow;
import com.tongji.knowpost.id.SnowflakeIdGenerator;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@Tag("unit")
class CommentServiceTest {

    @Mock
    private CommentMapper commentMapper;
    @Mock
    private SnowflakeIdGenerator idGenerator;

    @InjectMocks
    private CommentService commentService;

    @Test
    void listByPostIdAttachesAgentRepliesToTriggeringComment() {
        long postId = 1001L;
        Instant t1 = Instant.parse("2026-12-16T10:00:00Z");
        Instant t2 = Instant.parse("2026-12-16T10:01:00Z");
        Instant t3 = Instant.parse("2026-12-16T10:02:00Z");

        CommentRow firstUser = new CommentRow(
                10L, postId, 201L, "USER", null, null,
                "@知光 总结一下", "张三", null, t1);
        CommentRow secondUser = new CommentRow(
                11L, postId, 202L, "USER", null, null,
                "写得不错", "李四", null, t2);
        CommentRow agentReply = new CommentRow(
                12L, postId, 999999999L, "AGENT", 10L, "张三",
                "本帖核心内容是……", "知光 Agent", null, t3);

        when(commentMapper.listTopLevelByPostId(postId, 20, 0))
                .thenReturn(List.of(firstUser, secondUser));
        when(commentMapper.listRepliesByParentIds(postId, List.of(10L, 11L)))
                .thenReturn(List.of(agentReply));

        List<CommentResponse> result = commentService.listByPostId(postId, 1, 20);

        assertThat(result).hasSize(2);
        assertThat(result.get(0).id()).isEqualTo(10L);
        assertThat(result.get(0).replies()).hasSize(1);
        assertThat(result.get(0).replies().get(0).id()).isEqualTo(12L);
        assertThat(result.get(0).replies().get(0).authorType()).isEqualTo("AGENT");
        assertThat(result.get(0).replies().get(0).replyCommentId()).isEqualTo(10L);
        assertThat(result.get(0).replies().get(0).replyToNickname()).isEqualTo("张三");
        assertThat(result.get(1).replies()).isEmpty();
    }

    @Test
    void listByPostIdSkipsReplyQueryWhenNoTopLevelComments() {
        when(commentMapper.listTopLevelByPostId(2002L, 20, 0)).thenReturn(List.of());

        List<CommentResponse> result = commentService.listByPostId(2002L, 1, 20);

        assertThat(result).isEmpty();
        verify(commentMapper, never()).listRepliesByParentIds(2002L, List.of());
    }
}
