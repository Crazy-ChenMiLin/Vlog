package com.tongji.auth.authservice;

import java.util.Collection;
import java.util.Optional;

/**
 * 登录渠道注册表（接口）。
 * <p>
 * 把「代码里的专门实现」和「配置驱动的通用渠道」合并成一个按 key 索引的来源，
 * 上层只依赖本接口，不关心渠道是怎么来的。
 */
public interface OAuthChannelRegistry {

    /**
     * 按渠道 key 查找可用实现。
     *
     * @param type 渠道 key，如 github / cloudflare / campus
     * @return 渠道实现，未注册时为空
     */
    Optional<OAuthChannelService> find(String type);

    /**
     * 当前可用的全部 OAuth 渠道（用于前端渲染登录按钮）。
     */
    Collection<OAuthChannelService> all();
}
