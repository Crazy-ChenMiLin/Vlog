package com.tongji.auth.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.oauth2.server.resource.web.authentication.BearerTokenAuthenticationFilter;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.util.Arrays;
import java.util.List;

/**
 * Spring Security 安全配置。
 * <p>
 * - 关闭 CSRF（后端纯 API，使用 JWT 无会话）；
 * - 启用 CORS，当前允许所有来源（后续需替换白名单）；
 * - 无状态会话；
 * - 公开认证相关接口与健康检查，其余接口需鉴权；
 * - 资源服务器启用 JWT 校验。
 */
@Configuration
@EnableWebSecurity
@EnableMethodSecurity
public class SecurityConfig {

    /**
     * 只作为 Spring Security 链中的过滤器注册。
     *
     * <p>不要给该过滤器加 {@code @Component}：Servlet 容器和 Security 链各注册一次
     * 会导致 {@link org.springframework.web.filter.OncePerRequestFilter} 在错误的位置先执行，
     * 从而跳过真正的鉴权链。</p>
     */
    @Bean
    public BenchmarkTokenAuthenticationFilter benchmarkTokenAuthenticationFilter(
            @Value("${BENCHMARK_TOKEN:}") String benchmarkToken
    ) {
        return new BenchmarkTokenAuthenticationFilter(benchmarkToken);
    }

    /**
     * 只作为 Spring Security 链中的过滤器注册（同样不加 {@code @Component}）。
     */
    @Bean
    public AgentInternalTokenAuthenticationFilter agentInternalTokenAuthenticationFilter(
            @Value("${AGENT_INTERNAL_TOKEN:}") String agentInternalToken
    ) {
        return new AgentInternalTokenAuthenticationFilter(agentInternalToken);
    }

    /**
     * 配置 Spring Security 过滤链。
     *
     * <p>主要包含：</p>
     * - 关闭 CSRF；
     * - 启用 CORS；
     * - 使用无状态会话策略；
     * - 公开认证接口与健康检查，其余接口需鉴权；
     * - 启用资源服务器的 JWT 校验。
     *
     * @param http Spring 的 {@link HttpSecurity} 构建器。
     * @return 构建完成的 {@link SecurityFilterChain}。
     * @throws Exception 构建过滤链过程中可能抛出的异常。
     */
    @Bean
    public SecurityFilterChain securityFilterChain(
            HttpSecurity http,
            @Qualifier("jwtDecoder") JwtDecoder jwtDecoder,
            BenchmarkTokenAuthenticationFilter benchmarkTokenAuthenticationFilter,
            AgentInternalTokenAuthenticationFilter agentInternalTokenAuthenticationFilter
    ) throws Exception {
        http
                .csrf(AbstractHttpConfigurer::disable)
                .cors(Customizer.withDefaults())
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers("/actuator/health", "/actuator/info").permitAll()
                        // OpenAPI：仅后端直连可达（Nginx 只反代 /api/*），供文档流水线抓取
                        .requestMatchers("/v3/api-docs/**", "/v3/api-docs.yaml").permitAll()
                        // Swagger UI 静态页面：只在内网/本地直连可达，公网仍经 Nginx 白名单挡在 /api/* 之外
                        .requestMatchers("/swagger-ui.html", "/swagger-ui/**").permitAll()
                        // GEO / SEO 公开端点：Sitemap、LLMs 目录、公开知文 Markdown 与爬虫直出 HTML
                        .requestMatchers(
                                org.springframework.http.HttpMethod.GET,
                                "/sitemap.xml",
                                "/llms.txt",
                                "/api/v1/geo/**"
                        ).permitAll()
                        .requestMatchers(org.springframework.http.HttpMethod.POST, "/api/v1/webhooks/approval-gateway").permitAll()
                        // MCP 服务：公开只读工具，供外部 AI 客户端调用
                        .requestMatchers(org.springframework.http.HttpMethod.POST, "/api/v1/mcp").permitAll()
                        // 推荐流需要登录（显式声明，避免依赖 anyRequest 兜底与 JWT 参数为空）
                        .requestMatchers("/api/v1/knowposts/feed/recommended").authenticated()
                        // 公开内容：首页 Feed 不需要登录
                        .requestMatchers("/api/v1/knowposts/feed").permitAll()
                        // 抓取资讯 Feed 与频道列表（机器人帖子，独立于用户知文）不需要登录
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/know-posts-bot/feed", "/api/v1/know-posts-bot/channels").permitAll()
                        // 内部接口只允许内部令牌身份，普通登录用户不可调用
                        .requestMatchers("/api/internal/agent/**", "/api/internal/know-posts-bot/**").hasRole("AGENT_INTERNAL")
                        .requestMatchers(org.springframework.http.HttpMethod.GET,
                                "/api/v1/knowposts/detail/*", "/api/v1/knowposts/*/related").authenticated()
                        // 评论列表（公开读取，发评论需鉴权由 POST 路径默认 authenticated 覆盖）
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/comments").permitAll()
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/search", "/api/v1/search/suggest").permitAll()
                        // 站点导航：公开只读目录（分类数量 + 关键词搜索）
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/sites").permitAll()
                        .requestMatchers(
                                "/api/v1/auth/send-code",
                                "/api/v1/auth/register",
                                "/api/v1/auth/login",
                                "/api/v1/auth/token/refresh",
                                "/api/v1/auth/logout",
                                "/api/v1/auth/password/reset",
                                "/api/v1/auth/github/**",
                                "/api/v1/auth/campus/**",
                                "/api/v1/auth/oauth/**"
                        ).permitAll()
                        .anyRequest().authenticated()
                )
                .addFilterBefore(benchmarkTokenAuthenticationFilter, BearerTokenAuthenticationFilter.class)
                .addFilterBefore(agentInternalTokenAuthenticationFilter, BearerTokenAuthenticationFilter.class)
                // 站内访问令牌使用本项目的 RSA 公钥校验；校园 OIDC 的 decoder 仅校验回调 id_token。
                .oauth2ResourceServer(oauth -> oauth.jwt(jwt -> jwt.decoder(jwtDecoder)));
        return http.build();
    }

    /**
     * 定义并提供 CORS 配置源（全站唯一一份，避免与其它 CorsFilter 重复下发同名响应头）。
     *
     * <p>来源白名单通过 {@code zhiguang.cors.allowed-origins}（逗号分隔）配置；
     * 方法必须包含 {@code PATCH}——编辑资料、知文元数据、商品上下架都是 PATCH，
     * 漏掉会导致预检 403、前端整体「保存失败」。</p>
     *
     * @param allowedOrigins 逗号分隔的前端来源白名单
     * @return {@link CorsConfigurationSource}，用于为所有路径注册 CORS 规则。
     */
    @Bean
    public CorsConfigurationSource corsConfigurationSource(
            @Value("${zhiguang.cors.allowed-origins:http://47.108.66.230,https://web.chenmilin.xyz,http://localhost:5173,http://127.0.0.1:5173}")
            String allowedOrigins
    ) {
        CorsConfiguration configuration = new CorsConfiguration();
        configuration.setAllowedOrigins(Arrays.stream(allowedOrigins.split(","))
                .map(String::trim)
                .filter(origin -> !origin.isEmpty())
                .toList());
        configuration.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        configuration.setAllowedHeaders(List.of("*"));
        configuration.setAllowCredentials(false);
        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", configuration);
        return source;
    }
}
