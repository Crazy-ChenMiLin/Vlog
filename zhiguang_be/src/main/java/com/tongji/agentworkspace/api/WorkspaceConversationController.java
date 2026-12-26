package com.tongji.agentworkspace.api;

import com.tongji.agentworkspace.api.dto.AdminConversationPageResponse;
import com.tongji.agentworkspace.api.dto.ConversationCreateRequest;
import com.tongji.agentworkspace.api.dto.ConversationDetailResponse;
import com.tongji.agentworkspace.api.dto.ConversationSummaryResponse;
import com.tongji.agentworkspace.api.dto.MessageCreateRequest;
import com.tongji.agentworkspace.service.WorkspaceConversationService;
import com.tongji.auth.tokenservice.JwtService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Positive;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;

@RestController
@RequestMapping("/api/v1/agent-workspace")
@Tag(name = "智能工作台 · 会话", description = "管理个人智能工作台会话与管理员只读审计查询")
@RequiredArgsConstructor
public class WorkspaceConversationController {
    private final WorkspaceConversationService conversations;
    private final JwtService jwtService;

    @Operation(summary = "列出个人会话", description = "需访问令牌；仅返回当前用户会话，按最近更新排序。")
    @GetMapping("/conversations")
    public List<ConversationSummaryResponse> list(@AuthenticationPrincipal Jwt jwt) {
        return conversations.listOwned(getActorId(jwt));
    }

    @Operation(summary = "创建个人会话", description = "需访问令牌；创建空会话，不调用工作进程。")
    @PostMapping("/conversations")
    @ResponseStatus(HttpStatus.CREATED)
    public ConversationSummaryResponse create(@AuthenticationPrincipal Jwt jwt,
                                               @Valid @RequestBody ConversationCreateRequest request) {
        return conversations.create(getActorId(jwt), request.title());
    }

    @Operation(summary = "查询个人会话", description = "需访问令牌；他人的会话与不存在的会话均返回 404。")
    @GetMapping("/conversations/{id}")
    public ConversationDetailResponse get(@AuthenticationPrincipal Jwt jwt, @PathVariable("id") String id) {
        return conversations.getOwned(getActorId(jwt), id);
    }

    @Operation(summary = "发消息并等待回复", description = "需访问令牌及会话所有权；同会话一次只处理一条消息，成功后同时保存提问与回复。")
    @PostMapping("/conversations/{id}/messages")
    public ConversationDetailResponse addMessage(@AuthenticationPrincipal Jwt jwt, @PathVariable("id") String id,
                                                  @Valid @RequestBody MessageCreateRequest request) {
        return conversations.addMessage(getActorId(jwt), id, request.content());
    }

    @Operation(summary = "分页查询工作台会话", description = "仅管理员可访问并记录审计；页码从 1 开始，可按用户 ID 筛选。")
    @GetMapping("/admin/conversations")
    public AdminConversationPageResponse listForAdmin(
            @AuthenticationPrincipal Jwt jwt,
            @RequestParam(value = "ownerId", required = false) @Positive Long ownerId,
            @RequestParam(value = "page", defaultValue = "1") @Positive int page,
            @RequestParam(value = "size", defaultValue = "20") @Positive @Max(100) int size) {
        return conversations.listForAdmin(getActorId(jwt), ownerId, page, size);
    }

    @Operation(summary = "查询工作台会话详情", description = "仅管理员可跨用户只读访问并记录审计。")
    @GetMapping("/admin/conversations/{id}")
    public ConversationDetailResponse getForAdmin(@AuthenticationPrincipal Jwt jwt, @PathVariable("id") String id) {
        return conversations.getForAdmin(getActorId(jwt), id);
    }

    private long getActorId(Jwt jwt) {
        if (jwt != null && "access".equals(jwtService.extractTokenType(jwt))) {
            try {
                long actorId = jwtService.extractUserId(jwt);
                if (actorId > 0) {
                    return actorId;
                }
            } catch (IllegalArgumentException ignored) {
                // Malformed identity claims are not authenticated workspace actors.
            }
        }
        throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请先登录");
    }
}
