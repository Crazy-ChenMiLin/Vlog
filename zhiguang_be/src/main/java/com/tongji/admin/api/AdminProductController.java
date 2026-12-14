package com.tongji.admin.api;

import com.tongji.admin.pojo.AdminProductPage;
import com.tongji.admin.service.AdminAccessService;
import com.tongji.admin.service.AdminProductService;
import com.tongji.auth.tokenservice.JwtService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

/**
 * 管理员商品管理接口。
 */
@RestController
@RequestMapping("/api/v1/admin/know-posts")
@RequiredArgsConstructor
@Tag(name = "后台 · 商品管理", description = "管理员对知文商品的分页检索与删除接口")
public class AdminProductController {

    private final AdminProductService adminProductService;
    private final AdminAccessService adminAccessService;
    private final JwtService jwtService;

    @Operation(summary = "分页查询知文商品", description = "仅管理员可访问；page 从 1 开始，size 上限 50，keyword 可选模糊过滤。")
    @GetMapping
    public AdminProductPage list(
            @RequestParam(value = "page", defaultValue = "1") int page,
            @RequestParam(value = "size", defaultValue = "10") int size,
            @RequestParam(value = "keyword", required = false) String keyword,
            @AuthenticationPrincipal Jwt jwt
    ) {
        requireAdmin(jwt);
        return adminProductService.list(page, size, keyword);
    }

    @Operation(summary = "删除知文商品", description = "仅管理员可访问；执行软删除，商品不存在或已删除返回 400。")
    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable("id") long id,
                                       @AuthenticationPrincipal Jwt jwt) {
        requireAdmin(jwt);
        adminProductService.delete(id);
        return ResponseEntity.noContent().build();
    }

    private void requireAdmin(Jwt jwt) {
        if (jwt == null || !"access".equals(jwt.getClaimAsString("token_type"))) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请先登录");
        }
        long userId = jwtService.extractUserId(jwt);
        adminAccessService.requireAdmin(userId);
    }
}
