package com.tongji.knowpost.pojo.request;

import jakarta.validation.constraints.Size;

import java.util.List;

/**
 * 帖子元数据更新请求（部分字段可选）。
 */
public record KnowPostPatchRequest(
        String title,
        Long tagId,
        @Size(max = 20) List<String> tags,
        @Size(max = 20) List<String> imgUrls,
        @Size(max = 1024) String videoUrl,
        String visible,
        Boolean isTop,
        String description,
        @Size(max = 1024) String coverUrl
) {}