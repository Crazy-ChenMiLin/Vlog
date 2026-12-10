package com.tongji.admin.config;

import com.tongji.user.domain.User;
import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import java.util.Arrays;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 管理员配置。
 * <p>
 * 管理员身份有两种来源：
 * <ul>
 *   <li>users.role = 'ADMIN'（持久化角色）；</li>
 *   <li>配置的 user-ids / emails 白名单（用于首次部署时引导管理员）。</li>
 * </ul>
 */
@Data
@Component
@ConfigurationProperties(prefix = "zhiguang.admin")
public class AdminProperties {

    /** 逗号/分号/空格分隔的用户 ID 白名单。 */
    private String userIds = "";

    /** 逗号/分号/空格分隔的邮箱白名单。 */
    private String emails = "";

    public boolean isAdmin(User user) {
        if (user == null) {
            return false;
        }
        if (user.getId() != null && parse(userIds).contains(String.valueOf(user.getId()))) {
            return true;
        }
        return user.getEmail() != null
                && parse(emails).stream().anyMatch(email -> email.equalsIgnoreCase(user.getEmail()));
    }

    private Set<String> parse(String raw) {
        if (raw == null || raw.isBlank()) {
            return Set.of();
        }
        return Arrays.stream(raw.split("[,;\\s]+"))
                .map(String::trim)
                .filter(value -> !value.isEmpty())
                .map(value -> value.toLowerCase(Locale.ROOT))
                .collect(Collectors.toSet());
    }
}
