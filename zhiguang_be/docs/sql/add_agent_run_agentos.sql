-- 知光 Agent 接入 AgentOS（需求 v5 §19）
--
-- 背景：原先 Agent Run 把请求转给 Pithagoras（一个 coding-agent 门户），
-- 语义错配（让写代码的 agent 当客服），且用户问题在落库时被丢弃 ——
-- AgentRunExecutor 只能发一句固定的「请阅读本帖」，无论用户问什么都一样。
--
-- 本次改动：
--   1) agent_run.question —— 保存用户真正问的问题（去掉 @知光 之后的内容）
--   2) agent_run.agentos_* —— 预留 AgentOS 的 run/session 标识，便于回查与多轮
--
-- 幂等：使用 information_schema 判断列是否存在，重复执行安全。

SET @col_exists := (
    SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'agent_run'
       AND COLUMN_NAME = 'question'
);
SET @sql := IF(@col_exists = 0,
    'ALTER TABLE agent_run ADD COLUMN question TEXT NULL COMMENT ''用户问题（已去除 @知光）'' AFTER actor_user_id',
    'SELECT 1');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
    SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'agent_run'
       AND COLUMN_NAME = 'agentos_run_id'
);
SET @sql := IF(@col_exists = 0,
    'ALTER TABLE agent_run ADD COLUMN agentos_run_id VARCHAR(64) NULL COMMENT ''AgentOS run_id，便于回查'' AFTER question',
    'SELECT 1');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @col_exists := (
    SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'agent_run'
       AND COLUMN_NAME = 'agentos_session_id'
);
SET @sql := IF(@col_exists = 0,
    'ALTER TABLE agent_run ADD COLUMN agentos_session_id VARCHAR(128) NULL COMMENT ''AgentOS session_id，用于同帖多轮'' AFTER agentos_run_id',
    'SELECT 1');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
