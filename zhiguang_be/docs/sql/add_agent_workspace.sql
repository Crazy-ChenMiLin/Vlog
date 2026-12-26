-- MySQL 8.0; apply after schema.sql. Safe to run again.
CREATE TABLE IF NOT EXISTS agent_workspace_conversation (
    id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    owner_id BIGINT UNSIGNED NOT NULL,
    title VARCHAR(120) NOT NULL,
    updated_at_ms BIGINT NOT NULL,
    run_token CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
    run_expires_at_ms BIGINT NULL,
    PRIMARY KEY (id),
    KEY idx_aw_owner_updated (owner_id, updated_at_ms DESC, id DESC),
    KEY idx_aw_updated (updated_at_ms DESC, id DESC),
    CONSTRAINT fk_aw_owner FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS agent_workspace_message (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    conversation_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    role ENUM('user', 'assistant') NOT NULL,
    content MEDIUMTEXT NOT NULL,
    created_at_ms BIGINT NOT NULL,
    PRIMARY KEY (id),
    KEY idx_aw_message_order (conversation_id, id),
    CONSTRAINT fk_aw_conversation FOREIGN KEY (conversation_id)
        REFERENCES agent_workspace_conversation (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
