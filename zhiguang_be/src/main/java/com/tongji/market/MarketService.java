package com.tongji.market;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.tongji.common.id.IdService;
import com.tongji.knowpost.mapper.KnowPostMapper;
import com.tongji.knowpost.pojo.entity.KnowPost;
import com.tongji.knowpost.service.KnowPostService;
import com.tongji.relation.outbox.OutboxMapper;
import com.tongji.storage.OssStorageService;
import com.tongji.user.mapper.UserMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.net.URI;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Objects;

@Service
@Slf4j
public class MarketService {
    private final MarketRepository repository;
    private final MarketProperties properties;
    private final ApprovalGatewayClient approvalGateway;
    private final NowpayMarketClient nowpay;
    private final KnowPostMapper posts;
    private final KnowPostService knowPostService;
    private final UserMapper users;
    private final OssStorageService storage;
    private final IdService ids;
    private final ObjectMapper json;
    private final OutboxMapper outbox;
    private final TransactionTemplate transaction;

    public MarketService(MarketRepository repository, MarketProperties properties, ApprovalGatewayClient approvalGateway,
                         NowpayMarketClient nowpay, KnowPostMapper posts, KnowPostService knowPostService, UserMapper users,
                         OssStorageService storage, IdService ids, ObjectMapper json, OutboxMapper outbox,
                         PlatformTransactionManager manager) {
        this.repository = repository;
        this.properties = properties;
        this.approvalGateway = approvalGateway;
        this.nowpay = nowpay;
        this.posts = posts;
        this.knowPostService = knowPostService;
        this.users = users;
        this.storage = storage;
        this.ids = ids;
        this.json = json;
        this.outbox = outbox;
        this.transaction = new TransactionTemplate(manager);
    }

    public record MyWorkItem(String postId, String title, String visible, LocalDateTime publishTime,
                              String listingStatus, String listingStatusLabel, Long priceFen,
                              String approvalStatus, String approvalStatusLabel, String rejectReason,
                              Long requestedPriceFen, boolean canApply) {}

    public record MyWorkPage(List<MyWorkItem> items, long total, int page, int size) {}

    public record MyApplicationItem(String id, String listingId, String postId, String title,
                                    long requestedPriceFen, Integer requestedTotalStock,
                                    String approvalStatus, String approvalStatusLabel, String rejectReason,
                                    String listingStatus, String listingStatusLabel,
                                    Long finalPriceFen, LocalDateTime createdAt, LocalDateTime updatedAt) {}

    public record MyApplicationPage(List<MyApplicationItem> items, long total, int page, int size) {}

    public record MyOrderItem(String id, String orderNo, String listingId, String postId, String title,
                              String sellerId, String sellerNickname, long amountFen,
                              String status, String statusLabel,
                              String purchaseUrl, String purchaseQrCode, String alipayTradeNo,
                              OffsetDateTime expiresAt, OffsetDateTime paidAt, OffsetDateTime createdAt,
                              boolean hasEntitlement, String listingStatus) {}

    public record MyOrderPage(List<MyOrderItem> items, long total, int page, int size,
                               long paidCount, long purchasedCount, long paidTotalFen) {}

    private static final Map<String, String> APPROVAL_LABELS = Map.of(
            "PENDING_NOTIFY", "待提交审核",
            "PENDING_APPROVAL", "审核中",
            "APPROVED", "已通过",
            "REJECTED", "已拒绝");

    private static final Map<String, String> LISTING_LABELS = Map.of(
            "UNLISTED", "未上架",
            "ON_SALE", "在售",
            "OFF_SALE", "已停售");

    private static final Map<String, String> ORDER_LABELS = Map.of(
            "PENDING_PAYMENT", "待支付",
            "PAID", "已支付",
            "CLOSED", "已关闭");

    private static final java.util.Set<String> NOTICE_EVENTS = java.util.Set.of(
            "APPROVAL_APPROVED",
            "APPROVAL_REJECTED",
            "ORDER_PAID");

    public record OrderView(String orderNo, String listingId, String buyerId, String sellerId, long amountFen,
                            String status, String purchaseUrl, String purchaseQrCode, String alipayTradeNo,
                            OffsetDateTime expiresAt, OffsetDateTime paidAt, OffsetDateTime createdAt,
                            boolean hasEntitlement, String paymentMessage) {}

    /**
     * 我的申请列表：申请（审批状态）+ 商品（上架状态）两列状态，支持按状态与标题筛选。
     */
    public MyApplicationPage myApplications(long sellerId, String approvalStatus, String listingStatus,
                                            String keyword, int page, int size) {
        String approval = normalizeStatus(approvalStatus, APPROVAL_LABELS.keySet(), "approvalStatus");
        String listing = normalizeStatus(listingStatus, LISTING_LABELS.keySet(), "listingStatus");
        String kw = keyword == null || keyword.isBlank() ? null : keyword.trim();
        int safePage = Math.max(page, 1);
        int safeSize = Math.min(Math.max(size, 1), 100);
        int offset = (safePage - 1) * safeSize;

        List<MyApplicationItem> items = repository
                .listMyApplications(sellerId, approval, listing, kw, safeSize, offset)
                .stream()
                .map(a -> new MyApplicationItem(
                        String.valueOf(a.id()),
                        String.valueOf(a.listingId()),
                        String.valueOf(a.postId()),
                        a.title(),
                        a.requestedPriceFen(),
                        a.requestedTotalStock(),
                        a.approvalStatus(),
                        APPROVAL_LABELS.getOrDefault(a.approvalStatus(), a.approvalStatus()),
                        a.rejectReason(),
                        a.listingStatus(),
                        LISTING_LABELS.getOrDefault(a.listingStatus(), a.listingStatus()),
                        a.finalPriceFen(),
                        a.createdAt(),
                        a.updatedAt()))
                .toList();
        long total = repository.countMyApplications(sellerId, approval, listing, kw);
        return new MyApplicationPage(items, total, safePage, safeSize);
    }

    /**
     * 我的购买（订单列表）：按买家维度分页查询，支持按订单状态与知文标题/订单号筛选。
     */
    public MyOrderPage myOrders(long buyerId, String status, String keyword, int page, int size) {
        String normalizedStatus = normalizeStatus(status, ORDER_LABELS.keySet(), "status");
        String kw = keyword == null || keyword.isBlank() ? null : keyword.trim();
        int safePage = Math.max(page, 1);
        int safeSize = Math.min(Math.max(size, 1), 100);
        int offset = (safePage - 1) * safeSize;
        LocalDateTime now = utcNow();

        List<MyOrderItem> items = repository
                .listMyOrders(buyerId, normalizedStatus, kw, safeSize, offset)
                .stream()
                .map(o -> {
                    boolean pending = "PENDING_PAYMENT".equals(o.status());
                    boolean validLink = pending && o.purchaseUrl() != null && o.expiresAt() != null
                            && o.expiresAt().isAfter(now);
                    boolean entitled = "PAID".equals(o.status()) || o.entitlementId() != null;
                    return new MyOrderItem(
                            String.valueOf(o.id()),
                            o.orderNo(),
                            String.valueOf(o.listingId()),
                            String.valueOf(o.postId()),
                            o.title(),
                            String.valueOf(o.sellerId()),
                            o.sellerNickname(),
                            o.amountFen(),
                            o.status(),
                            ORDER_LABELS.getOrDefault(o.status(), o.status()),
                            validLink ? o.purchaseUrl() : null,
                            validLink ? o.purchaseQrCode() : null,
                            o.alipayTradeNo(),
                            utc(o.expiresAt()),
                            utc(o.paidAt()),
                            utc(o.createdAt()),
                            entitled,
                            o.listingStatus());
                })
                .toList();
        long total = repository.countMyOrders(buyerId, normalizedStatus, kw);
        var stats = repository.orderStats(buyerId);
        return new MyOrderPage(items, total, safePage, safeSize,
                stats.paidCount(), stats.purchasedCount(), stats.paidTotalFen());
    }


    /**
     * 我的作品列表：发布是发布，申请上架是独立动作，这里给出可申请/已在流程中的状态。
     */
    public List<MyWorkItem> myWorks(long userId) {
        return repository.listMyWorks(userId).stream().map(this::toWorkItem).toList();
    }

    /**
     * 商品申请页的分页版本；page/size 由前端传入，返回总数与当前页。
     */
    public MyWorkPage myWorks(long userId, int page, int size) {
        int safePage = Math.max(1, Math.min(page, 10_000));
        int safeSize = Math.max(1, Math.min(size, 100));
        long total = repository.countMyWorks(userId);
        List<MyWorkItem> items = repository.listMyWorks(userId, safeSize, (safePage - 1) * safeSize)
                .stream()
                .map(this::toWorkItem)
                .toList();
        return new MyWorkPage(items, total, safePage, safeSize);
    }

    private MyWorkItem toWorkItem(MarketRepository.MyWork w) {
        return new MyWorkItem(
                String.valueOf(w.postId()),
                w.title(),
                w.visible(),
                w.publishTime(),
                w.listingStatus(),
                w.listingStatus() == null ? null : LISTING_LABELS.getOrDefault(w.listingStatus(), w.listingStatus()),
                w.priceFen(),
                w.approvalStatus(),
                w.approvalStatus() == null ? null : APPROVAL_LABELS.getOrDefault(w.approvalStatus(), w.approvalStatus()),
                w.rejectReason(),
                w.requestedPriceFen(),
                w.approvalStatus() == null || "REJECTED".equals(w.approvalStatus()));
    }

    /**
     * 待处理申请数：待提交审核 + 审核中，用于导航角标。
     */
    public long pendingApplicationCount(long sellerId) {
        return repository.countMyApplications(sellerId, "PENDING_NOTIFY", null, null)
                + repository.countMyApplications(sellerId, "PENDING_APPROVAL", null, null);
    }

    private String normalizeStatus(String value, java.util.Set<String> allowed, String field) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String normalized = value.trim().toUpperCase();
        if (!allowed.contains(normalized)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "不支持的 " + field + ": " + value);
        }
        return normalized;
    }

    public record ListingStatusView(String id, String postId, String status, LocalDateTime updatedAt) {}
    public record ApplicationRules(boolean available, long minPriceFen, long maxPriceFen) {}
    public record NoticePage(List<MarketRepository.Notice> items, long total, long unreadCount,
                             String lastReadId, int page, int size) {}
    public record NoticeStatus(long unreadCount, String lastReadId) {}

    List<MarketRepository.Notice> nextNotice(long viewer, long after) {
        return repository.nextNotice(viewer, Math.max(after, 0));
    }

    /** 消息中心：倒序分页 + 条件筛选 + 总条数 + 未读数 + 已读位置。 */
    NoticePage notices(long viewer, int page, int size) {
        return notices(viewer, null, null, null, page, size);
    }

    NoticePage notices(long viewer, String event, Boolean unreadOnly, String keyword, int page, int size) {
        String normalizedEvent = normalizeStatus(event, NOTICE_EVENTS, "event");
        boolean onlyUnread = Boolean.TRUE.equals(unreadOnly);
        String kw = keyword == null || keyword.isBlank() ? null : keyword.trim();
        int safeSize = Math.min(Math.max(size, 1), 50);
        int safePage = Math.max(page, 1);
        long offset = (long) (safePage - 1) * safeSize;
        return new NoticePage(
                repository.listNotices(viewer, normalizedEvent, onlyUnread, kw, offset, safeSize),
                repository.countNotices(viewer, normalizedEvent, onlyUnread, kw),
                repository.countUnreadNotices(viewer),
                Long.toString(repository.noticeLastReadId(viewer)),
                safePage,
                safeSize);
    }

    NoticeStatus noticeStatus(long viewer) {
        return new NoticeStatus(repository.countUnreadNotices(viewer),
                Long.toString(repository.noticeLastReadId(viewer)));
    }

    /** 推进已读位置；null 表示全部标记为已读（取当前最新一条的 id）。 */
    NoticeStatus markNoticesRead(long viewer, Long lastReadId) {
        long target = lastReadId == null ? latestNoticeId(viewer) : Math.max(lastReadId, 0);
        if (target > 0) repository.markNoticesRead(viewer, target);
        return noticeStatus(viewer);
    }

    private long latestNoticeId(long viewer) {
        List<MarketRepository.Notice> latest = repository.listNotices(viewer, 0, 1);
        if (latest.isEmpty()) return 0;
        try {
            return Long.parseLong(latest.get(0).id());
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    public ApplicationRules applicationRules() {
        long min = properties.getMinPriceFen();
        long max = properties.getMaxPriceFen();
        boolean available = properties.isEnabled() && min > 0 && max >= min
                && approvalGateway.isConfigured() && storage.privateContentEnabled();
        if (available) {
            try {
                frontendOrigin();
            } catch (IllegalArgumentException | ResponseStatusException e) {
                available = false;
            }
        }
        return new ApplicationRules(available, min, max);
    }

    public void requireApplicationAvailability() {
        if (!applicationRules().available()) throw error(HttpStatus.SERVICE_UNAVAILABLE, "收费申请暂未开放");
    }

    public MarketReadPolicy.ApplicationView publishAndApply(long postId, long authorId, MarketApplyRequest request) {
        return submit(postId, authorId, request, true);
    }

    MarketReadPolicy.ApplicationView apply(long postId, long authorId, MarketApplyRequest request) {
        return submit(postId, authorId, request, false);
    }

    private MarketReadPolicy.ApplicationView submit(long postId, long authorId, MarketApplyRequest request, boolean publish) {
        ApplicationRules rules = applicationRules();
        if (!rules.available()) throw error(HttpStatus.SERVICE_UNAVAILABLE, "收费申请暂未开放");
        long price = request.requestedPriceFen();
        if (price < rules.minPriceFen() || price > rules.maxPriceFen()) {
            throw error(HttpStatus.BAD_REQUEST, "售价超出允许范围");
        }
        String reason = request.applyReason().strip();
        if (reason.length() < 5 || reason.length() > 500) {
            throw error(HttpStatus.BAD_REQUEST, "申请理由须为 5 至 500 字");
        }
        String attachment = request.attachmentUrl().strip();
        KnowPost ownedPost = posts.findById(postId);
        if (ownedPost == null || ownedPost.getCreatorId() != authorId) {
            throw error(HttpStatus.FORBIDDEN, "只有作者可以提交收费申请");
        }
        storage.verifySaleAttachment(postId, attachment);
        Integer stock = request.requestedTotalStock();
        MarketApplyRequest validated = new MarketApplyRequest(price, stock, reason, attachment);
        String frontend = frontendOrigin();
        long applicationId = transaction.execute(ignored -> {
            KnowPost post = posts.findByIdForUpdate(postId);
            if (post == null || post.getCreatorId() != authorId || !"public".equals(post.getVisible())) {
                throw error(HttpStatus.FORBIDDEN, "只有公开已发布知文的作者可以申请");
            }
            if (!isPublicPost(post) && !(publish && "draft".equals(post.getStatus()))) {
                throw error(HttpStatus.CONFLICT, "知文发布后才能提交收费申请");
            }
            if (!OssStorageService.isPrivatePostContent(postId, post.getContentObjectKey())) {
                throw error(HttpStatus.CONFLICT, "该知文正文尚未迁移至私有存储，请从知文详情页的“单篇收费”入口重试");
            }
            if ("draft".equals(post.getStatus())) knowPostService.publish(authorId, postId);
            MarketRepository.Listing listing = repository.listingForPost(postId);
            if (listing == null) {
                long listingId = ids.nextId();
                repository.insertListing(listingId, postId, authorId);
                logTransition(listingId, "LISTING", listingId, "LISTING_CREATED",
                        null, "UNLISTED", "USER", authorId, null);
                listing = repository.listingForPost(postId);
            }
            listing = repository.listing(listing.id(), true);
            if (listing.paidContent()) throw error(HttpStatus.CONFLICT, "该知文已开通单篇付费");
            MarketRepository.Application existing = repository.latestApplication(listing.id());
            if (existing != null && isPending(existing)) return existing.id();
            long id = ids.nextId();
            ObjectNode submission = json.createObjectNode().put("external_id", Long.toString(id));
            var account = users.findById(authorId);
            String nickname = account == null ? null : account.getNickname();
            submission.putObject("applicant").put("id", Long.toString(authorId))
                    .put("name", nickname == null || nickname.isBlank() ? Long.toString(authorId) : nickname);
            submission.putObject("fields")
                    .put("post_title", post.getTitle()).put("post_url", frontend + "/post/" + postId)
                    .put("requested_price_fen", price).put("application_id", Long.toString(id))
                    .put("apply_reason", reason).put("attachment_url", attachment)
                    .put("billing_mode", "ONE_TIME").put("total_stock", stock == null ? "不限量" : stock.toString());
            repository.insertApplication(id, listing.id(), validated, submission.toString(), post.getContentObjectKey());
            logTransition(listing.id(), "APPLY_LINE", id, "APPLY_SUBMITTED", null,
                    "PENDING_NOTIFY", "USER", authorId, null);
            return id;
        });
        submitApplication(applicationId, false);
        return MarketReadPolicy.ApplicationView.from(requireApplication(applicationId));
    }

    boolean receive(String timestamp, String signature, byte[] body) {
        ApprovalGatewayClient.Decision decision = approvalGateway.verify(timestamp, signature, body);
        MarketRepository.Application application = requireApplication(decision.applicationId());
        MarketRepository.Listing listing = requireListing(application.listingId(), false);
        validateDecision(decision, application, listing);
        if (!isPending(application)) return true;
        if ("PENDING_NOTIFY".equals(application.status())) {
            // The gateway can send the result before the submission response is committed.
            throw error(HttpStatus.SERVICE_UNAVAILABLE, "审批单号尚未落库，请稍后重试");
        }
        if ("rejected".equals(decision.status())) {
            String reason = decision.rejectReason() == null ? "审批驳回" : decision.rejectReason();
            return finish(decision, listing, null, reason);
        }
        String productId = decision.productId();
        if (productId == null || !productId.matches("[A-Za-z0-9_-]{1,128}")) {
            return finish(decision, listing, null, "审批未回填有效的即刻收商品 ID");
        }
        if (repository.productBoundElsewhere(productId, listing.id())) {
            return finish(decision, listing, null, "即刻收商品已绑定其他知文");
        }
        NowpayMarketClient.VerifiedProduct product = nowpay.verifyProduct(productId, application.requestedPriceFen(), null);
        if (product.error() != null) return finish(decision, listing, null, product.error());
        // Storage validation is performed before the transaction. The exact object key is rechecked under lock.
        String storageIssue = storage.marketReadinessIssue(listing.postId(), application.contentObjectKey());
        try {
            return finish(decision, listing, product.skuId(), storageIssue);
        } catch (DuplicateKeyException e) {
            if (!repository.productBoundElsewhere(productId, listing.id())) throw e;
            return finish(decision, listing, null, "即刻收商品已绑定其他知文");
        }
    }

    private boolean finish(ApprovalGatewayClient.Decision decision, MarketRepository.Listing listing,
                           String skuId, String issue) {
        return transaction.execute(ignored -> {
            repository.lockPost(listing.postId());
            MarketRepository.Listing lockedListing = requireListing(listing.id(), true);
            MarketRepository.Application application = requireApplication(decision.applicationId());
            validateDecision(decision, application, lockedListing);
            if (!isPending(application)) return true;
            KnowPost post = posts.findById(listing.postId());
            String reason = issue;
            if (reason == null && (!"UNLISTED".equals(lockedListing.status()) || !isPublicPost(post)
                    || !Objects.equals(application.contentObjectKey(), post.getContentObjectKey()))) {
                reason = "知文状态或正文已变化，请重新提交申请";
            }
            if (reason == null) {
                repository.activate(listing.id(), decision.productId(), skuId, application);
                repository.finishApplication(application.id(), decision.approvalId(), decision.productId(), "APPROVED", null);
                logTransition(listing.id(), "APPLY_LINE", application.id(), "APPROVAL_APPROVED",
                        "PENDING_APPROVAL", "APPROVED", "GATEWAY", null, null);
                logTransition(listing.id(), "LISTING", listing.id(), "LISTING_ACTIVATED",
                        "UNLISTED", "ON_SALE", "GATEWAY", null, null);
                listingChanged(listing.postId());
            } else {
                repository.finishApplication(application.id(), decision.approvalId(), null, "REJECTED", reason);
                logTransition(listing.id(), "APPLY_LINE", application.id(), "APPROVAL_REJECTED",
                        "PENDING_APPROVAL", "REJECTED", "GATEWAY", null, reason);
            }
            return false;
        });
    }

    OrderView order(long listingId, long buyerId) {
        requireEnabled();
        MarketRepository.Listing currentListing = requireListing(listingId, false);
        validateOrderEligibility(currentListing, buyerId);
        MarketRepository.Order previousOrder = repository.pendingOrder(listingId, buyerId);
        if (previousOrder == null) {
            // Check the supplier before reserving stock. A known unavailable product must not consume a slot.
            String decision = nowpay.accessDecision(currentListing.nowpayProductId(), buyerId);
            if ("ALLOW".equals(decision)) throw error(HttpStatus.CONFLICT, "即刻收已记录该买家的阅读权益");
            if (!"PURCHASE_REQUIRED".equals(decision)) throw error(HttpStatus.CONFLICT, "即刻收暂未开放此商品的购买入口");
            NowpayMarketClient.VerifiedProduct product = nowpay.verifyProduct(currentListing.nowpayProductId(),
                    currentListing.priceFen(), currentListing.nowpaySkuId());
            if (product.error() != null) throw error(HttpStatus.CONFLICT, product.error());
        }
        MarketRepository.Order order = transaction.execute(ignored -> {
            MarketRepository.Listing listing = requireListing(listingId, true);
            validateOrderEligibility(listing, buyerId);
            MarketRepository.Order existing = repository.pendingOrder(listingId, buyerId);
            if (existing != null) return existing;
            if (listing.totalStock() != null && repository.occupied(listingId) >= listing.totalStock()) {
                throw error(HttpStatus.CONFLICT, "限售名额已售完或正在支付，请稍后查看");
            }
            long id = ids.nextId();
            repository.insertOrder(id, listing, buyerId, frontendOrigin() + "/post/" + listing.postId() + "?marketOrder=" + id);
            logTransition(listingId, "ORDER_LINE", id, "ORDER_CREATED", null,
                    "PENDING_PAYMENT", "USER", buyerId, null);
            return repository.findOrder(Long.toString(id), false);
        });
        if (order.purchaseUrl() != null && order.expiresAt() != null && order.expiresAt().isAfter(utcNow())) {
            return view(order, null);
        }
        if (order.purchaseUrl() != null) {
            // 链接已过期：先查一次即刻收防漏单，未付则关闭旧订单并重新下单生成新二维码
            OrderView settled = settleExpiredOrder(order, buyerId);
            if (settled != null) return settled;
            return order(listingId, buyerId);
        }
        if (!"ON_SALE".equals(requireListing(listingId, false).status())) {
            return view(order, "该知文已停止新增购买入口");
        }
        try {
            if (previousOrder != null) {
                String decision = nowpay.accessDecision(order.nowpayProductId(), buyerId);
                if ("ALLOW".equals(decision)) {
                    MarketRepository.Order updated = reconcile(order, buyerId);
                    return view(updated, "PAID".equals(updated.status()) ? null : "即刻收已有阅读权益，正在核对原交易");
                }
                if (!"PURCHASE_REQUIRED".equals(decision)) return view(order, "即刻收暂未开放此商品的购买入口");
                NowpayMarketClient.VerifiedProduct product = nowpay.verifyProduct(order.nowpayProductId(),
                        order.amountFen(), order.nowpaySkuId());
                if (product.error() != null) return view(order, product.error());
            }
            repository.recordPurchaseLink(order, nowpay.create(order));
        } catch (ResponseStatusException e) {
            log.warn("购买入口暂未就绪 orderNo={} status={}", order.orderNo(), e.getStatusCode());
            return view(order, "购买入口正在准备，请稍后继续支付");
        }
        return view(requireOrder(order.orderNo(), buyerId), null);
    }

    private void validateOrderEligibility(MarketRepository.Listing listing, long buyerId) {
        if (!"ON_SALE".equals(listing.status()) || !isPublicPost(posts.findById(listing.postId()))) {
            throw error(HttpStatus.CONFLICT, "该知文当前不可购买");
        }
        if (listing.sellerId() == buyerId) throw error(HttpStatus.FORBIDDEN, "作者已可以阅读自己的知文");
        if (repository.hasEntitlement(listing.postId(), buyerId)) {
            throw error(HttpStatus.CONFLICT, "已拥有此知文的永久阅读权");
        }
    }

    OrderView readOrder(String orderNo, long buyerId) {
        return view(requireOrder(orderNo, buyerId), null);
    }

    OrderView refresh(String orderNo, long buyerId) {
        MarketRepository.Order order = requireOrder(orderNo, buyerId);
        boolean expired = "PENDING_PAYMENT".equals(order.status()) && order.purchaseUrl() != null
                && order.expiresAt() != null && !order.expiresAt().isAfter(utcNow());
        if (expired) {
            OrderView settled = settleExpiredOrder(order, buyerId);
            if (settled != null) return settled;
            return view(requireOrder(orderNo, buyerId), "付款链接已过期，请重新发起购买");
        }
        try {
            return view(reconcile(order, buyerId), null);
        } catch (ResponseStatusException e) {
            if (!e.getStatusCode().is5xxServerError()) throw e;
            return view(requireOrder(orderNo, buyerId), "暂未确认付款结果，请稍后查看");
        }
    }

    /**
     * 处理付款链接已过期的待支付订单：先查一次即刻收（防止「实际已付款但回调丢失」漏单），
     * 未支付则把订单置为 CLOSED 并返回 null（调用方据此重新下单生成新二维码）。
     * 即刻收暂不可用时不关单，维持「核对交易」提示。
     */
    private OrderView settleExpiredOrder(MarketRepository.Order order, long buyerId) {
        try {
            MarketRepository.Order reconciled = reconcile(order, buyerId);
            if (!"PENDING_PAYMENT".equals(reconciled.status())) {
                return view(reconciled, null);
            }
        } catch (ResponseStatusException e) {
            if (e.getStatusCode().is5xxServerError()) {
                return view(order, "暂未确认付款结果，请稍后查看");
            }
        }
        repository.closeOrder(order.id(), "CLOSED");
        logTransition(order.listingId(), "ORDER_LINE", order.id(), "ORDER_EXPIRED",
                "PENDING_PAYMENT", "CLOSED", "SYSTEM", null, "付款链接过期未支付，订单关闭");
        return null;
    }

    private MarketRepository.Order reconcile(MarketRepository.Order order, Long actor) {
        if (!"PENDING_PAYMENT".equals(order.status())) return order;
        NowpayMarketClient.PurchaseResult result = nowpay.query(order);
        if (!"SUCCESS".equals(result.status()) || !"ALLOW".equals(nowpay.accessDecision(order.nowpayProductId(), order.buyerId()))) {
            return order;
        }
        return transaction.execute(ignored -> {
            MarketRepository.Order locked = repository.findOrder(order.orderNo(), true);
            if (!"PENDING_PAYMENT".equals(locked.status())) return locked;
            MarketRepository.Listing listing = requireListing(locked.listingId(), false);
            repository.markPaid(locked.id(), result.tradeNo());
            repository.grant(ids.nextId(), listing.postId(), locked);
            logTransition(listing.id(), "ORDER_LINE", locked.id(), "ORDER_PAID", "PENDING_PAYMENT",
                    "PAID", actor == null ? "JOB" : "USER", actor, null);
            return repository.findOrder(order.orderNo(), false);
        });
    }

    ListingStatusView changeListingStatus(long id, long actor, String status) {
        if (!properties.isListingStatusEnabled()) throw error(HttpStatus.NOT_FOUND, "商品状态操作暂未开放");
        MarketRepository.Listing listing = requireListing(id, false);
        if (listing.sellerId() != actor) {
            throw error(HttpStatus.FORBIDDEN, "没有修改该商品状态的权限");
        }
        if (!listing.paidContent()) throw error(HttpStatus.CONFLICT, "商品必须先通过审批上架");
        if ("ON_SALE".equals(status)) {
            NowpayMarketClient.VerifiedProduct product = nowpay.verifyProduct(listing.nowpayProductId(),
                    listing.priceFen(), listing.nowpaySkuId());
            if (product.error() != null) throw error(HttpStatus.CONFLICT, product.error());
        }
        return transaction.execute(ignored -> {
            MarketRepository.Listing locked = requireListing(id, true);
            if (locked.status().equals(status)) {
                return new ListingStatusView(Long.toString(locked.id()), Long.toString(locked.postId()),
                        locked.status(), locked.updatedAt());
            }
            if ("ON_SALE".equals(status) && !isPublicPost(posts.findById(listing.postId()))) {
                throw error(HttpStatus.CONFLICT, "只有公开已发布知文可以上架");
            }
            repository.updateListingStatus(id, status);
            logTransition(id, "LISTING", id, "LISTING_STATUS_CHANGED", locked.status(), status, "USER", actor, null);
            listingChanged(listing.postId());
            MarketRepository.Listing updated = requireListing(id, false);
            return new ListingStatusView(Long.toString(updated.id()), Long.toString(updated.postId()),
                    updated.status(), updated.updatedAt());
        });
    }

    @Scheduled(fixedDelay = 30000)
    void retryApprovalSubmissions() {
        if (properties.isEnabled()) repository.applicationsDue().forEach(id -> submitApplication(id, true));
    }

    @Scheduled(fixedDelay = 30000)
    void reconcilePendingOrders() {
        for (String orderNo : repository.ordersDue()) {
            try {
                MarketRepository.Order order = transaction.execute(ignored -> {
                    if (!repository.claimOrder(orderNo)) return null;
                    MarketRepository.Order claimed = repository.findOrder(orderNo, false);
                    logTransition(claimed.listingId(), "ORDER_LINE", claimed.id(), "JOB_ORDER_CHECK",
                            claimed.status(), claimed.status(), "JOB", null, "开始补查即刻收订单");
                    return claimed;
                });
                if (order != null) reconcile(order, null);
            } catch (RuntimeException e) {
                log.warn("待支付订单补查失败 orderNo={} type={}", orderNo, e.getClass().getSimpleName());
            }
        }
    }

    private void submitApplication(long id, boolean job) {
        try {
            MarketRepository.Application application = transaction.execute(ignored -> {
                if (!repository.claimApplication(id)) return null;
                MarketRepository.Application claimed = requireApplication(id);
                if (job) logTransition(claimed.listingId(), "APPLY_LINE", id, "JOB_APPROVAL_SUBMIT",
                        claimed.status(), claimed.status(), "JOB", null, "开始补推审批申请");
                return claimed;
            });
            if (application == null) return;
            // 提交前清理旧公开正文残留（免费转收费的审批前置条件）；
            // 失败不阻断提交，由审批时的 readiness 核验兜底。
            MarketRepository.Listing listing = repository.listing(application.listingId(), false);
            if (listing != null) {
                storage.deletePublicContent(listing.postId());
            }
            String approvalId = approvalGateway.submit(application.submission());
            transaction.executeWithoutResult(ignored -> {
                if (repository.recordApprovalId(id, approvalId)) {
                    logTransition(application.listingId(), "APPLY_LINE", id, "APPROVAL_SUBMITTED",
                            "PENDING_NOTIFY", "PENDING_APPROVAL", job ? "JOB" : "SYSTEM", null, null);
                }
            });
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (Exception e) {
            log.warn("收费申请等待重新投递 applyLineId={} type={}", id, e.getClass().getSimpleName());
        }
    }

    private void logTransition(long listingId, String bizType, long bizId, String event, String fromStatus,
                               String toStatus, String operatorType, Long operatorId, String remark) {
        repository.appendLog(ids.nextId(), listingId, bizType, bizId, event, fromStatus,
                toStatus, operatorType, operatorId, remark);
    }

    private void listingChanged(long postId) {
        String indexUpdate = json.createObjectNode().put("entity", "knowpost").put("op", "upsert")
                .put("id", postId).toString();
        outbox.insert(ids.nextId(), "knowpost", postId, "KnowPostMetadataUpdated", indexUpdate);
        knowPostService.invalidateMarketDetail(postId);
    }

    private OrderView view(MarketRepository.Order order, String message) {
        boolean pending = "PENDING_PAYMENT".equals(order.status());
        boolean validLink = pending && order.purchaseUrl() != null && order.expiresAt() != null
                && order.expiresAt().isAfter(utcNow());
        if (message == null && pending && !validLink) {
            message = order.purchaseUrl() == null ? "购买入口正在准备" : "付款入口已过期，正在核对交易";
        }
        return new OrderView(order.orderNo(), Long.toString(order.listingId()), Long.toString(order.buyerId()),
                Long.toString(order.sellerId()), order.amountFen(), order.status(),
                validLink ? order.purchaseUrl() : null, validLink ? order.purchaseQrCode() : null,
                order.alipayTradeNo(), utc(order.expiresAt()), utc(order.paidAt()), utc(order.createdAt()),
                "PAID".equals(order.status()), message);
    }

    private MarketRepository.Application requireApplication(long id) {
        MarketRepository.Application application = repository.application(id);
        if (application == null) throw error(HttpStatus.NOT_FOUND, "收费申请不存在");
        return application;
    }

    private MarketRepository.Listing requireListing(long id, boolean lock) {
        MarketRepository.Listing listing = repository.listing(id, lock);
        if (listing == null) throw error(HttpStatus.NOT_FOUND, "商品不存在");
        return listing;
    }

    private MarketRepository.Order requireOrder(String orderNo, long buyerId) {
        MarketRepository.Order order = repository.findOrder(orderNo, false);
        if (order == null || order.buyerId() != buyerId) throw error(HttpStatus.NOT_FOUND, "订单不存在");
        return order;
    }

    private void validateDecision(ApprovalGatewayClient.Decision decision, MarketRepository.Application application,
                                  MarketRepository.Listing listing) {
        if (!Long.toString(listing.sellerId()).equals(decision.applicantId())
                || (application.approvalId() != null && !application.approvalId().equals(decision.approvalId()))) {
            throw error(HttpStatus.CONFLICT, "审批回调与申请记录不一致");
        }
    }

    private static boolean isPending(MarketRepository.Application application) {
        return "PENDING_NOTIFY".equals(application.status()) || "PENDING_APPROVAL".equals(application.status());
    }

    private static boolean isPublicPost(KnowPost post) {
        return post != null && "published".equals(post.getStatus()) && "public".equals(post.getVisible());
    }

    private void requireEnabled() {
        if (!properties.isEnabled()) throw error(HttpStatus.SERVICE_UNAVAILABLE, "单篇付费暂未开放");
    }

    private String frontendOrigin() {
        String url = properties.getFrontendBaseUrl();
        if (url == null) throw error(HttpStatus.SERVICE_UNAVAILABLE, "知光付款回跳地址尚未配置");
        URI uri = URI.create(url);
        if (!"https".equals(uri.getScheme()) || uri.getHost() == null || uri.getQuery() != null || uri.getFragment() != null) {
            throw error(HttpStatus.SERVICE_UNAVAILABLE, "知光付款回跳地址无效");
        }
        return url.replaceFirst("/+$", "");
    }

    private static LocalDateTime utcNow() { return LocalDateTime.now(ZoneOffset.UTC); }
    private static OffsetDateTime utc(LocalDateTime time) { return time == null ? null : time.atOffset(ZoneOffset.UTC); }

    private static ResponseStatusException error(HttpStatus status, String message) {
        return new ResponseStatusException(status, message);
    }
}
