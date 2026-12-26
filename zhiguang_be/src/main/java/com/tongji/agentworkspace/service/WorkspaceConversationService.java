package com.tongji.agentworkspace.service;

import com.tongji.agentworkspace.api.dto.AdminConversationPageResponse;
import com.tongji.agentworkspace.api.dto.ConversationDetailResponse;
import com.tongji.agentworkspace.api.dto.ConversationSummaryResponse;

import java.util.List;

public interface WorkspaceConversationService {
    List<ConversationSummaryResponse> listOwned(long ownerId);

    ConversationSummaryResponse create(long ownerId, String title);

    ConversationDetailResponse getOwned(long ownerId, String id);

    ConversationDetailResponse addMessage(long ownerId, String id, String content);

    AdminConversationPageResponse listForAdmin(long actorId, Long ownerId, int page, int size);

    ConversationDetailResponse getForAdmin(long actorId, String id);
}
