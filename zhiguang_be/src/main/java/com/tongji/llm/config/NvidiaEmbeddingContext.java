package com.tongji.llm.config;

import java.util.function.Supplier;

/**
 * 传递当前线程的 NVIDIA Embedding {@code input_type} 上下文（{@code passage} 或 {@code query}）。
 */
public final class NvidiaEmbeddingContext {

    public static final String PASSAGE = "passage";
    public static final String QUERY = "query";

    private static final ThreadLocal<String> INPUT_TYPE = new ThreadLocal<>();

    private NvidiaEmbeddingContext() {
    }

    /**
     * 在指定 {@code inputType} 上下文中执行回调，并在结束后恢复原有上下文。
     */
    public static <T> T withInputType(String inputType, Supplier<T> action) {
        String previous = INPUT_TYPE.get();
        INPUT_TYPE.set(inputType);
        try {
            return action.get();
        } finally {
            if (previous == null) {
                INPUT_TYPE.remove();
            } else {
                INPUT_TYPE.set(previous);
            }
        }
    }

    /**
     * 在指定 {@code inputType} 上下文中执行无返回值操作，并在结束后恢复原有上下文。
     */
    public static void runWithInputType(String inputType, Runnable action) {
        withInputType(inputType, () -> {
            action.run();
            return null;
        });
    }

    /**
     * 返回当前线程绑定的 {@code input_type}；未显式指定时默认按 {@code query} 处理。
     */
    public static String currentInputType() {
        String value = INPUT_TYPE.get();
        return value == null ? QUERY : value;
    }
}
