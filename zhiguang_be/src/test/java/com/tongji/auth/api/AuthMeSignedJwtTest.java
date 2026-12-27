package com.tongji.auth.api;

import com.tongji.auth.authservice.AuthService;
import com.tongji.auth.config.AuthConfiguration;
import com.tongji.auth.config.AuthProperties;
import com.tongji.auth.config.SecurityConfig;
import com.tongji.auth.pojo.response.AuthUserResponse;
import com.tongji.auth.tokenservice.JwtService;
import com.tongji.common.web.GlobalExceptionHandler;
import com.tongji.user.domain.User;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.AnnotatedBeanDefinitionReader;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.mock.web.MockServletContext;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.web.context.support.GenericWebApplicationContext;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

import com.sun.net.httpserver.HttpServer;
import org.springframework.core.io.ClassPathResource;
import org.springframework.test.web.servlet.MockMvc;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Duration;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import java.security.KeyPairGenerator;
import java.util.Base64;
import java.util.List;

import static org.mockito.Mockito.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import static org.springframework.test.web.servlet.setup.MockMvcBuilders.webAppContextSetup;

class AuthMeSignedJwtTest {
    @Test
    void signedAccessTokenResolvesRoleAndExactAccountButSignedRefreshTokenDoesNot() throws Exception {
        var generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        var keys = generator.generateKeyPair();
        var properties = new AuthProperties();
        properties.getJwt().setPrivateKey(pem("PRIVATE KEY", keys.getPrivate().getEncoded()));
        properties.getJwt().setPublicKey(pem("PUBLIC KEY", keys.getPublic().getEncoded()));
        var configuration = new AuthConfiguration(properties);
        var authService = mock(AuthService.class);
        try (var ctx = new GenericWebApplicationContext(new MockServletContext())) {
            new AnnotatedBeanDefinitionReader(ctx).register(WebConfig.class);
            ctx.registerBean("jwtDecoder", JwtDecoder.class, configuration::jwtDecoder);
            ctx.registerBean(JwtService.class, () -> new JwtService(configuration.jwtEncoder(), ctx.getBean(JwtDecoder.class), properties));
            ctx.registerBean(AuthService.class, () -> authService);
            ctx.refresh();
            var issuer = ctx.getBean(JwtService.class);
            var mvc = webAppContextSetup(ctx).apply(springSecurity()).build();

            // Adjacent Longs outside JS's exact integer range: gateway must not round these IDs.
            long first = 9_007_199_254_740_992L;
            long second = first + 1;
            when(authService.me(first)).thenReturn(user(first, "USER"));
            when(authService.me(second)).thenReturn(user(second, "ADMIN"));
            var a = issuer.issueTokenPair(User.builder().id(first).nickname("Fixture A").build());
            var b = issuer.issueTokenPair(User.builder().id(second).nickname("Fixture B").build());
            mvc.perform(get("/api/v1/auth/me").header("Authorization", "Bearer " + b.refreshToken()))
                    .andExpect(status().isUnauthorized());
            verifyNoInteractions(authService);
            mvc.perform(get("/api/v1/auth/me").header("Authorization", "Bearer " + a.accessToken()))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.id").value(first))
                    .andExpect(jsonPath("$.role").value("USER"));
            mvc.perform(get("/api/v1/auth/me").header("Authorization", "Bearer " + b.accessToken()))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.id").value(second))
                    .andExpect(jsonPath("$.role").value("ADMIN"));
            verify(authService).me(first);
            verify(authService).me(second);
            verifyNoMoreInteractions(authService);
            String gatewayDir = System.getenv("ZG_TEST_NATIVE_GATEWAY_DIR");
            if (gatewayDir != null && !gatewayDir.isBlank()) {
                verifyNativeExchange(mvc, Path.of(gatewayDir), a.accessToken(), b.accessToken(), b.refreshToken(), first);
            }
        }
    }

    private static void verifyNativeExchange(MockMvc mvc, Path gatewayDir, String ownerToken, String adminToken,
                                             String refreshToken, long ownerId) throws Exception {
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/api/v1/auth/me", exchange -> {
            try (exchange) {
                if (!"GET".equals(exchange.getRequestMethod())) {
                    exchange.sendResponseHeaders(405, -1);
                    return;
                }
                var request = get("/api/v1/auth/me");
                String header = exchange.getRequestHeaders().getFirst("Authorization");
                if (header != null) request.header("Authorization", header);
                try {
                    var response = mvc.perform(request).andReturn().getResponse();
                    byte[] body = response.getContentAsByteArray();
                    exchange.getResponseHeaders().set("Content-Type", "application/json");
                    exchange.sendResponseHeaders(response.getStatus(), body.length);
                    exchange.getResponseBody().write(body);
                } catch (Exception error) {
                    throw new IOException("Test identity endpoint failed", error);
                }
            }
        });
        server.start();
        Process child = null;
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var script = new ClassPathResource("agentworkspace/native-login-exchange-fixture.mjs").getFile();
            var process = new ProcessBuilder(System.getenv().getOrDefault("ZG_TEST_NATIVE_NODE", "node"), script.getAbsolutePath(),
                    gatewayDir.toAbsolutePath().toString(), "http://127.0.0.1:" + server.getAddress().getPort())
                    .redirectError(ProcessBuilder.Redirect.INHERIT);
            String runtime = System.getenv("ZG_TEST_NATIVE_RUNTIME_DIR");
            if (runtime != null) {
                var scratchBase = java.nio.file.Files.createDirectories(gatewayDir.getParent().resolve("trash"));
                var scratch = java.nio.file.Files.createTempDirectory(scratchBase, "signed-dsh-");
                process.directory(gatewayDir.getParent().toFile());
                process.environment().put("ZG_TEST_NATIVE_SCRATCH", scratch.toString());
                process.environment().put("TMP", scratch.toString());
                process.environment().put("TEMP", scratch.toString());
            }
            child = process.start();
            var lines = new BufferedReader(new InputStreamReader(child.getInputStream(), StandardCharsets.UTF_8));
            var ready = executor.submit(lines::readLine).get(12, TimeUnit.SECONDS);
            assertNotNull(ready, "native gateway fixture exited before readiness");
            assertTrue(ready.matches("READY http://127\\.0\\.0\\.1:[0-9]+"), "invalid native gateway fixture address");
            String origin = ready.substring(6);
            var http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).connectTimeout(Duration.ofSeconds(5)).build();
            var owner = exchange(http, origin, ownerToken);
            assertEquals(200, owner.statusCode());
            assertEquals("{\"location\":\"/accounts/u" + ownerId + "/\"}", owner.body());
            assertTrue(owner.headers().firstValue("set-cookie").orElseThrow().contains("HttpOnly"));
            var admin = exchange(http, origin, adminToken);
            assertEquals(200, admin.statusCode());
            assertEquals("{\"location\":\"/admin\"}", admin.body());
            var rejected = exchange(http, origin, refreshToken);
            assertEquals(401, rejected.statusCode());
            assertTrue(rejected.headers().firstValue("set-cookie").isEmpty());
            if (runtime != null) {
                String cookie = owner.headers().firstValue("set-cookie").orElseThrow().split(";", 2)[0];
                var page = http.send(HttpRequest.newBuilder(URI.create(origin + "/native-dsh/accounts/u" + ownerId + "/"))
                        .timeout(Duration.ofSeconds(45)).header("Cookie", cookie).GET().build(), HttpResponse.BodyHandlers.ofString());
                assertEquals(200, page.statusCode());
                assertTrue(page.body().contains("<title>DeepSeek Harness</title>"));
                var other = http.send(HttpRequest.newBuilder(URI.create(origin + "/native-dsh/accounts/u" + (ownerId + 1) + "/"))
                        .timeout(Duration.ofSeconds(8)).header("Cookie", cookie).GET().build(), HttpResponse.BodyHandlers.discarding());
                assertEquals(403, other.statusCode());
                System.out.println("Signed Zhiguang identity opened the native DSH shell; cross-account request rejected");
            }
            System.out.println("Native gateway accepted signed Zhiguang owner/admin identities and rejected the signed refresh token");
        } finally {
            if (child != null) {
                child.getOutputStream().close();
                if (!child.waitFor(5, TimeUnit.SECONDS)) child.destroyForcibly();
            }
            server.stop(0);
        }
    }

    private static HttpResponse<String> exchange(HttpClient client, String origin, String token) throws Exception {
        return client.send(HttpRequest.newBuilder(URI.create(origin + "/native-dsh/auth/exchange"))
                        .timeout(Duration.ofSeconds(8)).header("Origin", origin).header("Accept", "application/json")
                        .header("Authorization", "Bearer " + token).POST(HttpRequest.BodyPublishers.noBody()).build(),
                HttpResponse.BodyHandlers.ofString());
    }

    private static AuthUserResponse user(long id, String role) {
        return new AuthUserResponse(id, "Fixture", null, null, null, null, null, null, null, null, role, List.of());
    }

    private static ByteArrayResource pem(String kind, byte[] der) {
        var value = "-----BEGIN " + kind + "-----\n" + Base64.getEncoder().encodeToString(der) + "\n-----END " + kind + "-----\n";
        return new ByteArrayResource(value.getBytes(StandardCharsets.US_ASCII));
    }

    @Configuration(proxyBeanMethods = false)
    @EnableWebMvc
    @Import({SecurityConfig.class, AuthController.class, GlobalExceptionHandler.class})
    static class WebConfig {}
}
