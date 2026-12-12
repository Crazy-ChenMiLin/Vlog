package com.tongji.feedback.enums;

import java.util.Arrays;

/**
 * 反馈类型 → GitHub issue label 的映射。
 */
public enum FeedbackKindEnum {
    BUG("bug", "bug"),
    FEATURE("feature", "enhancement"),
    OTHER("other", "feedback");

    private final String kind;
    private final String githubLabel;

    FeedbackKindEnum(String kind, String githubLabel) {
        this.kind = kind;
        this.githubLabel = githubLabel;
    }

    public String getKind() {
        return kind;
    }

    public String getGithubLabel() {
        return githubLabel;
    }

    /** 前端传入的 kind 转枚举，null / 未匹配时归为 OTHER。 */
    public static FeedbackKindEnum of(String kind) {
        return Arrays.stream(values())
                .filter(e -> e.kind.equals(kind))
                .findFirst()
                .orElse(OTHER);
    }
}
