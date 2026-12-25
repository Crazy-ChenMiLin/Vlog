package com.tongji.recommendation.listener;

import com.tongji.counter.event.CounterEvent;
import com.tongji.recommendation.service.RecommendationInterestService;
import lombok.RequiredArgsConstructor;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
public class RecommendationFavoriteListener {
    private final RecommendationInterestService interestService;

    @EventListener
    public void onFavoriteChanged(CounterEvent event) {
        if (!"knowpost".equals(event.getEntityType()) || !"fav".equals(event.getMetric())
                || event.getUserId() <= 0 || (event.getDelta() != 1 && event.getDelta() != -1)) {
            return;
        }
        long postId;
        try {
            postId = Long.parseLong(event.getEntityId());
        } catch (NumberFormatException e) {
            return;
        }
        if (postId > 0 && Long.toString(postId).equals(event.getEntityId())) {
            interestService.recordFavoriteChange(event.getUserId(), postId);
        }
    }
}
