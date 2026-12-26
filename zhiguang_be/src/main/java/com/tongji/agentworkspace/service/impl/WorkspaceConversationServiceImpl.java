package com.tongji.agentworkspace.service.impl;

import com.tongji.admin.service.AdminAccessService;
import com.tongji.agentworkspace.api.dto.AdminConversationPageResponse;
import com.tongji.agentworkspace.api.dto.ConversationDetailResponse;
import com.tongji.agentworkspace.api.dto.ConversationSummaryResponse;
import com.tongji.agentworkspace.api.dto.MessageResponse;
import com.tongji.agentworkspace.external.WorkspaceWorkerClient;
import com.tongji.agentworkspace.external.WorkspaceWorkerClient.RunMessage;
import com.tongji.agentworkspace.external.WorkspaceWorkerClient.RunRequest;
import com.tongji.agentworkspace.mapper.WorkspaceConversationMapper;
import com.tongji.agentworkspace.model.WorkspaceConversation;
import com.tongji.agentworkspace.service.WorkspaceConversationService;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static com.tongji.agentworkspace.constant.WorkspaceConstant.MAX_ANSWER_LENGTH;
import static com.tongji.agentworkspace.constant.WorkspaceConstant.MAX_TURNS;
import static com.tongji.agentworkspace.constant.WorkspaceConstant.MAX_WORKER_HISTORY_TURNS;
import static com.tongji.agentworkspace.constant.WorkspaceConstant.RUN_LEASE;

@Slf4j
@Service
public class WorkspaceConversationServiceImpl implements WorkspaceConversationService {
    private final WorkspaceConversationMapper mapper;
    private final WorkspaceWorkerClient worker;
    private final AdminAccessService adminAccess;
    private final TransactionTemplate write;
    private final TransactionTemplate read;

    public WorkspaceConversationServiceImpl(WorkspaceConversationMapper mapper, WorkspaceWorkerClient worker,
                                            AdminAccessService adminAccess, PlatformTransactionManager transactionManager) {
        this.mapper = mapper;
        this.worker = worker;
        this.adminAccess = adminAccess;
        write = new TransactionTemplate(transactionManager);
        write.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        read = new TransactionTemplate(transactionManager);
        read.setReadOnly(true);
        read.setIsolationLevel(TransactionDefinition.ISOLATION_REPEATABLE_READ);
    }

    @Override
    public List<ConversationSummaryResponse> listOwned(long ownerId) {
        return mapper.listOwned(ownerId).stream().map(WorkspaceConversationServiceImpl::toSummary).toList();
    }

    @Override
    public ConversationSummaryResponse create(long ownerId, String title) {
        return write.execute(status -> {
            String id = UUID.randomUUID().toString();
            mapper.insertConversation(id, ownerId, title.strip());
            return toSummary(requireOwned(ownerId, id));
        });
    }

    @Override
    public ConversationDetailResponse getOwned(long ownerId, String id) {
        return read.execute(status -> toDetail(requireOwned(ownerId, id)));
    }

    @Override
    public ConversationDetailResponse addMessage(long ownerId, String id, String content) {
        WorkspaceConversation owned = requireOwned(ownerId, id);
        worker.requireAvailable();
        String token = UUID.randomUUID().toString();

        RunRequest request = write.execute(status -> {
            if (mapper.claimRun(owned.id(), owned.ownerId(), token, RUN_LEASE.toMillis()) != 1) {
                requireOwned(ownerId, id);
                throw new ResponseStatusException(HttpStatus.CONFLICT, "该会话正在处理上一条消息");
            }
            if (mapper.hasMessageAtOffset(owned.id(), owned.ownerId(), MAX_TURNS * 2 - 1)) {
                // Rolling back also clears this request's lease claim.
                throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "会话已达消息上限，请新建会话");
            }
            var recent = mapper.listRecentMessages(owned.id(), owned.ownerId(), MAX_WORKER_HISTORY_TURNS * 2);
            List<RunMessage> messages = new ArrayList<>(recent.size() + 1);
            // SQL returns descending ids; walk backward without mutating the mapper's list.
            for (var cursor = recent.listIterator(recent.size()); cursor.hasPrevious();) {
                var message = cursor.previous();
                messages.add(new RunMessage(message.role(), message.content()));
            }
            messages.add(new RunMessage("user", content));
            return new RunRequest(Long.toString(owned.ownerId()), owned.id(), List.copyOf(messages));
        });

        boolean committed = false;
        try {
            var reply = worker.run(request);
            if (reply == null || reply.content() == null || reply.content().isBlank()
                    || reply.content().length() > MAX_ANSWER_LENGTH) {
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "工作台暂不可用，请稍后重试");
            }
            ConversationDetailResponse result = write.execute(status -> {
                // Fencing happens before any message insert and locks the row until the paired insert commits.
                if (mapper.finishRun(owned.id(), owned.ownerId(), token) != 1) {
                    requireOwned(ownerId, id);
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "本次处理已过期，请刷新会话后重试");
                }
                WorkspaceConversation finished = requireOwned(ownerId, id);
                mapper.insertTurn(finished.id(), content, reply.content(), finished.updatedAtMs());
                return toDetail(finished);
            });
            committed = true;
            return result;
        } finally {
            if (!committed) {
                try {
                    write.executeWithoutResult(status -> mapper.releaseRun(owned.id(), owned.ownerId(), token));
                } catch (RuntimeException ex) {
                    // Do not mask the original failure. The persisted lease will expire on its own.
                    log.warn("agent_workspace_lease_release_failed owner_id={} conversation_id={}", owned.ownerId(), owned.id());
                }
            }
        }
    }

    @Override
    public AdminConversationPageResponse listForAdmin(long actorId, Long ownerId, int page, int size) {
        adminAccess.requireAdmin(actorId);
        if (page < 1 || size < 1 || size > 100) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "分页参数无效");
        }
        AdminConversationPageResponse result = read.execute(status -> {
            long total = mapper.countForAdmin(ownerId);
            long lastPage = total == 0 ? 1 : (total - 1) / size + 1;
            int effectivePage = (int) Math.min(page, lastPage);
            var items = mapper.listForAdmin(ownerId, (long) (effectivePage - 1) * size, size).stream()
                    .map(row -> new AdminConversationPageResponse.ItemResponse(row.id(), row.title(),
                            Instant.ofEpochMilli(row.updatedAtMs()), Long.toString(row.ownerId())))
                    .toList();
            return new AdminConversationPageResponse(items, total, effectivePage, size);
        });
        log.info("agent_workspace_admin_list actor_id={} owner_filter_id={} conversation_ids={}", actorId, ownerId,
                result.items().stream().map(AdminConversationPageResponse.ItemResponse::id).toList());
        return result;
    }

    @Override
    public ConversationDetailResponse getForAdmin(long actorId, String id) {
        adminAccess.requireAdmin(actorId);
        record AuditedDetail(long ownerId, ConversationDetailResponse detail) {}
        AuditedDetail result = read.execute(status -> {
            var conversation = mapper.getByIdForAdmin(id);
            if (conversation == null) {
                throw notFound();
            }
            return new AuditedDetail(conversation.ownerId(), toDetail(conversation));
        });
        log.info("agent_workspace_admin_detail actor_id={} owner_id={} conversation_id={}", actorId,
                result.ownerId(), result.detail().id());
        return result.detail();
    }

    private WorkspaceConversation requireOwned(long ownerId, String id) {
        var conversation = mapper.getOwned(id, ownerId);
        if (conversation == null) {
            throw notFound();
        }
        return conversation;
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "会话不存在");
    }

    private static ConversationSummaryResponse toSummary(WorkspaceConversation conversation) {
        return new ConversationSummaryResponse(conversation.id(), conversation.title(),
                Instant.ofEpochMilli(conversation.updatedAtMs()));
    }

    private ConversationDetailResponse toDetail(WorkspaceConversation conversation) {
        var messages = mapper.listMessages(conversation.id(), conversation.ownerId()).stream()
                .map(row -> new MessageResponse(Long.toString(row.id()), row.role(), row.content(),
                        Instant.ofEpochMilli(row.createdAtMs())))
                .toList();
        return new ConversationDetailResponse(conversation.id(), conversation.title(),
                Instant.ofEpochMilli(conversation.updatedAtMs()), messages, conversation.running());
    }
}
