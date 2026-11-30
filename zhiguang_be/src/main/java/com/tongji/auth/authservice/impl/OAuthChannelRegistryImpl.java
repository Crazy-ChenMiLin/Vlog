package com.tongji.auth.authservice.impl;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.tongji.auth.authservice.OAuthChannelRegistry;
import com.tongji.auth.authservice.OAuthChannelService;
import com.tongji.auth.config.OAuthProviderProperties;
import com.tongji.user.service.UserIdentityService;
import com.tongji.user.service.UserService;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * 登录渠道注册表实现。
 * <p>
 * 两类渠道合并成一个按 key 索引的表：
 * <ul>
 *   <li>代码里的专门实现（校园 PKCE 等，Spring 收集的 {@link OAuthChannelService} bean）；</li>
 *   <li>配置驱动的通用渠道（{@code auth.oauth.providers} 下配置完整且启用的条目）。</li>
 * </ul>
 * 专门实现优先，避免同名渠道被配置覆盖。
 */
@Slf4j
@Component
public class OAuthChannelRegistryImpl implements OAuthChannelRegistry {

    private final Map<String, OAuthChannelService> channels = new LinkedHashMap<>();

    public OAuthChannelRegistryImpl(OAuthProviderProperties properties,
                                    List<OAuthChannelService> builtInChannels,
                                    UserService userService,
                                    UserIdentityService userIdentityService,
                                    StringRedisTemplate stringRedisTemplate,
                                    ObjectMapper objectMapper) {
        for (OAuthChannelService channel : builtInChannels) {
            channels.put(channel.getType(), channel);
        }
        properties.getProviders().forEach((type, config) -> {
            if (channels.containsKey(type)) {
                log.info("渠道 {} 已有专门实现，忽略配置项", type);
                return;
            }
            if (!config.isConfigured()) {
                log.info("渠道 {} 配置不完整或未启用，跳过", type);
                return;
            }
            channels.put(type, new ConfigurableOAuthChannelServiceImpl(
                    type, config, userService, userIdentityService, stringRedisTemplate, objectMapper));
            log.info("已注册配置化登录渠道 {}", type);
        });
    }

    @Override
    public Optional<OAuthChannelService> find(String type) {
        return Optional.ofNullable(channels.get(type));
    }

    @Override
    public Collection<OAuthChannelService> all() {
        return channels.values();
    }
}
