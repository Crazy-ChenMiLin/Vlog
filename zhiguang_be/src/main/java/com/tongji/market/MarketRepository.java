package com.tongji.market;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import javax.sql.DataSource;
import java.time.LocalDateTime;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

@Repository
public class MarketRepository {
    private final JdbcClient jdbc;

    public MarketRepository(DataSource dataSource) {
        this.jdbc = JdbcClient.create(dataSource);
    }

    public record Listing(long id, long postId, long sellerId, String nowpayProductId, String nowpaySkuId,
                          Long priceFen, Integer totalStock, String status, LocalDateTime updatedAt) {
        boolean paidContent() { return !"UNLISTED".equals(status); }
    }

    public record Application(long id, long listingId, long requestedPriceFen, Integer requestedTotalStock,
                              String applyReason, String attachmentUrl, String approvalId, String status, String rejectReason, String submission,
                              String contentObjectKey) {}

    public record Order(long id, String orderNo, long listingId, long buyerId, long sellerId, String nowpayProductId,
                        String nowpaySkuId, long amountFen, String status, String purchaseUrl, String purchaseQrCode,
                        String purchaseLinkId, String callbackUrl, String alipayTradeNo, LocalDateTime expiresAt,
                        LocalDateTime paidAt, LocalDateTime createdAt) {}

    public record MyWork(long postId, String title, String visible, LocalDateTime publishTime,
                         Long listingId, String listingStatus, Long priceFen,
                         String approvalStatus, String rejectReason, Long requestedPriceFen,
                         long soldCount, long revenueFen) {}

    public record Notice(String id, String postId, String title, String event, String remark,
                         LocalDateTime createdAt) {}

    public record MyApplication(long id, long listingId, long postId, String title,
                                long requestedPriceFen, Integer requestedTotalStock,
                                String approvalStatus, String rejectReason,
                                String listingStatus, Long finalPriceFen,
                                LocalDateTime createdAt, LocalDateTime updatedAt) {}

    public record MyOrder(long id, String orderNo, long listingId, long postId, String title,
                          long sellerId, String sellerNickname, long amountFen, String status,
                          String purchaseUrl, String purchaseQrCode, String alipayTradeNo,
                          LocalDateTime expiresAt, LocalDateTime paidAt, LocalDateTime createdAt,
                          String listingStatus, Long entitlementId) {}



    Listing listing(long id, boolean lock) {
        return jdbc.sql("SELECT * FROM market_listing WHERE id=?" + (lock ? " FOR UPDATE" : ""))
                .param(id).query(Listing.class).optional().orElse(null);
    }

    Listing listingForPost(long postId) {
        return jdbc.sql("SELECT * FROM market_listing WHERE post_id=?")
                .param(postId).query(Listing.class).optional().orElse(null);
    }

    void insertListing(long id, long postId, long sellerId) {
        jdbc.sql("INSERT INTO market_listing(id, post_id, seller_id) VALUES (?, ?, ?)")
                .params(id, postId, sellerId).update();
    }

    long lockPost(long postId) {
        return jdbc.sql("SELECT id FROM know_posts WHERE id=? FOR UPDATE").param(postId)
                .query(Long.class).optional().orElse(0L);
    }

    boolean productBoundElsewhere(String productId, long listingId) {
        return jdbc.sql("SELECT EXISTS(SELECT 1 FROM market_listing WHERE nowpay_product_id=? AND id<>?)")
                .params(productId, listingId).query(Boolean.class).single();
    }

    void activate(long id, String productId, String skuId, Application application) {
        jdbc.sql("""
                UPDATE market_listing
                   SET nowpay_product_id=?, nowpay_sku_id=?, price_fen=?, total_stock=?, status='ON_SALE'
                 WHERE id=? AND status='UNLISTED'
                """).params(productId, skuId, application.requestedPriceFen(), application.requestedTotalStock(), id).update();
    }

    void updateListingStatus(long id, String status) {
        jdbc.sql("UPDATE market_listing SET status=? WHERE id=?").params(status, id).update();
    }

    Application application(long id) {
        return jdbc.sql("SELECT * FROM market_listing_apply_line WHERE id=?")
                .param(id).query(Application.class).optional().orElse(null);
    }

    Application latestApplication(long listingId) {
        return jdbc.sql("SELECT * FROM market_listing_apply_line WHERE listing_id=? ORDER BY id DESC LIMIT 1")
                .param(listingId).query(Application.class).optional().orElse(null);
    }

    void insertApplication(long id, long listingId, MarketApplyRequest request, String submission, String objectKey) {
        jdbc.sql("""
                INSERT INTO market_listing_apply_line
                       (id, listing_id, requested_price_fen, requested_total_stock, apply_reason, attachment_url,
                        submission, content_object_key)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """).params(id, listingId, request.requestedPriceFen(), request.requestedTotalStock(),
                        request.applyReason(), request.attachmentUrl(), submission, objectKey).update();
    }

    List<Long> applicationsDue() {
        return jdbc.sql("""
                SELECT id FROM market_listing_apply_line
                 WHERE status='PENDING_NOTIFY' AND next_notify_at <= UTC_TIMESTAMP(3)
                 ORDER BY next_notify_at, id LIMIT 20
                """).query(Long.class).list();
    }

    boolean claimApplication(long id) {
        return jdbc.sql("""
                UPDATE market_listing_apply_line SET next_notify_at=UTC_TIMESTAMP(3) + INTERVAL 1 MINUTE
                 WHERE id=? AND status='PENDING_NOTIFY' AND next_notify_at <= UTC_TIMESTAMP(3)
                """).param(id).update() == 1;
    }

    boolean recordApprovalId(long id, String approvalId) {
        return jdbc.sql("""
                UPDATE market_listing_apply_line SET approval_id=?, status='PENDING_APPROVAL'
                 WHERE id=? AND status='PENDING_NOTIFY'
                """).params(approvalId, id).update() == 1;
    }

    void finishApplication(long id, String approvalId, String productId, String status, String reason) {
        jdbc.sql("""
                UPDATE market_listing_apply_line
                   SET approval_id=?, nowpay_product_id=?, status=?, reject_reason=?
                 WHERE id=? AND status='PENDING_APPROVAL'
                """).params(approvalId, productId, status, reason, id).update();
    }

    Order findOrder(String orderNo, boolean lock) {
        return jdbc.sql("SELECT * FROM market_listing_order_line WHERE order_no=?" + (lock ? " FOR UPDATE" : ""))
                .param(orderNo).query(Order.class).optional().orElse(null);
    }

    Order pendingOrder(long listingId, long buyerId) {
        return jdbc.sql("""
                SELECT * FROM market_listing_order_line
                 WHERE listing_id=? AND buyer_id=? AND status='PENDING_PAYMENT'
                """).params(listingId, buyerId).query(Order.class).optional().orElse(null);
    }

    long occupied(long listingId) {
        return jdbc.sql("""
                SELECT COUNT(*) FROM market_listing_order_line
                 WHERE listing_id=? AND status IN ('PENDING_PAYMENT', 'PAID')
                """).param(listingId).query(Long.class).single();
    }

    void insertOrder(long id, Listing listing, long buyerId, String callbackUrl) {
        jdbc.sql("""
                INSERT INTO market_listing_order_line
                       (id, order_no, listing_id, buyer_id, seller_id, nowpay_product_id, nowpay_sku_id, amount_fen, callback_url)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """).params(id, Long.toString(id), listing.id(), buyerId, listing.sellerId(), listing.nowpayProductId(),
                        listing.nowpaySkuId(), listing.priceFen(), callbackUrl).update();
    }

    void recordPurchaseLink(Order order, NowpayMarketClient.PurchaseLink link) {
        jdbc.sql("""
                UPDATE market_listing_order_line
                   SET purchase_url=?, purchase_qr_code=?, purchase_link_id=?, expires_at=?
                 WHERE id=? AND status='PENDING_PAYMENT' AND purchase_url IS NULL
                """).params(link.url(), link.qrCode(), link.linkId(), link.expiresAt(), order.id()).update();
    }

    /** 关闭待支付订单（如付款链接过期未付）；只作用于 PENDING_PAYMENT 状态。 */
    void closeOrder(long id, String status) {
        jdbc.sql("UPDATE market_listing_order_line SET status=? WHERE id=? AND status='PENDING_PAYMENT'")
                .params(status, id).update();
    }

    List<String> ordersDue() {
        return jdbc.sql("""
                SELECT order_no FROM market_listing_order_line
                 WHERE status='PENDING_PAYMENT' AND next_check_at <= UTC_TIMESTAMP(3)
                 ORDER BY next_check_at, id LIMIT 30
                """).query(String.class).list();
    }

    boolean claimOrder(String orderNo) {
        return jdbc.sql("""
                UPDATE market_listing_order_line
                   SET next_check_at=DATE_ADD(UTC_TIMESTAMP(3), INTERVAL
                       (CASE WHEN created_at < UTC_TIMESTAMP(3) - INTERVAL 1 DAY THEN 360
                             WHEN expires_at < UTC_TIMESTAMP(3) THEN 15 ELSE 2 END) MINUTE)
                 WHERE order_no=? AND status='PENDING_PAYMENT' AND next_check_at <= UTC_TIMESTAMP(3)
                """).param(orderNo).update() == 1;
    }

    void markPaid(long id, String tradeNo) {
        jdbc.sql("""
                UPDATE market_listing_order_line SET status='PAID', alipay_trade_no=?, paid_at=UTC_TIMESTAMP(3)
                 WHERE id=? AND status='PENDING_PAYMENT'
                """).params(tradeNo, id).update();
    }

    public boolean hasEntitlement(long postId, long userId) {
        return jdbc.sql("SELECT EXISTS(SELECT 1 FROM post_entitlement WHERE post_id=? AND user_id=?)")
                .params(postId, userId).query(Boolean.class).single();
    }

    void grant(long id, long postId, Order order) {
        jdbc.sql("""
                INSERT INTO post_entitlement(id, user_id, post_id, order_line_id) VALUES (?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE id=post_entitlement.id
                """).params(id, order.buyerId(), postId, order.id()).update();
    }

    public Set<Long> protectedPosts(Collection<Long> postIds) {
        return restrictedBodies(postIds, null);
    }

    public Set<Long> restrictedBodies(Collection<Long> postIds, Long viewer) {
        if (postIds != null && postIds.isEmpty()) return Set.of();
        String sql = "SELECT l.post_id FROM market_listing l WHERE l.status IN ('ON_SALE','OFF_SALE')";
        if (postIds != null) sql += " AND l.post_id IN (:ids)";
        if (viewer != null) sql += """
                 AND l.seller_id <> :viewer AND NOT EXISTS
                      (SELECT 1 FROM post_entitlement e WHERE e.post_id=l.post_id AND e.user_id=:viewer)
                """;
        var query = jdbc.sql(sql);
        if (postIds != null) query.param("ids", postIds);
        if (viewer != null) query.param("viewer", viewer);
        return query.query(Long.class).set();
    }

    public Set<Long> paidPostIds() {
        return jdbc.sql("SELECT l.post_id FROM market_listing l WHERE l.status IN ('ON_SALE','OFF_SALE')")
                .query(Long.class)
                .set();
    }

    public Map<Long, Listing> activeListingsByPostIds(Collection<Long> postIds) {
        if (postIds == null || postIds.isEmpty()) return Map.of();
        List<Listing> listings = jdbc.sql(
                        "SELECT * FROM market_listing WHERE status IN ('ON_SALE','OFF_SALE') AND post_id IN (:ids)")
                .param("ids", postIds)
                .query(Listing.class)
                .list();
        Map<Long, Listing> byPostId = new HashMap<>(listings.size());
        for (Listing listing : listings) {
            byPostId.put(listing.postId(), listing);
        }
        return byPostId;
    }

    public Set<Long> entitledPostIds(Collection<Long> postIds, long viewer) {
        if (postIds == null || postIds.isEmpty()) return Set.of();
        return jdbc.sql("SELECT post_id FROM post_entitlement WHERE user_id = :viewer AND post_id IN (:ids)")
                .param("viewer", viewer)
                .param("ids", postIds)
                .query(Long.class)
                .set();
    }


    /**
     * 我的申请列表：按卖家维度聚合申请 + 商品（上架状态）+ 知文标题，支持按两个状态和标题筛选。
     */
    List<MyApplication> listMyApplications(long sellerId, String approvalStatus, String listingStatus,
                                           String keyword, int limit, int offset) {
        StringBuilder sql = new StringBuilder("""
                SELECT a.id, a.listing_id, l.post_id, p.title,
                       a.requested_price_fen, a.requested_total_stock,
                       a.status AS approval_status, a.reject_reason,
                       l.status AS listing_status, l.price_fen AS final_price_fen,
                       a.created_at, a.updated_at
                  FROM market_listing_apply_line a
                  JOIN market_listing l ON l.id = a.listing_id
                  JOIN know_posts p ON p.id = l.post_id
                 WHERE l.seller_id = :seller
                """);
        if (approvalStatus != null) sql.append(" AND a.status = :approvalStatus");
        if (listingStatus != null) sql.append(" AND l.status = :listingStatus");
        if (keyword != null) sql.append(" AND p.title LIKE :keyword");
        sql.append(" ORDER BY a.created_at DESC, a.id DESC LIMIT :limit OFFSET :offset");

        var query = jdbc.sql(sql.toString()).param("seller", sellerId);
        if (approvalStatus != null) query.param("approvalStatus", approvalStatus);
        if (listingStatus != null) query.param("listingStatus", listingStatus);
        if (keyword != null) query.param("keyword", "%" + keyword + "%");
        return query.param("limit", limit).param("offset", offset).query(MyApplication.class).list();
    }

    long countMyApplications(long sellerId, String approvalStatus, String listingStatus, String keyword) {
        StringBuilder sql = new StringBuilder("""
                SELECT COUNT(*)
                  FROM market_listing_apply_line a
                  JOIN market_listing l ON l.id = a.listing_id
                  JOIN know_posts p ON p.id = l.post_id
                 WHERE l.seller_id = :seller
                """);
        if (approvalStatus != null) sql.append(" AND a.status = :approvalStatus");
        if (listingStatus != null) sql.append(" AND l.status = :listingStatus");
        if (keyword != null) sql.append(" AND p.title LIKE :keyword");

        var query = jdbc.sql(sql.toString()).param("seller", sellerId);
        if (approvalStatus != null) query.param("approvalStatus", approvalStatus);
        if (listingStatus != null) query.param("listingStatus", listingStatus);
        if (keyword != null) query.param("keyword", "%" + keyword + "%");
        return query.query(Long.class).single();
    }

    /**
     * 我的购买（订单列表）：按买家维度聚合订单 + 商品 + 知文标题 + 作者昵称 + 阅读权益，支持按订单状态与标题/订单号筛选。
     */
    public record OrderStats(long totalCount, long paidCount, long purchasedCount, long paidTotalFen) {}

    OrderStats orderStats(long buyerId) {
        return jdbc.sql("""
                SELECT COUNT(*) AS total_count,
                       COALESCE(SUM(CASE WHEN status = 'PAID' THEN 1 ELSE 0 END), 0) AS paid_count,
                       COUNT(DISTINCT CASE WHEN status = 'PAID' THEN listing_id END) AS purchased_count,
                       COALESCE(SUM(CASE WHEN status = 'PAID' THEN amount_fen ELSE 0 END), 0) AS paid_total_fen
                  FROM market_listing_order_line WHERE buyer_id = ?
                """).param(buyerId).query(OrderStats.class).single();
    }

    List<MyOrder> listMyOrders(long buyerId, String status, String keyword, int limit, int offset) {
        StringBuilder sql = new StringBuilder("""
                SELECT o.id, o.order_no, o.listing_id, l.post_id, p.title,
                       o.seller_id, u.nickname AS seller_nickname, o.amount_fen, o.status,
                       o.purchase_url, o.purchase_qr_code, o.alipay_trade_no,
                       o.expires_at, o.paid_at, o.created_at,
                       l.status AS listing_status, e.id AS entitlement_id
                  FROM market_listing_order_line o
                  JOIN market_listing l ON l.id = o.listing_id
                  JOIN know_posts p ON p.id = l.post_id
                  LEFT JOIN users u ON u.id = o.seller_id
                  LEFT JOIN post_entitlement e ON e.post_id = l.post_id AND e.user_id = o.buyer_id
                 WHERE o.buyer_id = :buyer
                """);
        if (status != null) sql.append(" AND o.status = :status");
        if (keyword != null) sql.append(" AND (p.title LIKE :keyword OR o.order_no LIKE :keyword)");
        sql.append(" ORDER BY o.created_at DESC, o.id DESC LIMIT :limit OFFSET :offset");

        var query = jdbc.sql(sql.toString()).param("buyer", buyerId);
        if (status != null) query.param("status", status);
        if (keyword != null) query.param("keyword", "%" + keyword + "%");
        return query.param("limit", limit).param("offset", offset).query(MyOrder.class).list();
    }

    long countMyOrders(long buyerId, String status, String keyword) {
        StringBuilder sql = new StringBuilder("""
                SELECT COUNT(*)
                  FROM market_listing_order_line o
                  JOIN market_listing l ON l.id = o.listing_id
                  JOIN know_posts p ON p.id = l.post_id
                 WHERE o.buyer_id = :buyer
                """);
        if (status != null) sql.append(" AND o.status = :status");
        if (keyword != null) sql.append(" AND (p.title LIKE :keyword OR o.order_no LIKE :keyword)");

        var query = jdbc.sql(sql.toString()).param("buyer", buyerId);
        if (status != null) query.param("status", status);
        if (keyword != null) query.param("keyword", "%" + keyword + "%");
        return query.query(Long.class).single();
    }


    /**
     * 我的作品：已发布知文 + 对应商品（上架状态）+ 最近一次申请（审批状态）。
     * 用于「商品申请」页挑选作品提交上架申请，与发布流程解耦。
     */
    List<MyWork> listMyWorks(long creatorId) {
        return listMyWorks(creatorId, 200, 0);
    }

    List<MyWork> listMyWorks(long creatorId, int limit, int offset) {
        return jdbc.sql("""
                SELECT p.id AS post_id, p.title, p.visible, p.publish_time,
                       l.id AS listing_id, l.status AS listing_status, l.price_fen,
                       a.status AS approval_status, a.reject_reason, a.requested_price_fen,
                       COALESCE(s.sold_count, 0) AS sold_count,
                       COALESCE(s.revenue_fen, 0) AS revenue_fen
                  FROM know_posts p
                  LEFT JOIN market_listing l ON l.post_id = p.id
                  LEFT JOIN market_listing_apply_line a
                         ON a.id = (SELECT MAX(a2.id) FROM market_listing_apply_line a2 WHERE a2.listing_id = l.id)
                  LEFT JOIN (SELECT listing_id, COUNT(*) AS sold_count, COALESCE(SUM(amount_fen), 0) AS revenue_fen
                               FROM market_listing_order_line WHERE status = 'PAID' GROUP BY listing_id) s
                         ON s.listing_id = l.id
                 WHERE p.creator_id = :creator AND p.status = 'published'
                 ORDER BY COALESCE(p.publish_time, p.create_time) DESC, p.id DESC
                 LIMIT :limit OFFSET :offset
                """)
                .param("creator", creatorId)
                .param("limit", limit)
                .param("offset", offset)
                .query(MyWork.class)
                .list();
    }

    long countMyWorks(long creatorId) {
        return jdbc.sql("""
                SELECT COUNT(*)
                  FROM know_posts p
                 WHERE p.creator_id = :creator AND p.status = 'published'
                """)
                .param("creator", creatorId)
                .query(Long.class)
                .single();
    }

    void appendLog(long id, long listingId, String bizType, long bizId, String event, String fromStatus,
                   String toStatus, String operatorType, Long operatorId, String remark) {
        jdbc.sql("""
                INSERT INTO market_listing_log_line
                       (id, listing_id, biz_type, biz_id, event, from_status, to_status, operator_type, operator_id, remark)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """).params(id, listingId, bizType, bizId, event, fromStatus, toStatus, operatorType, operatorId, remark).update();
    }

    List<Notice> nextNotice(long viewer, long after) {
        return jdbc.sql("""
                SELECT CAST(a.id AS CHAR) AS id, CAST(l.post_id AS CHAR) AS post_id, p.title, a.event, a.remark, a.created_at AS created_at
                  FROM market_listing_log_line a
                  JOIN market_listing l ON l.id=a.listing_id
                  JOIN know_posts p ON p.id=l.post_id
                  LEFT JOIN market_listing_order_line o ON a.biz_type='ORDER_LINE' AND o.id=a.biz_id
                 WHERE a.id > :after AND (
                     (a.event IN ('APPROVAL_APPROVED', 'APPROVAL_REJECTED') AND l.seller_id=:viewer)
                     OR (a.event='ORDER_PAID' AND o.buyer_id=:viewer)
                 )
                 ORDER BY a.id LIMIT 1
                """).param("after", after).param("viewer", viewer).query(Notice.class).list();
    }

    /** 消息中心列表：同一可见性规则，倒序（最新在前）分页，支持按类型、未读与关键词筛选。 */
    List<Notice> listNotices(long viewer, long offset, long limit) {
        return listNotices(viewer, null, false, null, offset, limit);
    }

    List<Notice> listNotices(long viewer, String event, boolean unreadOnly, String keyword, long offset, long limit) {
        StringBuilder sql = new StringBuilder("""
                SELECT CAST(a.id AS CHAR) AS id, CAST(l.post_id AS CHAR) AS post_id, p.title, a.event, a.remark, a.created_at AS created_at
                  FROM market_listing_log_line a
                  JOIN market_listing l ON l.id=a.listing_id
                  JOIN know_posts p ON p.id=l.post_id
                  LEFT JOIN market_listing_order_line o ON a.biz_type='ORDER_LINE' AND o.id=a.biz_id
                """);
        appendNoticeConditions(sql, event, unreadOnly, keyword);
        sql.append(" ORDER BY a.id DESC LIMIT :limit OFFSET :offset");
        return bindNoticeParams(sql.toString(), viewer, event, keyword)
                .param("limit", limit)
                .param("offset", offset)
                .query(Notice.class)
                .list();
    }

    long countNotices(long viewer) {
        return countNotices(viewer, null, false, null);
    }

    long countNotices(long viewer, String event, boolean unreadOnly, String keyword) {
        StringBuilder sql = new StringBuilder("""
                SELECT COUNT(1)
                  FROM market_listing_log_line a
                  JOIN market_listing l ON l.id=a.listing_id
                  JOIN know_posts p ON p.id=l.post_id
                  LEFT JOIN market_listing_order_line o ON a.biz_type='ORDER_LINE' AND o.id=a.biz_id
                """);
        appendNoticeConditions(sql, event, unreadOnly, keyword);
        Long total = bindNoticeParams(sql.toString(), viewer, event, keyword).query(Long.class).single();
        return total == null ? 0 : total;
    }

    private void appendNoticeConditions(StringBuilder sql, String event, boolean unreadOnly, String keyword) {
        sql.append("""
                 WHERE (
                     (a.event IN ('APPROVAL_APPROVED', 'APPROVAL_REJECTED') AND l.seller_id=:viewer)
                     OR (a.event='ORDER_PAID' AND o.buyer_id=:viewer)
                 )
                """);
        if (event != null) {
            sql.append(" AND a.event = :event");
        }
        if (unreadOnly) {
            sql.append(" AND a.id > (SELECT COALESCE(MAX(r.last_read_id), 0) FROM market_notice_read r WHERE r.viewer=:viewer)");
        }
        if (keyword != null) {
            sql.append(" AND (p.title LIKE :keyword OR COALESCE(a.remark, '') LIKE :keyword)");
        }
    }

    private JdbcClient.StatementSpec bindNoticeParams(String sql, long viewer, String event, String keyword) {
        var spec = jdbc.sql(sql).param("viewer", viewer);
        if (event != null) {
            spec = spec.param("event", event);
        }
        if (keyword != null) {
            spec = spec.param("keyword", "%" + keyword + "%");
        }
        return spec;
    }

    /** 未读消息数：id 大于已读位置。 */
    long countUnreadNotices(long viewer) {
        Long unread = jdbc.sql("""
                SELECT COUNT(1)
                  FROM market_listing_log_line a
                  JOIN market_listing l ON l.id=a.listing_id
                  LEFT JOIN market_listing_order_line o ON a.biz_type='ORDER_LINE' AND o.id=a.biz_id
                 WHERE a.id > (SELECT COALESCE(MAX(r.last_read_id), 0) FROM market_notice_read r WHERE r.viewer=:viewer)
                   AND (
                     (a.event IN ('APPROVAL_APPROVED', 'APPROVAL_REJECTED') AND l.seller_id=:viewer)
                     OR (a.event='ORDER_PAID' AND o.buyer_id=:viewer)
                 )
                """).param("viewer", viewer).query(Long.class).single();
        return unread == null ? 0 : unread;
    }

    long noticeLastReadId(long viewer) {
        Long id = jdbc.sql("SELECT MAX(last_read_id) FROM market_notice_read WHERE viewer=:viewer")
                .param("viewer", viewer).query(Long.class).single();
        return id == null ? 0 : id;
    }

    /** 推进已读位置（只增不减，避免并发回退）。 */
    void markNoticesRead(long viewer, long lastReadId) {
        jdbc.sql("""
                INSERT INTO market_notice_read(viewer, last_read_id) VALUES (:viewer, :lastReadId)
                ON DUPLICATE KEY UPDATE last_read_id = GREATEST(last_read_id, VALUES(last_read_id))
                """).param("viewer", viewer).param("lastReadId", lastReadId).update();
    }
}
