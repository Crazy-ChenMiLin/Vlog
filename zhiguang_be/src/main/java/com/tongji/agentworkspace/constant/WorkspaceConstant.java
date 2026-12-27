package com.tongji.agentworkspace.constant;

import java.time.Duration;

public final class WorkspaceConstant {
    public static final int MAX_TITLE_LENGTH = 120;
    public static final int MAX_PROMPT_LENGTH = 8_000;
    public static final int MAX_ANSWER_LENGTH = 12_000;
    public static final int MAX_TURNS = 100;
    public static final int MAX_PROJECTS_PER_OWNER = 100;
    public static final int MAX_TASKS_PER_PROJECT = 100;
    public static final int MAX_CONCURRENT_PROJECT_RUNS = 8;
    public static final int PROJECT_DB_TIMEOUT_SECONDS = 5;
    public static final int MAX_WORKER_HISTORY_TURNS = 20;
    public static final int MAX_WORKER_REQUEST_BYTES = 262_144;
    public static final int MAX_WORKER_RESPONSE_BYTES = 262_144;
    // Deliberately not deployment-configurable: retain a full minute for fenced commit.
    public static final Duration WORKER_TIMEOUT = Duration.ofSeconds(60);
    public static final Duration RUN_LEASE = WORKER_TIMEOUT.plusMinutes(1);

    private WorkspaceConstant() {
    }
}
