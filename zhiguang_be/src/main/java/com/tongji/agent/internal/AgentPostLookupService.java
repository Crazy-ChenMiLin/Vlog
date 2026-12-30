package com.tongji.agent.internal;

import com.tongji.common.exception.BusinessException;
import com.tongji.common.exception.ErrorCode;
import com.tongji.knowpost.config.KnowPostSchemaConfig;
import com.tongji.knowpost.mapper.KnowPostMapper;
import com.tongji.knowpost.pojo.dto.KnowPostDetailRow;
import com.tongji.storage.OssStorageService;
import com.tongji.market.MarketReadPolicy;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

/**
 * Read-only post lookup for the Agent runtime.
 *
 * <p>The post body is not stored in MySQL: it lives in object storage keyed by
 * {@code content_object_key}, so it is fetched on demand here. This is the
 * "Context on Demand" principle from v5 §14 — never bulk-load every post.</p>
 */
@Service
public class AgentPostLookupService {

    private final KnowPostMapper knowPostMapper;
    private final OssStorageService ossStorageService;
    private final MarketReadPolicy marketReadPolicy;
    private final KnowPostSchemaConfig schemaConfig;

    public AgentPostLookupService(
            KnowPostMapper knowPostMapper,
            OssStorageService ossStorageService,
            MarketReadPolicy marketReadPolicy
    ) {
        this(knowPostMapper, ossStorageService, marketReadPolicy, (KnowPostSchemaConfig) null);
    }

    @Autowired
    public AgentPostLookupService(
            KnowPostMapper knowPostMapper,
            OssStorageService ossStorageService,
            MarketReadPolicy marketReadPolicy,
            ObjectProvider<KnowPostSchemaConfig> schemaConfigProvider
    ) {
        this(knowPostMapper, ossStorageService, marketReadPolicy,
                schemaConfigProvider != null ? schemaConfigProvider.getIfAvailable() : null);
    }

    AgentPostLookupService(
            KnowPostMapper knowPostMapper,
            OssStorageService ossStorageService,
            MarketReadPolicy marketReadPolicy,
            KnowPostSchemaConfig schemaConfig
    ) {
        this.knowPostMapper = knowPostMapper;
        this.ossStorageService = ossStorageService;
        this.marketReadPolicy = marketReadPolicy;
        this.schemaConfig = schemaConfig;
    }

    public AgentPostView getForAgent(long id) {
        KnowPostDetailRow row = KnowPostSchemaConfig.isCoverUrlAvailable(schemaConfig)
                ? knowPostMapper.findDetailById(id)
                : knowPostMapper.findDetailByIdWithoutCover(id);
        if (row == null) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "帖子不存在: " + id);
        }

        String content = "";
        if (marketReadPolicy.isPaid(id)) {
            content = row.getDescription();
        } else if (StringUtils.hasText(row.getContentObjectKey())) {
            try {
                content = ossStorageService.readObject(row.getContentObjectKey());
            } catch (BusinessException e) {
                // Body unavailable: surface the reason rather than silently
                // returning an empty post, so failures stay observable (v5 §19.5).
                content = "[正文读取失败: " + e.getMessage() + "]";
            }
        } else if (StringUtils.hasText(row.getContentUrl())) {
            content = "[正文仅可通过 URL 访问: " + row.getContentUrl() + "]";
        }

        return new AgentPostView(
                row.getId(),
                row.getTitle(),
                content,
                row.getAuthorNickname(),
                row.getTags()
        );
    }
}
