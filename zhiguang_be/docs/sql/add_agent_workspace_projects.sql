-- MySQL 8.0.13+; apply after schema.sql, before enabling agent-workspace.projects.enabled.
-- Additive and repeatable. The conversation tables and their history are not changed.
CREATE TABLE IF NOT EXISTS agent_workspace_project (
    row_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()),
    owner_id BIGINT UNSIGNED NOT NULL,
    title VARCHAR(120) NOT NULL,
    updated_at_ms BIGINT NOT NULL,
    PRIMARY KEY (row_id),
    UNIQUE KEY uq_aw_project_uuid (id),
    KEY idx_aw_project_owner_updated (owner_id, updated_at_ms DESC, id DESC),
    KEY idx_aw_project_updated (updated_at_ms DESC, id DESC),
    CONSTRAINT fk_aw_project_owner FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS agent_workspace_project_task (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    project_row_id BIGINT UNSIGNED NOT NULL,
    instruction MEDIUMTEXT NOT NULL,
    status ENUM('RUNNING', 'SUCCEEDED', 'FAILED') NOT NULL,
    created_at_ms BIGINT NOT NULL,
    expires_at_ms BIGINT NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_aw_project_task (project_row_id, id),
    CONSTRAINT fk_aw_task_project FOREIGN KEY (project_row_id)
        REFERENCES agent_workspace_project (row_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS agent_workspace_project_file (
    id BIGINT UNSIGNED NOT NULL,
    project_row_id BIGINT UNSIGNED NOT NULL,
    name VARCHAR(80) NOT NULL,
    content MEDIUMTEXT NOT NULL,
    created_at_ms BIGINT NOT NULL,
    PRIMARY KEY (id),
    KEY idx_aw_file_project (project_row_id, id),
    -- One artifact per task; the composite FK prevents attachment to another project.
    CONSTRAINT fk_aw_file_task FOREIGN KEY (project_row_id, id)
        REFERENCES agent_workspace_project_task (project_row_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
