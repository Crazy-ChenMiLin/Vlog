package com.tongji.config;

import io.swagger.v3.oas.models.Components;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Contact;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.security.SecurityRequirement;
import io.swagger.v3.oas.models.security.SecurityScheme;
import io.swagger.v3.oas.models.servers.Server;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.util.Arrays;
import java.util.List;

/**
 * OpenAPI（Swagger）文档元信息配置。
 *
 * <p>springdoc 会扫描全部 {@code @RestController} 自动生成 {@code /v3/api-docs} 契约，
 * 这里只负责补充「契约本身写不出来的部分」：文档标题与版本、服务地址、鉴权方式。
 * 补齐后 Swagger UI（{@code /swagger-ui/index.html}）才会显示右上角的 Authorize 按钮，
 * 并且 Try it out 时能自动带上 Bearer 令牌。</p>
 *
 * <p>服务地址列表通过 {@code zhiguang.openapi.server-urls}（逗号分隔）配置，
 * 便于同一份契约在本地直连、内网、公网环境之间切换。</p>
 */
@Configuration
public class OpenApiConfig {

    /** OpenAPI 组件里 Bearer 安全方案的键名，与 {@link SecurityRequirement} 中的引用保持一致。 */
    private static final String BEARER_SCHEME_NAME = "bearerAuth";

    /**
     * 构建全局 OpenAPI 文档描述。
     *
     * @param serverUrls 逗号分隔的候选服务地址，供 Swagger UI 下拉切换
     * @param version    对外暴露的接口版本号
     * @return 供 springdoc 渲染的 {@link OpenAPI} 元信息
     */
    @Bean
    public OpenAPI zhiguangOpenApi(
            @Value("${zhiguang.openapi.server-urls:http://127.0.0.1:18080}") String serverUrls,
            @Value("${zhiguang.openapi.version:v1}") String version
    ) {
        List<Server> servers = Arrays.stream(serverUrls.split(","))
                .map(String::trim)
                .filter(url -> !url.isEmpty())
                .map(url -> new Server().url(url))
                .toList();

        return new OpenAPI()
                .info(new Info()
                        .title("知光知识社区 API")
                        .version(version)
                        .description("""
                                知光知识社区（zhiguang）后端 HTTP 接口契约，由 springdoc 从 Controller 自动生成。
                                
                                - 鉴权：除登录、公开 Feed 等少数接口外，均需在请求头携带 `Authorization: Bearer <accessToken>`；
                                  点击右上角 Authorize 填入令牌后，Try it out 会自动附带。
                                - 错误响应：统一为 `{"code": "<错误码或状态码>", "message": "<提示>"}`。
                                - 文档入口：Swagger UI `/swagger-ui/index.html`，原始契约 `/v3/api-docs`。
                                
                                更完整的字段语义、错误码清单与 curl 示例见仓库 `docs/API interface/` 下的模块文档。
                                """)
                        .contact(new Contact().name("zhiguang 团队")))
                .servers(servers)
                .components(new Components().addSecuritySchemes(BEARER_SCHEME_NAME,
                        new SecurityScheme()
                                .type(SecurityScheme.Type.HTTP)
                                .scheme("bearer")
                                .bearerFormat("JWT")
                                .description("登录后获得的 accessToken，直接填入即可，无需加 Bearer 前缀")))
                // 全局默认要求鉴权：公开接口实际放行，仅影响文档上的锁标提示与令牌注入
                .addSecurityItem(new SecurityRequirement().addList(BEARER_SCHEME_NAME));
    }
}
