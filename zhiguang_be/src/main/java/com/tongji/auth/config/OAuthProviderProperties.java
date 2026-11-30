package com.tongji.auth.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 第三方登录渠道配置（配置化 OAuth/OIDC）。
 * <p>
 * 一个渠道 = {@code auth.oauth.providers} 下的一段配置。新增登录方式只要加配置，
 * 不需要再写 Controller、DTO 或渠道实现类（特殊流程如校园 PKCE 仍保留专门实现）。
 * <p>
 * 示例：
 * <pre>
 * auth:
 *   oauth:
 *     providers:
 *       cloudflare:
 *         name: Cloudflare 登录
 *         icon: cloudflare
 *         client-id: ${CF_ACCESS_CLIENT_ID:}
 *         ...
 * </pre>
 */
@Data
@Component
@ConfigurationProperties(prefix = "auth.oauth")
public class OAuthProviderProperties {

    /** 渠道 key → 配置。key 同时就是登录接口里的 {provider} 路径变量。 */
    private Map<String, Provider> providers = new LinkedHashMap<>();

    /**
     * 单个渠道配置。
     */
    @Data
    public static class Provider {

        /** 前端按钮文案，默认用 key。 */
        private String name;

        /** 前端图标标识（github / cloudflare / qq / 通用 key）。 */
        private String icon;

        /** 是否启用；未配置 client-id 的渠道会被自动跳过。 */
        private boolean enabled = true;

        private String clientId;

        private String clientSecret;

        /** 回调地址，必须与第三方后台登记的一致。 */
        private String redirectUri;

        /** 授权页地址。 */
        private String authorizeUri;

        /** 换 token 地址。 */
        private String tokenUri;

        /** 用户信息地址；留空且渠道返回 id_token 时直接从 id_token 读取声明。 */
        private String userinfoUri;

        /** 授权 scope，空格分隔。 */
        private String scope = "openid profile email";

        /** token 端点鉴权方式：post（默认，client_id/client_secret 放表单）或 basic。 */
        private String tokenAuthMethod = "post";

        /** token 响应格式：json（默认）或 form。 */
        private String tokenResponseFormat = "json";

        /** 附加到授权链接的参数，如 {"prompt":"consent"}。 */
        private Map<String, String> authorizeParams = new LinkedHashMap<>();

        /** 附加到 token 请求的 form 参数。 */
        private Map<String, String> tokenParams = new LinkedHashMap<>();

        /** 拉用户信息时需要额外带的请求头。 */
        private Map<String, String> userinfoHeaders = new LinkedHashMap<>();

        /** 用户字段映射：支持点路径与 "|" 兜底，如 nickname: "name|login"。 */
        private FieldMapping user = new FieldMapping();

        /** 审计日志里的渠道名，默认取 key 大写。 */
        private String auditChannel;

        /** 渠道是否已配置完整（有 client-id 与 client-secret）。 */
        public boolean isConfigured() {
            return enabled
                    && clientId != null && !clientId.isBlank()
                    && clientSecret != null && !clientSecret.isBlank()
                    && authorizeUri != null && !authorizeUri.isBlank()
                    && tokenUri != null && !tokenUri.isBlank();
        }
    }

    /**
     * 第三方用户信息到本地用户的字段映射。
     */
    @Data
    public static class FieldMapping {
        /** 唯一标识（openid / sub / id）。 */
        private String id = "sub|id";
        /** 昵称。 */
        private String nickname = "name|nickname|preferred_username|login";
        /** 邮箱。 */
        private String email = "email";
        /** 头像。 */
        private String avatar = "picture|avatar_url|avatar";
        /** 用于审计的账号名。 */
        private String username = "preferred_username|login|email";
    }
}
