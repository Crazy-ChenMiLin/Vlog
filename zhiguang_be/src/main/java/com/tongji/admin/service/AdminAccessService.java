package com.tongji.admin.service;

import com.tongji.admin.config.AdminProperties;
import com.tongji.user.domain.User;
import com.tongji.user.service.UserService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * 管理员访问控制。
 */
@Service
@RequiredArgsConstructor
public class AdminAccessService {

    private final UserService userService;
    private final AdminProperties adminProperties;

    public boolean isAdmin(User user) {
        if (user == null) {
            return false;
        }
        if (adminProperties.isAdmin(user)) {
            return true;
        }
        return userService.findRole(user.getId())
                .filter(role -> "ADMIN".equalsIgnoreCase(role))
                .isPresent();
    }

    public boolean isAdmin(Long userId) {
        if (userId == null) {
            return false;
        }
        return userService.findById(userId).map(this::isAdmin).orElse(false);
    }

    public void requireAdmin(Long userId) {
        if (!isAdmin(userId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "仅管理员可访问商品管理");
        }
    }
}
