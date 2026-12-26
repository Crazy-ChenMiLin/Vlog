package com.tongji.agentworkspace.api;

import com.tongji.auth.tokenservice.JwtService;
import org.springframework.http.HttpStatus;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.server.ResponseStatusException;

final class WorkspaceActor {
    private WorkspaceActor() {
    }

    static long requireId(Jwt jwt, JwtService jwtService) {
        if (jwt != null && "access".equals(jwtService.extractTokenType(jwt))) {
            try {
                long actorId = jwtService.extractUserId(jwt);
                if (actorId > 0) {
                    return actorId;
                }
            } catch (IllegalArgumentException ignored) {
                // Malformed identity claims are not authenticated workspace actors.
            }
        }
        throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请先登录");
    }
}
