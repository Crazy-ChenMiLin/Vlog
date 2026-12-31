package com.tongji.recommendation.api;

import com.tongji.auth.config.AuthProperties;
import com.tongji.auth.config.SecurityConfig;
import com.tongji.auth.tokenservice.JwtService;
import com.tongji.knowpost.api.KnowPostController;
import com.tongji.knowpost.service.KnowPostFeedService;
import com.tongji.knowpost.service.KnowPostService;
import com.tongji.market.MarketService;
import com.tongji.recommendation.api.dto.RecommendedFeedResponse;
import com.tongji.recommendation.service.RecommendationService;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;

import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@Tag("unit")
@WebMvcTest(controllers = {KnowPostController.class, RecommendationController.class})
@ActiveProfiles("test")
@Import({SecurityConfig.class, JwtService.class, AuthProperties.class})
class RelatedFeedControllerTest {
    private static final String DETAIL = "/api/v1/knowposts/detail/123";
    private static final String RELATED = "/api/v1/knowposts/123/related";
    @Autowired private MockMvc mvc;
    @MockBean(name = "jwtDecoder") private JwtDecoder decoder;
    @MockBean private JwtEncoder encoder;
    @MockBean private KnowPostService posts;
    @MockBean private KnowPostFeedService feed;
    @MockBean private MarketService market;
    @MockBean private RecommendationService recommendations;

    @Test
    void rejectsAnonymousAndRefreshTokensForBothRoutes() throws Exception {
        stubJwt("refresh");
        for (String path : List.of(DETAIL, RELATED)) {
            mvc.perform(get(path)).andExpect(status().isUnauthorized());
            mvc.perform(get(path).header("Authorization", "Bearer refresh")).andExpect(status().isUnauthorized());
        }
        verifyNoInteractions(posts, recommendations);
    }

    @Test
    void usesAccessTokenAccountAndValidatesPageSize() throws Exception {
        stubJwt("access");
        when(recommendations.getRelatedFeed(11L, 123L, 10, null)).thenReturn(new RecommendedFeedResponse(List.of(), null));
        mvc.perform(get(RELATED).header("Authorization", "Bearer access"))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store, private"))
                .andExpect(jsonPath("$.items").isEmpty());
        mvc.perform(get(RELATED).param("size", "31").header("Authorization", "Bearer access"))
                .andExpect(status().isBadRequest());
        mvc.perform(get(DETAIL).header("Authorization", "Bearer access")).andExpect(status().isOk());
        verify(posts).getDetail(123L, 11L);
    }

    private void stubJwt(String tokenType) {
        Jwt jwt = Jwt.withTokenValue(tokenType).header("alg", "RS256").subject("11")
                .claim("uid", 11L).claim("token_type", tokenType).build();
        when(decoder.decode(tokenType)).thenReturn(jwt);
    }
}
