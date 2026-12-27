package com.tongji.agentworkspace.config;

import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import java.net.URI;

@Getter
@Setter
@Component
@ConfigurationProperties(prefix = "agent-workspace.worker")
public class WorkspaceWorkerProperties {
    private boolean enabled;
    private URI endpoint;
    private String bearerToken;
}
