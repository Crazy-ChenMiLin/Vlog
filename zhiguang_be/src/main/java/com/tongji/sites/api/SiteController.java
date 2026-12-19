package com.tongji.sites.api;

import com.tongji.sites.api.dto.SiteListResponse;
import com.tongji.sites.service.SiteService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 站长生态站点导航公开查询接口。
 */
@RestController
@RequestMapping("/api/v1/sites")
@RequiredArgsConstructor
@Validated
@Tag(name = "站点 · 矩阵导航", description = "站长生态站点目录：分类、数量与关键词搜索")
public class SiteController {

    private final SiteService siteService;

    @Operation(
            operationId = "listSites",
            summary = "搜索或筛选站点",
            description = "公开访问、无需鉴权；q 匹配站点名称/域名/描述/标签，category 为分类 key（默认 all），返回各分类数量与命中站点列表。"
    )
    @GetMapping
    public SiteListResponse list(
            @Parameter(description = "搜索关键词，最长 50 字符")
            @RequestParam(value = "q", required = false)
            @Size(max = 50, message = "搜索关键词最多 50 个字符")
            String q,
            @Parameter(description = "分类 key：all/cloud/ai/tools/portal/service，默认 all")
            @RequestParam(value = "category", required = false)
            String category) {
        return siteService.listSites(q, category);
    }
}
