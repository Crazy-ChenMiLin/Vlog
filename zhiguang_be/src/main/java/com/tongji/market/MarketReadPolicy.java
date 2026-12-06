package com.tongji.market;

import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class MarketReadPolicy {
    private final MarketRepository repository;
    private final MarketProperties properties;

    public record GoodsView(String id, String postId, String sellerId, Long priceFen, Integer totalStock,
                            String status) {
        static GoodsView from(MarketRepository.Goods goods) {
            return new GoodsView(Long.toString(goods.id()), Long.toString(goods.postId()),
                    Long.toString(goods.sellerId()), goods.priceFen(), goods.totalStock(), goods.status());
        }
    }

    public record GoodsApplyView(String id, String goodsId, Long requestedPriceFen, Integer requestedTotalStock,
                                 String applyReason, String attachmentUrl, String status, String rejectReason) {
        static GoodsApplyView from(MarketRepository.GoodsApply apply) {
            return new GoodsApplyView(Long.toString(apply.id()), Long.toString(apply.goodsId()),
                    apply.requestedPriceFen(), apply.requestedTotalStock(),
                    apply.applyReason(), apply.attachmentUrl(), apply.status(),
                    apply.rejectReason());
        }
    }

    public record Access(boolean paid, boolean canRead, boolean hasRight, boolean canApply,
                         GoodsView goods, GoodsApplyView goodsApply) {}

    public Access access(long postId, long authorId, Long userId, boolean publishedPublic) {
        boolean author = userId != null && userId == authorId;
        MarketRepository.Goods goods = repository.listingForPost(postId);
        boolean paid = goods != null && goods.paidContent();
        boolean entitled = paid && userId != null && repository.hasEntitlement(postId, userId);
        MarketRepository.GoodsApply apply = author && goods != null ? repository.latestApplication(goods.id()) : null;
        return new Access(paid, author || (paid ? entitled : publishedPublic), entitled,
                properties.isEnabled() && author && publishedPublic && !paid,
                goods == null || (!paid && !author) ? null : GoodsView.from(goods),
                apply == null ? null : GoodsApplyView.from(apply));
    }

    public boolean isPaid(long postId) {
        MarketRepository.Goods goods = repository.listingForPost(postId);
        return goods != null && goods.paidContent();
    }

    public boolean canReadPaid(long postId, Long userId) {
        MarketRepository.Goods goods = repository.listingForPost(postId);
        return goods == null || !goods.paidContent()
                || (userId != null && (userId == goods.sellerId() || repository.hasEntitlement(postId, userId)));
    }
}
