package com.tongji.search.api;

import com.tongji.search.api.dto.SearchResponse;
import com.tongji.search.api.dto.SuggestResponse;
import com.tongji.search.service.SearchService;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import com.tongji.auth.tokenservice.JwtService;

/**
 * 搜索接口控制器：
 * - 提供关键词检索与联想建议两个 GET API
 * - 参数通过 Spring Validation 进行基本校验
 */
@RestController
@RequestMapping("/api/v1/search")
@Validated
@RequiredArgsConstructor
@Tag(name = "搜索 · 全文检索", description = "知文关键词检索与输入联想建议")
public class SearchController {

    private final SearchService searchService;
    private final JwtService jwtService;

    /**
     * 关键词检索。
     * @param q 关键词（必填）
     * @param size 返回条数（默认 20，最小 1）
     * @param tagsCsv 标签过滤（逗号分隔，可选）
     * @param after 游标（Base64URL，可选）
     */
    @Operation(summary = "关键词检索知文", description = "公开访问、无需鉴权；支持标签过滤、priceType（all/free/paid）筛选与 Base64URL 游标分页，登录后按已解锁付费内容返回。")
    @GetMapping
    public SearchResponse search(@RequestParam("q") @NotBlank String q,
                                 @RequestParam(value = "size", required = false, defaultValue = "20") @Min(1) int size,
                                 @RequestParam(value = "tags", required = false) String tagsCsv,
                                 @RequestParam(value = "after", required = false) String after,
                                 @RequestParam(value = "priceType", required = false, defaultValue = "all") @Pattern(regexp = "all|free|paid") String priceType,
                                 @AuthenticationPrincipal Jwt jwt) {
        Long userId = jwt == null || !"access".equals(jwt.getClaimAsString("token_type"))
                ? null : jwtService.extractUserId(jwt);
        return searchService.search(q, size, tagsCsv, after, priceType, userId);
    }

    /**
     * 联想建议（Completion Suggester）。
     * @param prefix 前缀（必填）
     * @param size 返回条数（默认 10，最小 1）
     */
    @Operation(summary = "查询检索联想建议", description = "公开访问、无需鉴权；基于 Completion Suggester 按前缀返回联想词，size 默认 10。")
    @GetMapping("/suggest")
    public SuggestResponse suggest(@RequestParam("prefix") @NotBlank String prefix,
                                   @RequestParam(value = "size", required = false, defaultValue = "10") @Min(1) int size) {
        return searchService.suggest(prefix, size);
    }
}
