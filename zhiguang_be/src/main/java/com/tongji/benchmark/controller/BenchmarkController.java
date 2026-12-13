package com.tongji.benchmark.controller;

import com.tongji.benchmark.pojo.request.BenchmarkSingleCaseRequest;
import com.tongji.benchmark.pojo.cmd.BenchmarkEvaluationContextDTO;
import com.tongji.benchmark.service.BenchmarkSingleCaseService;
import com.tongji.llm.observability.model.dto.transcript.RagTranscriptDTO;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import reactor.core.publisher.Mono;

/**
 * 仅供评测脚本和 CI 调用的内部 Benchmark 接口。
 *
 * <p>该路径未配置为公开路径：人工调用沿用默认 JWT 鉴权，CI 可使用
 * {@code X-Benchmark-Token} 取得临时 Benchmark 身份。正常用户 RAG 接口及其返回体不受影响。
 */
@RestController
@RequestMapping("/api/internal/rag-benchmark")
@Validated
@RequiredArgsConstructor
@Tag(name = "评测 · RAG 基准", description = "供评测脚本与 CI 调用的固定 Gold 题单次 RAG 基准接口")
public class BenchmarkController {

    private static final String DEFAULT_DATASET_VERSION = "t2-automotive-maintenance-v1";
    private static final int DEFAULT_TOP_K = 5;

    private final BenchmarkSingleCaseService benchmarkSingleCaseService;

    /**
     * 执行一道固定 Gold 题，返回同一次真实 RAG 调用生成的完整评测 Transcript。
     */
    @Operation(summary = "执行单题 RAG 评测", description = "内部接口；默认 JWT 鉴权，CI 可用 X-Benchmark-Token，caseId 不存在返回 404。")
    @PostMapping("/single-case")
    public Mono<RagTranscriptDTO> executeSingleCase(
            @Valid @RequestBody BenchmarkSingleCaseRequest request) {
        String datasetVersion = request.datasetVersion() == null
                ? DEFAULT_DATASET_VERSION
                : request.datasetVersion();
        BenchmarkEvaluationContextDTO context = new BenchmarkEvaluationContextDTO(
                request.runId(),
                request.caseId(),
                datasetVersion
        );
        int effectiveTopK = request.topK() == null ? DEFAULT_TOP_K : request.topK();

        try {
            return benchmarkSingleCaseService.execute(context, effectiveTopK)
                    .onErrorMap(IllegalArgumentException.class, exception -> new ResponseStatusException(
                            HttpStatus.NOT_FOUND,
                            "未找到对应的 Gold case：" + request.caseId(),
                            exception
                    ));
        } catch (IllegalArgumentException exception) {
            throw new ResponseStatusException(
                    HttpStatus.NOT_FOUND,
                    "未找到对应的 Gold case：" + request.caseId(),
                    exception
            );
        }
    }
}
