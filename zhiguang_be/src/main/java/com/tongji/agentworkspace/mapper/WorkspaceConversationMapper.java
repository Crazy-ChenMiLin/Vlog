package com.tongji.agentworkspace.mapper;

import com.tongji.agentworkspace.model.WorkspaceConversation;
import com.tongji.agentworkspace.model.WorkspaceMessage;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.util.List;

@Mapper
public interface WorkspaceConversationMapper {
    String NOW_MS = "CAST(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3)) * 1000 AS SIGNED)";
    String COLUMNS = "id, owner_id, title, updated_at_ms, COALESCE(run_expires_at_ms > " + NOW_MS + ", 0) AS running";

    @Insert("INSERT INTO agent_workspace_conversation (id, owner_id, title, updated_at_ms) "
            + "VALUES (#{id}, #{ownerId}, #{title}, " + NOW_MS + ")")
    void insertConversation(@Param("id") String id, @Param("ownerId") long ownerId, @Param("title") String title);

    @Select("SELECT " + COLUMNS + " FROM agent_workspace_conversation "
            + "WHERE owner_id = #{ownerId} ORDER BY updated_at_ms DESC, id DESC")
    List<WorkspaceConversation> listOwned(@Param("ownerId") long ownerId);

    @Select("SELECT " + COLUMNS + " FROM agent_workspace_conversation WHERE id = #{id} AND owner_id = #{ownerId}")
    WorkspaceConversation getOwned(@Param("id") String id, @Param("ownerId") long ownerId);

    @Select("SELECT " + COLUMNS + " FROM agent_workspace_conversation WHERE id = #{id}")
    WorkspaceConversation getByIdForAdmin(@Param("id") String id);

    @Select("<script>SELECT " + COLUMNS + " FROM agent_workspace_conversation "
            + "<where><if test='ownerId != null'>owner_id = #{ownerId}</if></where> "
            + "ORDER BY updated_at_ms DESC, id DESC LIMIT #{size} OFFSET #{offset}</script>")
    List<WorkspaceConversation> listForAdmin(@Param("ownerId") Long ownerId, @Param("offset") long offset,
                                             @Param("size") int size);

    @Select("<script>SELECT COUNT(*) FROM agent_workspace_conversation "
            + "<where><if test='ownerId != null'>owner_id = #{ownerId}</if></where></script>")
    long countForAdmin(@Param("ownerId") Long ownerId);

    @Select("""
            SELECT m.id, m.role, m.content, m.created_at_ms
              FROM agent_workspace_message m JOIN agent_workspace_conversation c ON c.id = m.conversation_id
             WHERE c.id = #{id} AND c.owner_id = #{ownerId} ORDER BY m.id
            """)
    List<WorkspaceMessage> listMessages(@Param("id") String id, @Param("ownerId") long ownerId);

    // The migration defines AUTO_INCREMENT id and idx_aw_message_order (conversation_id, id).
    // Both probes use that same message order; only the recent window fetches content.
    @Select("SELECT EXISTS (SELECT 1 FROM agent_workspace_message m "
            + "JOIN agent_workspace_conversation c ON c.id = m.conversation_id "
            + "WHERE c.id = #{id} AND c.owner_id = #{ownerId} ORDER BY m.id LIMIT 1 OFFSET #{offset})")
    boolean hasMessageAtOffset(@Param("id") String id, @Param("ownerId") long ownerId, @Param("offset") int offset);

    @Select("SELECT m.id, m.role, m.content, m.created_at_ms FROM agent_workspace_message m "
            + "JOIN agent_workspace_conversation c ON c.id = m.conversation_id "
            + "WHERE c.id = #{id} AND c.owner_id = #{ownerId} ORDER BY m.id DESC LIMIT #{limit}")
    List<WorkspaceMessage> listRecentMessages(@Param("id") String id, @Param("ownerId") long ownerId,
                                              @Param("limit") int limit);

    @Update("UPDATE agent_workspace_conversation SET run_token = #{token}, run_expires_at_ms = " + NOW_MS
            + " + #{leaseMs} WHERE id = #{id} AND owner_id = #{ownerId} "
            + "AND (run_expires_at_ms IS NULL OR run_expires_at_ms <= " + NOW_MS + ")")
    int claimRun(@Param("id") String id, @Param("ownerId") long ownerId, @Param("token") String token,
                 @Param("leaseMs") long leaseMs);

    @Update("UPDATE agent_workspace_conversation SET run_token = NULL, run_expires_at_ms = NULL, updated_at_ms = "
            + "GREATEST(updated_at_ms, " + NOW_MS + ") WHERE id = #{id} AND owner_id = #{ownerId} "
            + "AND run_token = #{token} AND run_expires_at_ms > " + NOW_MS)
    int finishRun(@Param("id") String id, @Param("ownerId") long ownerId, @Param("token") String token);

    @Insert("""
            INSERT INTO agent_workspace_message (conversation_id, role, content, created_at_ms)
            VALUES (#{id}, 'user', #{prompt}, #{createdAtMs}), (#{id}, 'assistant', #{answer}, #{createdAtMs})
            """)
    void insertTurn(@Param("id") String id, @Param("prompt") String prompt, @Param("answer") String answer,
                    @Param("createdAtMs") long createdAtMs);

    @Update("UPDATE agent_workspace_conversation SET run_token = NULL, run_expires_at_ms = NULL "
            + "WHERE id = #{id} AND owner_id = #{ownerId} AND run_token = #{token}")
    int releaseRun(@Param("id") String id, @Param("ownerId") long ownerId, @Param("token") String token);
}
