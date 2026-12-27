package com.tongji.auth.api;

import com.tongji.auth.authservice.AuthService;
import com.tongji.auth.tokenservice.JwtService;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.server.ResponseStatusException;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

class AuthMeAccessTokenTest {
    @Test
    void onlyAccessTokensCanResolveCurrentIdentity() {
        var service = mock(AuthService.class);
        var tokens = mock(JwtService.class);
        var controller = new AuthController(service, tokens);
        var jwt = mock(Jwt.class);

        when(tokens.extractTokenType(jwt)).thenReturn("refresh");
        assertThatThrownBy(() -> controller.me(jwt)).isInstanceOfSatisfying(ResponseStatusException.class,
                error -> org.assertj.core.api.Assertions.assertThat(error.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED));
        verifyNoInteractions(service);
        verify(tokens, never()).extractUserId(jwt);

        when(tokens.extractTokenType(jwt)).thenReturn("access");
        when(tokens.extractUserId(jwt)).thenReturn(41L);
        controller.me(jwt);
        verify(service).me(41L);
    }
}
