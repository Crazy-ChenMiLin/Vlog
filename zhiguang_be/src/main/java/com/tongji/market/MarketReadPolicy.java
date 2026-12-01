package com.tongji.market;

import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class MarketReadPolicy {
    private final MarketRepository repository;
    private final MarketProperties properties;

    public record ListingView(String id, String postId, String sellerId, Long priceFen, Integer totalStock,
                              String status) {
        static ListingView from(MarketRepository.Listing listing) {
            return new ListingView(Long.toString(listing.id()), Long.toString(listing.postId()),
                    Long.toString(listing.sellerId()), listing.priceFen(), listing.totalStock(), listing.status());
        }
    }

    public record ApplicationView(String id, String listingId, long requestedPriceFen, Integer requestedTotalStock,
                                  String applyReason, String attachmentUrl, String status, String rejectReason) {
        static ApplicationView from(MarketRepository.Application application) {
            return new ApplicationView(Long.toString(application.id()), Long.toString(application.listingId()),
                    application.requestedPriceFen(), application.requestedTotalStock(),
                    application.applyReason(), application.attachmentUrl(), application.status(),
                    application.rejectReason());
        }
    }

    public record Access(boolean paid, boolean canRead, boolean hasEntitlement, boolean canApply,
                         ListingView listing, ApplicationView applyLine) {}

    public Access access(long postId, long authorId, Long userId, boolean publishedPublic) {
        boolean author = userId != null && userId == authorId;
        MarketRepository.Listing listing = repository.listingForPost(postId);
        boolean paid = listing != null && listing.paidContent();
        boolean entitled = paid && userId != null && repository.hasEntitlement(postId, userId);
        MarketRepository.Application application = author && listing != null ? repository.latestApplication(listing.id()) : null;
        return new Access(paid, author || (paid ? entitled : publishedPublic), entitled,
                properties.isEnabled() && author && publishedPublic && !paid,
                listing == null || (!paid && !author) ? null : ListingView.from(listing),
                application == null ? null : ApplicationView.from(application));
    }

    public boolean isPaid(long postId) {
        MarketRepository.Listing listing = repository.listingForPost(postId);
        return listing != null && listing.paidContent();
    }

    public boolean canReadPaid(long postId, Long userId) {
        MarketRepository.Listing listing = repository.listingForPost(postId);
        return listing == null || !listing.paidContent()
                || (userId != null && (userId == listing.sellerId() || repository.hasEntitlement(postId, userId)));
    }
}
