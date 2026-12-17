package com.tongji.llm.memoryService.mapper;

import com.tongji.llm.memoryService.model.RagConversation;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface RagConversationMapper {
    int insert(@Param("id") Long id,
               @Param("userId") Long userId,
               @Param("scope") String scope,
               @Param("postId") Long postId,
               @Param("title") String title);

    RagConversation findById(@Param("id") Long id);

    int touch(@Param("id") Long id, @Param("userId") Long userId);

    int bindAgentosWorkflow(@Param("id") Long id,
                            @Param("userId") Long userId,
                            @Param("workflowId") String workflowId,
                            @Param("runId") String runId,
                            @Param("sessionId") String sessionId);

    int clearAgentosWorkflow(@Param("id") Long id, @Param("userId") Long userId);
}
