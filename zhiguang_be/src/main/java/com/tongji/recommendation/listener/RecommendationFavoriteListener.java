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
            try {
                interestService.recordFavoriteChange(event.getUserId(), postId);
            } catch (RuntimeException e) {
                // 兴趣索引失败不能反向阻断收藏/计数器主流程。
                org.slf4j.LoggerFactory.getLogger(RecommendationFavoriteListener.class)
                        .warn("推荐收藏事件处理失败，userId={}，postId={}", event.getUserId(), postId, e);
            }
        }
    }
}
