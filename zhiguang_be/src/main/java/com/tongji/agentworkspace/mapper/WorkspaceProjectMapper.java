package com.tongji.agentworkspace.mapper;

import com.tongji.agentworkspace.model.WorkspaceGeneratedKey;
import com.tongji.agentworkspace.model.WorkspaceProject;
import com.tongji.agentworkspace.model.WorkspaceProjectFile;
import com.tongji.agentworkspace.model.WorkspaceProjectTask;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.util.List;

@Mapper
public interface WorkspaceProjectMapper {
    String NOW_MS = WorkspaceConversationMapper.NOW_MS;
    String COLUMNS = "row_id, id, owner_id, title, updated_at_ms";
    String OWNER_SCOPE = "p.id = #{projectId} AND p.owner_id = #{ownerId}";

    @Select("SELECT id FROM users WHERE id = #{ownerId} FOR UPDATE")
    Long lockOwner(@Param("ownerId") long ownerId);

    @Select("SELECT COUNT(*) FROM agent_workspace_project WHERE owner_id = #{ownerId}")
    long countOwned(@Param("ownerId") long ownerId);

    @Select("SELECT " + COLUMNS + " FROM agent_workspace_project WHERE owner_id = #{ownerId} "
            + "ORDER BY updated_at_ms DESC, id DESC")
    List<WorkspaceProject> listOwned(@Param("ownerId") long ownerId);

    @Options(useGeneratedKeys = true, keyProperty = "key.value", keyColumn = "row_id")
    @Insert("INSERT INTO agent_workspace_project (owner_id, title, updated_at_ms) "
            + "VALUES (#{ownerId}, #{title}, " + NOW_MS + ")")
    void insertProject(@Param("ownerId") long ownerId, @Param("title") String title,
                       @Param("key") WorkspaceGeneratedKey key);

    @Select("SELECT " + COLUMNS + " FROM agent_workspace_project WHERE row_id = #{rowId} AND owner_id = #{ownerId}")
    WorkspaceProject getCreated(@Param("rowId") long rowId, @Param("ownerId") long ownerId);

    @Select("SELECT " + COLUMNS + " FROM agent_workspace_project p WHERE " + OWNER_SCOPE)
    WorkspaceProject getOwned(@Param("projectId") String projectId, @Param("ownerId") long ownerId);

    @Select("SELECT row_id FROM agent_workspace_project p WHERE " + OWNER_SCOPE + " FOR UPDATE")
    Long lockOwned(@Param("projectId") String projectId, @Param("ownerId") long ownerId);

    @Select("SELECT " + COLUMNS + " FROM agent_workspace_project WHERE id = #{projectId}")
    WorkspaceProject getForAdmin(@Param("projectId") String projectId);

    @Select("<script>SELECT COUNT(*) FROM agent_workspace_project "
            + "<where><if test='ownerId != null'>owner_id = #{ownerId}</if></where></script>")
    long countForAdmin(@Param("ownerId") Long ownerId);

    @Select("<script>SELECT " + COLUMNS + " FROM agent_workspace_project "
            + "<where><if test='ownerId != null'>owner_id = #{ownerId}</if></where> "
            + "ORDER BY updated_at_ms DESC, id DESC LIMIT #{size} OFFSET #{offset}</script>")
    List<WorkspaceProject> listForAdmin(@Param("ownerId") Long ownerId, @Param("offset") long offset,
                                       @Param("size") int size);

    @Select("SELECT t.id, t.instruction, CASE WHEN t.status = 'RUNNING' AND t.expires_at_ms <= " + NOW_MS
            + " THEN 'FAILED' ELSE t.status END AS status, t.created_at_ms, f.id AS file_id "
            + "FROM agent_workspace_project_task t JOIN agent_workspace_project p ON p.row_id = t.project_row_id "
            + "LEFT JOIN agent_workspace_project_file f ON f.project_row_id = t.project_row_id AND f.id = t.id "
            + "WHERE " + OWNER_SCOPE + " ORDER BY t.id")
    List<WorkspaceProjectTask> listTasks(@Param("projectId") String projectId, @Param("ownerId") long ownerId);

    @Select("SELECT f.id, f.name, NULL AS content, f.created_at_ms FROM agent_workspace_project_file f "
            + "JOIN agent_workspace_project p ON p.row_id = f.project_row_id WHERE " + OWNER_SCOPE + " ORDER BY f.id")
    List<WorkspaceProjectFile> listFiles(@Param("projectId") String projectId, @Param("ownerId") long ownerId);

    @Select("SELECT f.id, f.name, f.content, f.created_at_ms FROM agent_workspace_project_file f "
            + "JOIN agent_workspace_project p ON p.row_id = f.project_row_id WHERE " + OWNER_SCOPE + " AND f.id = #{fileId}")
    WorkspaceProjectFile getFile(@Param("projectId") String projectId, @Param("ownerId") long ownerId,
                                 @Param("fileId") long fileId);

    // All task writes below require the caller to hold the same project's owned row lock.
    @Update("UPDATE agent_workspace_project_task SET status = 'FAILED' WHERE project_row_id = #{rowId} "
            + "AND status = 'RUNNING' AND expires_at_ms <= " + NOW_MS)
    void failExpired(@Param("rowId") long rowId);

    @Select("SELECT EXISTS (SELECT 1 FROM agent_workspace_project_task WHERE project_row_id = #{rowId} "
            + "AND status = 'RUNNING' AND expires_at_ms > " + NOW_MS + ")")
    boolean hasActiveTask(@Param("rowId") long rowId);

    @Select("SELECT COUNT(*) FROM agent_workspace_project_task WHERE project_row_id = #{rowId}")
    long countTasks(@Param("rowId") long rowId);

    @Options(useGeneratedKeys = true, keyProperty = "key.value", keyColumn = "id")
    @Insert("INSERT INTO agent_workspace_project_task (project_row_id, instruction, status, created_at_ms, expires_at_ms) "
            + "VALUES (#{rowId}, #{instruction}, 'RUNNING', " + NOW_MS + ", " + NOW_MS + " + #{leaseMs})")
    void insertTask(@Param("rowId") long rowId, @Param("instruction") String instruction,
                    @Param("leaseMs") long leaseMs, @Param("key") WorkspaceGeneratedKey key);

    @Update("UPDATE agent_workspace_project_task SET status = 'SUCCEEDED' WHERE project_row_id = #{rowId} "
            + "AND id = #{taskId} AND status = 'RUNNING' AND expires_at_ms > " + NOW_MS)
    int succeedTask(@Param("rowId") long rowId, @Param("taskId") long taskId);

    @Update("UPDATE agent_workspace_project_task SET status = 'FAILED' WHERE project_row_id = #{rowId} "
            + "AND id = #{taskId} AND status = 'RUNNING'")
    int failTask(@Param("rowId") long rowId, @Param("taskId") long taskId);

    @Insert("INSERT INTO agent_workspace_project_file (id, project_row_id, name, content, created_at_ms) "
            + "SELECT id, project_row_id, #{name}, #{content}, " + NOW_MS + " FROM agent_workspace_project_task "
            + "WHERE project_row_id = #{rowId} AND id = #{taskId} AND status = 'SUCCEEDED'")
    int insertFile(@Param("rowId") long rowId, @Param("taskId") long taskId, @Param("name") String name,
                   @Param("content") String content);

    @Update("UPDATE agent_workspace_project SET updated_at_ms = GREATEST(updated_at_ms, " + NOW_MS + ") "
            + "WHERE row_id = #{rowId}")
    void touch(@Param("rowId") long rowId);
}
