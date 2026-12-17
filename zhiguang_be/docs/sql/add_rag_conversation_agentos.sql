-- 右侧「小马知识库」对话框里的简历生成工作流挂起状态
--
-- 背景：简历 PDF 由 AgentOS 的 resume-builder workflow 生成。workflow 会在
-- 「补充关键事实」处暂停（HITL），用户必须在同一会话里回复事实/模板后，再由
-- 后端用 step_requirements 继续。暂停状态需要跨 HTTP 请求持久化，所以挂在
-- 会话上，而不是放在进程内存里（重启/多实例会丢）。
--
-- 幂等：使用 information_schema 判断列是否存在，重复执行安全。

SET @col_exists := (
    SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'rag_conversation'
       AND COLUMN_NAME = 'agentos_workflow_id'
);
SET @sql := IF(@col_exists = 0,
    'ALTER TABLE rag_conversation ADD COLUMN agentos_workflow_id VARCHAR(64) NULL COMMENT ''挂起的 AgentOS workflow id'' AFTER title',
    'SELECT 1');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
    SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'rag_conversation'
       AND COLUMN_NAME = 'agentos_run_id'
);
SET @sql := IF(@col_exists = 0,
    'ALTER TABLE rag_conversation ADD COLUMN agentos_run_id VARCHAR(64) NULL COMMENT ''挂起的 AgentOS workflow run_id'' AFTER agentos_workflow_id',
    'SELECT 1');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
    SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'rag_conversation'
       AND COLUMN_NAME = 'agentos_session_id'
);
SET @sql := IF(@col_exists = 0,
    'ALTER TABLE rag_conversation ADD COLUMN agentos_session_id VARCHAR(128) NULL COMMENT ''挂起的 AgentOS workflow session_id'' AFTER agentos_run_id',
    'SELECT 1');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
