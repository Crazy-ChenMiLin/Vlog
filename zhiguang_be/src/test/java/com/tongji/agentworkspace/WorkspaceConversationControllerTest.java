package com.tongji.agentworkspace;

import com.tongji.agentworkspace.api.WorkspaceConversationController;
import com.tongji.agentworkspace.api.dto.ConversationSummaryResponse;
import com.tongji.agentworkspace.service.WorkspaceConversationService;
import com.tongji.auth.config.SecurityConfig;
import com.tongji.auth.tokenservice.JwtService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.oauth2.jwt.BadJwtException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Instant;
import java.util.List;

import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@WebMvcTest(controllers = WorkspaceConversationController.class)
@ActiveProfiles("test")
@Import(SecurityConfig.class)
class WorkspaceConversationControllerTest {
    private static final String ROOT = "/api/v1/agent-workspace";
    private static final Instant TIME = Instant.parse("2026-12-01T01:00:00Z");

    @Autowired private MockMvc mvc;
    @MockBean(name = "jwtDecoder") private JwtDecoder decoder;
    @MockBean private JwtService jwtService;
    @MockBean private WorkspaceConversationService conversations;

    @Test
    void rejectsAnonymousInvalidAndRefreshTokensBeforeService() throws Exception {
        when(decoder.decode("invalid")).thenThrow(new BadJwtException("invalid"));
        stubJwt("refresh", "refresh", 101L);
        mvc.perform(get(ROOT + "/conversations")).andExpect(status().isUnauthorized());
        mvc.perform(get(ROOT + "/admin/conversations")).andExpect(status().isUnauthorized());
        mvc.perform(get(ROOT + "/conversations").header("Authorization", "Bearer invalid"))
                .andExpect(status().isUnauthorized());
        mvc.perform(get(ROOT + "/conversations").header("Authorization", "Bearer refresh"))
                .andExpect(status().isUnauthorized());
        verifyNoInteractions(conversations);
    }

    @Test
    void derivesOwnerFromTwoVerifiedPrincipalsAndReturnsIsoStringTime() throws Exception {
        stubJwt("alice", "access", 101L);
        stubJwt("bob", "access", 202L);
        when(conversations.listOwned(101L)).thenReturn(List.of(new ConversationSummaryResponse("a-1", "Alice", TIME)));
        when(conversations.listOwned(202L)).thenReturn(List.of());
        mvc.perform(get(ROOT + "/conversations?ownerId=202").header("Authorization", "Bearer alice"))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", org.hamcrest.Matchers.containsString("no-store")))
                .andExpect(jsonPath("$[0].id").value("a-1")).andExpect(jsonPath("$[0].updatedAt").value(TIME.toString()));
        mvc.perform(get(ROOT + "/conversations?ownerId=101").header("Authorization", "Bearer bob"))
                .andExpect(status().isOk()).andExpect(content().json("[]"));
        verify(conversations).listOwned(101L);
        verify(conversations).listOwned(202L);
    }

    @Test
    void checksBodyAndPagingConstraints() throws Exception {
        stubJwt("alice", "access", 101L);
        mvc.perform(post(ROOT + "/conversations").header("Authorization", "Bearer alice")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\" \"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(get(ROOT + "/admin/conversations?page=0").header("Authorization", "Bearer alice"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("BAD_REQUEST"));
        mvc.perform(get(ROOT + "/admin/conversations?ownerId=no-number").header("Authorization", "Bearer alice"))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(conversations);
    }

    private void stubJwt(String token, String type, long uid) {
        Jwt jwt = Jwt.withTokenValue(token).header("alg", "RS256").subject(Long.toString(uid))
                .claim("uid", uid).claim("token_type", type).build();
        when(decoder.decode(token)).thenReturn(jwt);
        when(jwtService.extractTokenType(jwt)).thenReturn(type);
        when(jwtService.extractUserId(jwt)).thenReturn(uid);
    }
}
