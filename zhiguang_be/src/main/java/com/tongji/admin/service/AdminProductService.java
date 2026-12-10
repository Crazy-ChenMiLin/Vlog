package com.tongji.admin.service;

import com.tongji.admin.pojo.AdminProductItem;
import com.tongji.admin.pojo.AdminProductPage;
import com.tongji.admin.pojo.AdminProductRow;
import com.tongji.common.exception.BusinessException;
import com.tongji.common.exception.ErrorCode;
import com.tongji.knowpost.mapper.KnowPostMapper;
import com.tongji.knowpost.pojo.entity.KnowPost;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

/**
 * 管理员商品（知文）管理服务。
 */
@Service
@RequiredArgsConstructor
public class AdminProductService {

    private static final int MAX_PAGE_SIZE = 50;

    private final KnowPostMapper knowPostMapper;

    public AdminProductPage list(int page, int size, String keyword) {
        int safePage = Math.max(1, page);
        int safeSize = Math.min(MAX_PAGE_SIZE, Math.max(1, size));
        String normalizedKeyword = keyword == null ? null : keyword.trim();
        if (normalizedKeyword != null && normalizedKeyword.isEmpty()) {
            normalizedKeyword = null;
        }

        long total = knowPostMapper.countAdminProducts(normalizedKeyword);
        long offset = (long) (safePage - 1) * safeSize;
        List<AdminProductItem> items = knowPostMapper
                .listAdminProducts(normalizedKeyword, safeSize, offset)
                .stream()
                .map(this::toItem)
                .toList();
        return new AdminProductPage(items, total, safePage, safeSize);
    }

    @Transactional
    public void delete(long id) {
        KnowPost post = knowPostMapper.findById(id);
        if (post == null || "deleted".equalsIgnoreCase(post.getStatus())) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "商品不存在或已删除");
        }
        knowPostMapper.softDeleteByAdmin(id);
    }

    private AdminProductItem toItem(AdminProductRow row) {
        return new AdminProductItem(
                String.valueOf(row.getId()),
                row.getTitle(),
                String.valueOf(row.getCreatorId()),
                row.getAuthorNickname(),
                row.getStatus(),
                row.getVisible(),
                row.getPublishTime(),
                row.getCreateTime()
        );
    }
}
