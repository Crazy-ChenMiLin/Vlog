package com.tongji.counter.api;

import com.tongji.counter.api.dto.CounterWriteRequest;
import com.tongji.counter.service.CounterReadService;
import com.tongji.counter.service.CounterWriteService;
import com.tongji.auth.tokenservice.JwtService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import java.util.Map;

/**
 * 计数写接口：点赞/取消点赞、收藏/取消收藏。
 *
 * <p>所有接口基于登录用户，返回操作是否改变状态以及当前状态值。</p>
 */
@RestController
@RequestMapping("/api/v1/action")
@RequiredArgsConstructor
@Tag(name = "计数 · 互动写入", description = "登录用户对实体的点赞、取消点赞、收藏、取消收藏写入接口")
public class CounterWriteController {

    private final CounterWriteService counterWriteService;
    private final CounterReadService counterReadService;
    private final JwtService jwtService;

    /**
     * 点赞操作。
     */
    @Operation(summary = "点赞实体", description = "需登录；幂等写入，changed 表示本次是否真正改变状态，返回 liked 当前状态。")
    @PostMapping("/like")
    public ResponseEntity<Map<String, Object>> like(@Valid @RequestBody CounterWriteRequest req,
                                                    @AuthenticationPrincipal Jwt jwt) {
        long uid = jwtService.extractUserId(jwt);
        boolean changed = counterWriteService.like(req.getEntityType(), req.getEntityId(), uid);
        return ResponseEntity.ok(Map.of(
                "changed", changed, // 标识这次操作是否改变状态（避免重复点击）
                "liked", counterReadService.isLiked(req.getEntityType(), req.getEntityId(), uid)
        ));
    }

    /**
     * 取消点赞操作。
     */
    @Operation(summary = "取消点赞实体", description = "需登录；重复取消不报错，changed 标识状态是否变化，返回 liked 当前状态。")
    @PostMapping("/unlike")
    public ResponseEntity<Map<String, Object>> unlike(@Valid @RequestBody CounterWriteRequest req,
                                                      @AuthenticationPrincipal Jwt jwt) {
        long uid = jwtService.extractUserId(jwt);
        boolean changed = counterWriteService.unlike(req.getEntityType(), req.getEntityId(), uid);
        return ResponseEntity.ok(Map.of(
                "changed", changed, // 状态是否发生变化
                "liked", counterReadService.isLiked(req.getEntityType(), req.getEntityId(), uid)
        ));
    }

    /**
     * 收藏操作。
     */
    @Operation(summary = "收藏实体", description = "需登录；幂等写入，changed 表示本次是否真正改变状态，返回 faved 当前状态。")
    @PostMapping("/fav")
    public ResponseEntity<Map<String, Object>> fav(@Valid @RequestBody CounterWriteRequest req,
                                                   @AuthenticationPrincipal Jwt jwt) {
        long uid = jwtService.extractUserId(jwt);
        boolean changed = counterWriteService.fav(req.getEntityType(), req.getEntityId(), uid);
        return ResponseEntity.ok(Map.of(
                "changed", changed, // 状态是否发生变化
                "faved", counterReadService.isFaved(req.getEntityType(), req.getEntityId(), uid)
        ));
    }

    /**
     * 取消收藏操作。
     */
    @Operation(summary = "取消收藏实体", description = "需登录；重复取消不报错，changed 标识状态是否变化，返回 faved 当前状态。")
    @PostMapping("/unfav")
    public ResponseEntity<Map<String, Object>> unfav(@Valid @RequestBody CounterWriteRequest req,
                                                     @AuthenticationPrincipal Jwt jwt) {
        long uid = jwtService.extractUserId(jwt);
        boolean changed = counterWriteService.unfav(req.getEntityType(), req.getEntityId(), uid);
        return ResponseEntity.ok(Map.of(
                "changed", changed, // 状态是否发生变化
                "faved", counterReadService.isFaved(req.getEntityType(), req.getEntityId(), uid)
        ));
    }
}
