package com.tongji.agent.internal;

import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

/**
 * Internal read-only API for the Agent runtime.
 *
 * <p>Guarded by {@link com.tongji.auth.config.AgentInternalTokenAuthenticationFilter}
 * using {@code X-Agent-Internal-Token}. Not exposed to the browser: per v5 §16.1
 * Java is the only trusted caller of the Pi side, and this endpoint is what the
 * Pi {@code get_post} tool calls back into.</p>
 */
@RestController
@RequestMapping("/api/internal/agent")
@RequiredArgsConstructor
@Tag(name = "内部 · Agent 帖子读取", description = "Agent 运行时按 ID 读取知文详情与正文的内部只读接口")
public class AgentInternalPostController {

    private final AgentPostLookupService agentPostLookupService;

    @Operation(summary = "读取知文详情", description = "需 X-Agent-Internal-Token 内部令牌；付费知文仅返回简介，帖子不存在返回 400。")
    @GetMapping("/posts/{id}")
    public ResponseEntity<AgentPostView> getPost(@PathVariable("id") long id) {
        return ResponseEntity.ok(agentPostLookupService.getForAgent(id));
    }
}
