package com.tongji.recommendation.constant;

import java.time.Duration;
import java.util.List;

public final class RecommendationConstant {
    public static final String SNAPSHOT_KEY_PREFIX = "feed:recommended:";
    public static final String RELATED_SNAPSHOT_KEY_PREFIX = "feed:related:";
    public static final int RELATED_AUTHOR_LIMIT = 20;
    public static final int RELATED_TAG_LIMIT = 80;
    public static final int RELATED_SNAPSHOT_LIMIT = 180;
    public static final Duration SNAPSHOT_TTL = Duration.ofMinutes(15);
    public static final int FOLLOWING_LIMIT = 200;
    public static final int CANDIDATE_LIMIT = 120;
    public static final List<String> POPULARITY_METRICS = List.of("like", "fav");
    public static final double FOLLOWING_BOOST = 5;
    public static final double FAVORITE_POPULARITY_WEIGHT = 2;
    public static final double FRESHNESS_WEIGHT = 2;
    public static final String FAVORITE_INDEX_KEY_PREFIX = "feed:favorite-interest:";
    public static final Duration FAVORITE_LOOKBACK = Duration.ofDays(30);
    public static final int FAVORITE_INDEX_LIMIT = 50;
    public static final double TAG_MATCH_WEIGHT = 2;
    public static final int TAG_MATCH_WEIGHT_LIMIT = 3;
    public static final String CURSOR_PATTERN =
            "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[1-9][0-9]{0,5}$";

    private RecommendationConstant() {}
}
