package com.tongji.recommendation.evaluator;

import com.tongji.knowpost.pojo.dto.KnowPostFeedCandidateDTO;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

@Tag("unit")
class RecommendationDetailEvaluatorTest {
    @Test
    void normalizesTagsAndCapsPopularityAndPersonalAffinity() {
        Instant now = Instant.parse("2026-12-31T00:00:00Z");
        var current = new KnowPostFeedCandidateDTO(1L, 7L, now, List.of(" JAVA ", "java", "Kafka"));
        var match = new KnowPostFeedCandidateDTO(2L, 7L, now, List.of("java", "kafka"));
        assertThat(RecommendationDetailEvaluator.scoreCandidate(current, match, Map.of("java", 20),
                Map.of("like", 500L, "fav", 100L), now)).isEqualTo(100);

        var partial = new KnowPostFeedCandidateDTO(3L, 8L, now.minus(7, ChronoUnit.DAYS), List.of("java", "Redis"));
        assertThat(RecommendationDetailEvaluator.scoreCandidate(current, partial, Map.of("java", 1),
                Map.of("like", -2L, "fav", 0L), now)).isCloseTo(50.0 / 3 + 5 + 2.5, within(0.0001));
    }

    @Test
    void defersThirdPostsFromEachAuthorUntilAfterTopSix() {
        var ranked = List.of(candidate(1, 1), candidate(2, 1), candidate(3, 1), candidate(4, 2),
                candidate(5, 2), candidate(6, 2), candidate(7, 3), candidate(8, 4), candidate(9, 5));
        assertThat(RecommendationDetailEvaluator.diversifyAuthors(ranked)).containsExactly(1L, 2L, 4L, 5L, 7L, 8L, 3L, 6L, 9L);
        assertThat(RecommendationDetailEvaluator.diversifyAuthors(ranked.subList(0, 3))).containsExactly(1L, 2L);
    }

    private KnowPostFeedCandidateDTO candidate(long id, long author) {
        return new KnowPostFeedCandidateDTO(id, author, Instant.EPOCH, List.of());
    }
}
