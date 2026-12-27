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

import java.nio.charset.StandardCharsets;
import java.security.KeyPairGenerator;
import java.util.Base64;
import java.util.List;

import static org.mockito.Mockito.*;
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
        }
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
