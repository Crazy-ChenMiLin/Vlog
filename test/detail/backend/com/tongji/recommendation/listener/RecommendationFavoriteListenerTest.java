package com.tongji.recommendation.listener;

import com.tongji.counter.event.CounterEvent;
import com.tongji.recommendation.service.RecommendationInterestService;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;

@Tag("unit")
class RecommendationFavoriteListenerTest {
    @Test
    void listensToKnowpostFavoritesAndCancellationsOnly() {
        RecommendationInterestService interests = mock(RecommendationInterestService.class);
        try (var context = new AnnotationConfigApplicationContext()) {
            context.registerBean(RecommendationInterestService.class, () -> interests);
            context.register(RecommendationFavoriteListener.class);
            context.refresh();
            context.publishEvent(CounterEvent.of("knowpost", "11", "fav", 2, 88L, 1));
            context.publishEvent(CounterEvent.of("knowpost", "11", "fav", 2, 88L, -1));
            context.publishEvent(CounterEvent.of("knowpost", "11", "like", 1, 88L, 1));
            context.publishEvent(CounterEvent.of("comment", "12", "fav", 2, 88L, 1));
            context.publishEvent(CounterEvent.of("knowpost", "invalid", "fav", 2, 88L, 1));
        }

        verify(interests, times(2)).recordFavoriteChange(88L, 11L);
        verifyNoMoreInteractions(interests);
    }
}
