package com.tongji.counter.api;

import com.tongji.counter.api.dto.CounterReadResponse;
import com.tongji.counter.schema.CounterSchema;
import com.tongji.counter.service.CounterReadService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import java.util.*;

/**
 * 计数读取接口：返回指定实体在给定指标上的汇总计数（SDS）。
 */
@RestController
@RequestMapping("/api/v1/counter")
@RequiredArgsConstructor
@Tag(name = "计数 · 指标读取", description = "按实体类型与实体 ID 读取汇总计数（SDS）")
public class CounterReadController {

    // 注入只读服务，Controller 不依赖写能力
    private final CounterReadService counterReadService;

    /**
     * 获取实体的计数汇总。
     * @param entityType 实体类型（如 knowpost）
     * @param entityId 实体ID
     * @param metricsStr 指标列表（逗号分隔），为空则返回全部支持指标
     */
    @Operation(summary = "查询实体计数汇总", description = "需登录；metrics 为逗号分隔指标，缺省返回全部支持指标，未知指标自动忽略。")
    @GetMapping("/{etype}/{eid}")
    public ResponseEntity<CounterReadResponse> getCounts(@PathVariable("etype") String entityType,
                                                         @PathVariable("eid") String entityId,
                                                         @RequestParam(value = "metrics", required = false) String metricsStr) {
        List<String> metrics;
        if (metricsStr == null || metricsStr.isBlank()) {
            metrics = new ArrayList<>(CounterSchema.SUPPORTED_METRICS); // 未指定指标时返回全部支持的计数
        } else {
            metrics = Arrays.stream(metricsStr.split(","))
                    .map(String::trim)
                    .filter(CounterSchema.SUPPORTED_METRICS::contains) // 过滤未知指标，保证请求安全
                    .toList();
        }

        Map<String, Long> counts = counterReadService.getCounts(entityType, entityId, metrics);

        return ResponseEntity.ok(new CounterReadResponse(entityType, entityId, counts));
    }
}
