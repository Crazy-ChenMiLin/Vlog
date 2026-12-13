package com.tongji.knowpost.api;

import com.tongji.auth.tokenservice.JwtService;
import com.tongji.knowpost.pojo.request.RagChatStreamRequest;
import com.tongji.limit.AiRateLimiter;
import com.tongji.llm.DTO.RagRetrievalDebugDTO;
import com.tongji.llm.debugservice.RagDebugService;
import com.tongji.llm.searchService.RagIndexService;
import com.tongji.llm.chat.RagQueryService;
import com.tongji.payment.VibePayService;
import com.tongji.market.MarketReadPolicy;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.codec.ServerSentEvent;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import reactor.core.publisher.Flux;

import java.util.function.LongFunction;

@RestController
@RequestMapping("/api/v1/knowposts")
@Validated
@RequiredArgsConstructor
@Tag(name = "知文 · RAG 问答", description = "知文检索增强问答、检索调试与向量索引重建接口")
public class KnowPostRagController {

    private final RagIndexService indexService;
    private final RagQueryService ragQueryService;
    private final RagDebugService ragDebugService;
    private final JwtService jwtService;
    private final AiRateLimiter rateLimiter;
    private final VibePayService vibePayService;
    private final MarketReadPolicy marketReadPolicy;

    /**
     * 单篇知文 RAG 问答，保持默认 SSE message 以兼容现有前端。
     */
    @Operation(summary = "单篇知文问答流", description = "需登录且具备 VIP 权限，付费知文需已购买；以 SSE 流式返回。")
    @GetMapping(value = "/{id}/qa/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public ResponseEntity<Flux<String>> qaStream(
            @PathVariable("id") @Positive long id,
            @RequestParam("question") @NotBlank @Size(max = 500) String question,
            @RequestParam(value = "topK", defaultValue = "5") @Min(1) @Max(20) int topK,
            @RequestParam(value = "evalRunId", required = false) @Size(max = 80) String evalRunId,
            @AuthenticationPrincipal Jwt jwt) {
        return streamForVip(jwt, id, buyerId -> ragQueryService.streamPostAnswerFlux(id, question.trim(), topK, evalRunId));
    }

    /**
     * 全知识库 RAG 问答，不限制具体知文。
     */
    @Operation(summary = "全库问答流", description = "需登录且具备 VIP 权限；不限定具体知文，以 SSE 流式返回。")
    @GetMapping(value = "/qa/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public ResponseEntity<Flux<String>> globalQaStream(
            @RequestParam("question") @NotBlank @Size(max = 500) String question,
            @RequestParam(value = "topK", defaultValue = "5") @Min(1) @Max(20) int topK,
            @RequestParam(value = "evalRunId", required = false) @Size(max = 80) String evalRunId,
            @AuthenticationPrincipal Jwt jwt) {
        return streamForVip(jwt, null, buyerId -> ragQueryService.streamGlobalAnswerFlux(question.trim(), topK, evalRunId, buyerId));
    }

    @Operation(summary = "多轮对话问答流", description = "需登录且具备 VIP 权限；经限流后以 SSE 返回，触发限流时推送 error 事件。")
    @PostMapping(value = "/qa/chat/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public ResponseEntity<Flux<ServerSentEvent<String>>> chatStream(
            @Valid @RequestBody RagChatStreamRequest request,
            @AuthenticationPrincipal Jwt jwt) {
        return streamForVip(jwt, request.postId(), userId -> startChat(request, userId));
    }

    private <T> ResponseEntity<Flux<T>> streamForVip(Jwt jwt, Long postId, LongFunction<Flux<T>> startStream) {
        if (jwt == null || !"access".equals(jwt.getClaimAsString("token_type"))) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        long userId = jwtService.extractUserId(jwt);
        if (postId != null && !marketReadPolicy.canReadPaid(postId, userId)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }
        try {
            if (!vibePayService.hasVipAccess(userId)) {
                return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
            }
        } catch (ResponseStatusException exception) {
            return ResponseEntity.status(exception.getStatusCode()).build();
        }
        // SSE 必须显式关闭反向代理缓冲，否则 Nginx/OpenResty 会攒满再一次性下发，
        // 前端看到的就是「卡很久 → 突然蹦出一大段」。
        return ResponseEntity.ok()
                .contentType(MediaType.TEXT_EVENT_STREAM)
                .header("X-Accel-Buffering", "no")
                .header("Cache-Control", "no-cache, no-transform")
                .body(startStream.apply(userId));
    }

    private Flux<ServerSentEvent<String>> startChat(RagChatStreamRequest request, long userId) {
        // 三道闸门：全局令牌桶 → 信号量 → 每用户滑动窗口，任一失败 → emit SSE error 事件
        // 不抛 ResponseStatusException 走 GlobalExceptionHandler，否则 text/event-stream 媒体类型不匹配
        // 会抛 HttpMediaTypeNotAcceptableException（前端 EventSource 显示"暂时不可用"）
        String reject = rateLimiter.tryAcquire(userId);
        if (reject != null) {
            return Flux.just(ServerSentEvent.<String>builder()
                    .event("error")
                    .data("{\"code\":\"" + HttpStatus.TOO_MANY_REQUESTS.value()
                            + "\",\"message\":\"" + reject + "\"}")
                    .build());
        }

        // 通过 → 流式返回，结束时释放信号量
        return ragQueryService.streamChatAnswerFlux(
                userId,
                request.conversationId(),
                request.scope(),
                request.postId(),
                request.question().trim(),
                request.safeTopK()
        ).doFinally(signal -> rateLimiter.release());
    }

    @Operation(summary = "单篇知文检索调试", description = "无需登录即可调用，付费知文需已购买；返回检索命中的调试片段。")
    @GetMapping("/{id}/qa/debug")
    public RagRetrievalDebugDTO qaDebug(
            @PathVariable("id") @Positive long id,
            @RequestParam("question") @NotBlank @Size(max = 500) String question,
            @RequestParam(value = "topK", defaultValue = "5") @Min(1) @Max(20) int topK,
            @AuthenticationPrincipal Jwt jwt) {
        Long userId = jwt != null && "access".equals(jwt.getClaimAsString("token_type"))
                ? jwtService.extractUserId(jwt) : null;
        if (!marketReadPolicy.canReadPaid(id, userId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "购买后可查看该知文的问答内容");
        }
        return ragDebugService.debugPostRetrieval(id, question.trim(), topK);
    }

    @Operation(summary = "全库检索调试", description = "公开接口，无需登录；返回全库检索命中的调试片段。")
    @GetMapping("/qa/debug")
    public RagRetrievalDebugDTO globalQaDebug(
            @RequestParam("question") @NotBlank @Size(max = 500) String question,
            @RequestParam(value = "topK", defaultValue = "5") @Min(1) @Max(20) int topK) {
        return ragDebugService.debugGlobalRetrieval(question.trim(), topK);
    }

    /**
     * 手动触发单篇索引重建（返回重建的切片数）。
     */
    @Operation(summary = "重建单篇知文索引", description = "手动触发指定知文的分片索引重建，返回本次重建的切片数。")
    @PostMapping("/{id}/rag/reindex")
    public int reindex(@PathVariable("id") @Positive long id) {
        return indexService.reindexSinglePost(id);
    }
}
