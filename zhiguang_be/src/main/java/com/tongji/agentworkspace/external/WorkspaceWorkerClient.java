package com.tongji.agentworkspace.external;

import java.util.List;

public interface WorkspaceWorkerClient {
    void requireAvailable();

    RunResponse run(RunRequest request);

    record RunRequest(String ownerId, String conversationId, List<RunMessage> messages) {
    }

    record RunMessage(String role, String content) {
    }

    record RunResponse(String content) {
    }
}
