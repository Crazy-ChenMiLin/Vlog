package com.tongji.agentworkspace.enums;

import com.fasterxml.jackson.annotation.JsonValue;

import java.util.Locale;

public enum ProjectTaskStatusEnum {
    RUNNING,
    SUCCEEDED,
    FAILED;

    @JsonValue
    public String getWireValue() {
        return name().toLowerCase(Locale.ROOT);
    }
}
