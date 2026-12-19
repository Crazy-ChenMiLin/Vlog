package com.tongji.sites.service;

import com.tongji.sites.api.dto.SiteListResponse;

/**
 * 站长生态站点目录查询服务。
 */
public interface SiteService {

    /**
     * 按关键词与分类查询站点，并返回各分类在关键词条件下的数量。
     *
     * @param query    关键词，匹配站点名称、域名、描述、标签或 id；可为空
     * @param category 分类 key（all/cloud/ai/tools/portal/service），为空按 all 处理
     * @return 分类数量与站点列表
     */
    SiteListResponse listSites(String query, String category);
}
