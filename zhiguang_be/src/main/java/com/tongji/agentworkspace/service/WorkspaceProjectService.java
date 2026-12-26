package com.tongji.agentworkspace.service;

import com.tongji.agentworkspace.api.dto.AdminProjectPageResponse;
import com.tongji.agentworkspace.api.dto.ProjectDetailResponse;
import com.tongji.agentworkspace.api.dto.ProjectFileResponse;
import com.tongji.agentworkspace.api.dto.ProjectSummaryResponse;

import java.util.List;

public interface WorkspaceProjectService {
    List<ProjectSummaryResponse> listOwned(long ownerId);

    ProjectSummaryResponse create(long ownerId, String title);

    ProjectDetailResponse getOwned(long ownerId, String projectId);

    ProjectDetailResponse createTask(long ownerId, String projectId, String instruction);

    ProjectFileResponse getOwnedFile(long ownerId, String projectId, String fileId);

    AdminProjectPageResponse listForAdmin(long actorId, Long ownerId, int page, int size);

    ProjectDetailResponse getForAdmin(long actorId, String projectId);

    ProjectFileResponse getFileForAdmin(long actorId, String projectId, String fileId);
}
