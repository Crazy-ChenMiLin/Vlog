package com.tongji.config;

import java.io.File;
import java.io.FileInputStream;
import java.util.HashMap;
import java.util.Map;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.env.EnvironmentPostProcessor;
import org.springframework.core.Ordered;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.MapPropertySource;
import org.springframework.util.StringUtils;
import org.yaml.snakeyaml.Yaml;

/**
 * Local development convenience: read Nacos credentials from the optional
 * ~/.zhiguang/backend-secrets.yml before Nacos config data is resolved.
 * Explicit environment variables always take precedence.
 */
public class LocalNacosCredentialsPostProcessor implements EnvironmentPostProcessor, Ordered {

    private static final String SOURCE_NAME = "localNacosCredentials";

    @Override
    public int getOrder() {
        return Ordered.HIGHEST_PRECEDENCE;
    }

    @Override
    public void postProcessEnvironment(ConfigurableEnvironment environment, SpringApplication application) {
        if (StringUtils.hasText(environment.getProperty("NACOS_USERNAME"))) {
            return;
        }
        File secrets = new File(System.getProperty("user.home"), ".zhiguang/backend-secrets.yml");
        if (!secrets.isFile()) {
            return;
        }
        try (FileInputStream input = new FileInputStream(secrets)) {
            Object loaded = new Yaml().load(input);
            if (!(loaded instanceof Map<?, ?> document)) {
                return;
            }
            String username = text(document.get("NACOS_USERNAME"));
            String password = text(document.get("NACOS_PASSWORD"));
            if (!StringUtils.hasText(username)) {
                username = text(document.get("rag.prompt.username"));
            }
            if (!StringUtils.hasText(password)) {
                password = text(document.get("rag.prompt.password"));
            }
            if (!StringUtils.hasText(username) || !StringUtils.hasText(password)) {
                return;
            }
            Map<String, Object> values = new HashMap<>();
            values.put("NACOS_USERNAME", username);
            values.put("NACOS_PASSWORD", password);
            environment.getPropertySources().addFirst(new MapPropertySource(SOURCE_NAME, values));
        } catch (Exception ignored) {
            // Local-only convenience; a missing or unreadable file changes nothing.
        }
    }

    private static String text(Object value) {
        return value == null ? null : value.toString();
    }
}
