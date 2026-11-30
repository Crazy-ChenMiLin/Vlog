package com.tongji.auth.authservice.impl;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tongji.auth.authservice.OAuthChannelService;
import com.tongji.auth.config.OAuthProviderProperties;
import com.tongji.auth.pojo.cmd.LoginCommand;
import com.tongji.auth.pojo.dto.LoginSuccess;
import com.tongji.common.exception.BusinessException;
import com.tongji.common.exception.ErrorCode;
import com.tongji.user.domain.User;
import com.tongji.user.service.UserIdentityService;
import com.tongji.user.service.UserService;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.util.StringUtils;

import java.net.URI;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.Base64;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

/**
 * 配置化 OAuth/OIDC 登录渠道（模板方法）。
 * <p>
 * 固定流程：生成带 state 的授权链接 → 用 code 换 token → 拉用户信息 →
 * 按 provider+openid 查/建本地用户 → 补齐昵称/邮箱/头像。
 * 各家的差异（端点、鉴权方式、字段名）全部由 {@link OAuthProviderProperties.Provider} 描述，
 * 因此新增一家登录方式不需要再写一个实现类。
 * <p>
 * 特殊流程（如校园 PKCE + id_token 验签）仍保留各自的实现，不受影响。
 */
@Slf4j
public class ConfigurableOAuthChannelServiceImpl implements OAuthChannelService {

    private static final String STATE_KEY_PREFIX = "oauth:state:";
    private static final long STATE_TTL_MINUTES = 10;
    private static final Duration HTTP_TIMEOUT = Duration.ofSeconds(10);
    private static final int RAW_PROFILE_LIMIT = 4000;

    private final String type;
    private final OAuthProviderProperties.Provider config;
    private final UserService userService;
    private final UserIdentityService userIdentityService;
    private final StringRedisTemplate stringRedisTemplate;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(HTTP_TIMEOUT)
            .build();
    private final SecureRandom secureRandom = new SecureRandom();

    public ConfigurableOAuthChannelServiceImpl(String type,
                                           OAuthProviderProperties.Provider config,
                                           UserService userService,
                                           UserIdentityService userIdentityService,
                                           StringRedisTemplate stringRedisTemplate,
                                           ObjectMapper objectMapper) {
        this.type = type;
        this.config = config;
        this.userService = userService;
        this.userIdentityService = userIdentityService;
        this.stringRedisTemplate = stringRedisTemplate;
        this.objectMapper = objectMapper;
    }

    @Override
    public String getType() {
        return type;
    }

    @Override
    public String getDisplayName() {
        return StringUtils.hasText(config.getName()) ? config.getName() : type;
    }

    @Override
    public String getIcon() {
        return StringUtils.hasText(config.getIcon()) ? config.getIcon() : type;
    }

    @Override
    public String getLoginUrl() {
        String state = generateState();
        stringRedisTemplate.opsForValue().set(
                STATE_KEY_PREFIX + type + ":" + state, "1", STATE_TTL_MINUTES, TimeUnit.MINUTES);

        StringBuilder url = new StringBuilder(config.getAuthorizeUri());
        url.append(config.getAuthorizeUri().contains("?") ? "&" : "?");
        url.append("response_type=code")
                .append("&client_id=").append(enc(config.getClientId()))
                .append("&redirect_uri=").append(enc(config.getRedirectUri()))
                .append("&state=").append(enc(state));
        if (StringUtils.hasText(config.getScope())) {
            url.append("&scope=").append(enc(config.getScope()));
        }
        for (Map.Entry<String, String> e : config.getAuthorizeParams().entrySet()) {
            url.append("&").append(enc(e.getKey())).append("=").append(enc(e.getValue()));
        }
        return url.toString();
    }

    @Override
    public LoginSuccess authenticate(LoginCommand cmd) {
        consumeState(cmd.state());

        TokenResult token = exchangeCodeForToken(cmd.oauthCode());
        JsonNode profile = fetchProfile(token);

        String openId = resolveField(profile, config.getUser().getId());
        if (!StringUtils.hasText(openId)) {
            log.warn("[{}] 用户信息缺少唯一标识字段配置={}", type, config.getUser().getId());
            throw new BusinessException(ErrorCode.OAUTH_FAILED, "第三方账号信息缺少唯一标识");
        }
        String unionId = resolveField(profile, "unionid|union_id");
        String rawJson = profile.toString();
        if (rawJson.length() > RAW_PROFILE_LIMIT) {
            rawJson = rawJson.substring(0, RAW_PROFILE_LIMIT);
        }

        String nickname = resolveField(profile, config.getUser().getNickname());
        String email = resolveField(profile, config.getUser().getEmail());
        String avatar = resolveField(profile, config.getUser().getAvatar());

        User user = userIdentityService.resolveUser(type, openId, unionId, rawJson,
                () -> buildUser(nickname, avatar, emailAvailable(email) ? email : null));

        boolean changed = false;
        if (isBlankNickname(user.getNickname()) && StringUtils.hasText(nickname)) {
            user.setNickname(nickname);
            changed = true;
        }
        // 邮箱是唯一键，且 updateProfile 不更新 email 列：只在建号时写入可用邮箱，
        // 老用户保持原样，避免与已存在的本地邮箱账号冲突。
        if (!StringUtils.hasText(user.getAvatar()) && StringUtils.hasText(avatar)) {
            user.setAvatar(avatar);
            changed = true;
        }
        if (changed) {
            userService.updateProfile(user);
        }

        String auditName = resolveField(profile, config.getUser().getUsername());
        if (!StringUtils.hasText(auditName)) {
            auditName = openId;
        }
        String auditChannel = StringUtils.hasText(config.getAuditChannel())
                ? config.getAuditChannel()
                : type.toUpperCase();
        log.debug("[{}] 登录成功 userId={} openId={}", type, user.getId(), openId);
        return new LoginSuccess(user, auditName, auditChannel);
    }

    private User buildUser(String nickname, String avatar, String email) {
        User.UserBuilder builder = User.builder()
                .nickname(StringUtils.hasText(nickname) ? nickname : "知光用户" + UUID.randomUUID().toString().substring(0, 8))
                .tagsJson("[]");
        if (StringUtils.hasText(avatar)) {
            builder.avatar(avatar);
        }
        if (StringUtils.hasText(email)) {
            builder.email(email);
        }
        return userService.createUser(builder.build());
    }

    /**
     * 第三方返回的邮箱是否还能安全写入：格式非空且未被其它本地账号占用。
     */
    private boolean emailAvailable(String email) {
        return StringUtils.hasText(email) && userService.findByEmail(email).isEmpty();
    }

    private boolean isBlankNickname(String nickname) {
        return !StringUtils.hasText(nickname) || nickname.startsWith("知光用户");
    }

    /**
     * 用授权码换 token。
     */
    private TokenResult exchangeCodeForToken(String code) {
        try {
            StringBuilder body = new StringBuilder("grant_type=authorization_code")
                    .append("&code=").append(enc(code))
                    .append("&redirect_uri=").append(enc(config.getRedirectUri()));
            if ("post".equalsIgnoreCase(config.getTokenAuthMethod())) {
                body.append("&client_id=").append(enc(config.getClientId()))
                        .append("&client_secret=").append(enc(config.getClientSecret()));
            }
            for (Map.Entry<String, String> e : config.getTokenParams().entrySet()) {
                body.append("&").append(enc(e.getKey())).append("=").append(enc(e.getValue()));
            }

            HttpRequest.Builder builder = HttpRequest.newBuilder()
                    .uri(URI.create(config.getTokenUri()))
                    .header("Accept", "application/json")
                    .header("Content-Type", "application/x-www-form-urlencoded")
                    .timeout(HTTP_TIMEOUT)
                    .POST(HttpRequest.BodyPublishers.ofString(body.toString()));
            if ("basic".equalsIgnoreCase(config.getTokenAuthMethod())) {
                String credential = config.getClientId() + ":" + config.getClientSecret();
                builder.header("Authorization",
                        "Basic " + Base64.getEncoder().encodeToString(credential.getBytes(StandardCharsets.UTF_8)));
            }

            HttpResponse<String> response = httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofString());
            JsonNode json = parseTokenBody(response.body());
            String error = text(json, "error");
            if (error != null) {
                log.warn("[{}] token 交换失败 error={} desc={}", type, error, text(json, "error_description"));
                throw new BusinessException(ErrorCode.OAUTH_FAILED, "第三方授权失败，请重试");
            }
            String accessToken = text(json, "access_token");
            String idToken = text(json, "id_token");
            if (!StringUtils.hasText(accessToken) && !StringUtils.hasText(idToken)) {
                throw new BusinessException(ErrorCode.OAUTH_FAILED, "第三方未返回访问令牌");
            }
            return new TokenResult(accessToken, idToken);
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            log.error("[{}] token 交换异常", type, e);
            throw new BusinessException(ErrorCode.OAUTH_FAILED, "第三方授权请求失败，请重试", e);
        }
    }

    private JsonNode parseTokenBody(String body) throws Exception {
        if ("form".equalsIgnoreCase(config.getTokenResponseFormat())) {
            com.fasterxml.jackson.databind.node.ObjectNode node = objectMapper.createObjectNode();
            for (String pair : body.split("&")) {
                int idx = pair.indexOf('=');
                if (idx > 0) {
                    node.put(URLDecoder.decode(pair.substring(0, idx), StandardCharsets.UTF_8),
                            URLDecoder.decode(pair.substring(idx + 1), StandardCharsets.UTF_8));
                }
            }
            return node;
        }
        return objectMapper.readTree(body);
    }

    /**
     * 拉第三方用户信息：优先 userinfo 端点，未配置时从 id_token 的 payload 读取。
     */
    private JsonNode fetchProfile(TokenResult token) {
        try {
            if (StringUtils.hasText(config.getUserinfoUri())) {
                HttpRequest.Builder builder = HttpRequest.newBuilder()
                        .uri(URI.create(config.getUserinfoUri()))
                        .header("Accept", "application/json")
                        .timeout(HTTP_TIMEOUT)
                        .GET();
                if (StringUtils.hasText(token.accessToken())) {
                    builder.header("Authorization", "Bearer " + token.accessToken());
                }
                config.getUserinfoHeaders().forEach(builder::header);
                HttpResponse<String> response = httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofString());
                if (response.statusCode() != 200) {
                    log.warn("[{}] userinfo 返回 {}", type, response.statusCode());
                    throw new BusinessException(ErrorCode.OAUTH_FAILED, "第三方用户信息获取失败");
                }
                return objectMapper.readTree(response.body());
            }
            return decodeIdTokenPayload(token.idToken());
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            log.error("[{}] 用户信息获取异常", type, e);
            throw new BusinessException(ErrorCode.OAUTH_FAILED, "第三方用户信息获取失败，请重试", e);
        }
    }

    /**
     * 不验签地解出 id_token 的 payload（仅当未配置 userinfo 端点时兜底使用）。
     */
    private JsonNode decodeIdTokenPayload(String idToken) throws Exception {
        if (!StringUtils.hasText(idToken)) {
            throw new BusinessException(ErrorCode.OAUTH_FAILED, "第三方未返回用户信息");
        }
        String[] parts = idToken.split("\\.");
        if (parts.length < 2) {
            throw new BusinessException(ErrorCode.OAUTH_FAILED, "第三方令牌格式异常");
        }
        byte[] payload = Base64.getUrlDecoder().decode(parts[1]);
        return objectMapper.readTree(payload);
    }

    /**
     * 按 "a.b.c|a|x" 的写法取值：先按点路径找，找不到再用下一个兜底写法。
     */
    private String resolveField(JsonNode node, String spec) {
        if (node == null || !StringUtils.hasText(spec)) {
            return null;
        }
        for (String candidate : spec.split("\\|")) {
            String path = candidate.trim();
            if (path.isEmpty()) {
                continue;
            }
            JsonNode cursor = node;
            for (String segment : path.split("\\.")) {
                if (cursor == null || cursor.isNull()) {
                    cursor = null;
                    break;
                }
                cursor = cursor.get(segment);
            }
            if (cursor != null && !cursor.isNull() && !cursor.asText().isBlank()) {
                return cursor.asText();
            }
        }
        return null;
    }

    private String text(JsonNode node, String field) {
        JsonNode v = node == null ? null : node.get(field);
        return v == null || v.isNull() ? null : v.asText();
    }

    private void consumeState(String state) {
        if (!StringUtils.hasText(state)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "缺少 state 参数");
        }
        String key = STATE_KEY_PREFIX + type + ":" + state;
        Boolean deleted = stringRedisTemplate.delete(key);
        if (deleted == null || !deleted) {
            throw new BusinessException(ErrorCode.OAUTH_FAILED, "授权状态已过期，请重新登录");
        }
    }

    private String generateState() {
        byte[] bytes = new byte[32];
        secureRandom.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private String enc(String value) {
        return URLEncoder.encode(value == null ? "" : value, StandardCharsets.UTF_8);
    }

    private record TokenResult(String accessToken, String idToken) {
    }
}
