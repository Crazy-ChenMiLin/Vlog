package com.tongji.comment.mapper;

import com.tongji.comment.model.Comment;
import com.tongji.comment.model.CommentRow;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface CommentMapper {
    void insert(Comment comment);

    List<CommentRow> listTopLevelByPostId(@Param("postId") long postId,
                                          @Param("limit") int limit,
                                          @Param("offset") int offset);

    List<CommentRow> listRepliesByParentIds(@Param("postId") long postId,
                                            @Param("parentIds") List<Long> parentIds);
}
