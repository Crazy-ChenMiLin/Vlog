package com.tongji.agentworkspace.config;

import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

@Getter
@Setter
@Component
@ConfigurationProperties(prefix = "agent-workspace.projects")
public class WorkspaceProjectProperties {
    private boolean enabled;
}
