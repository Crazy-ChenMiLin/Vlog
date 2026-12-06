package com.tongji.market;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import javax.sql.DataSource;
import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Set;

@Repository
public class MarketRepository {
    private final JdbcClient jdbc;

    public MarketRepository(DataSource dataSource) {
        this.jdbc = JdbcClient.create(dataSource);
    }

    public record Goods(long id, long postId, long sellerId, String nowpayProductId, String nowpaySkuId,
                        Long priceFen, Integer totalStock, String status, LocalDateTime updatedAt) {
        boolean paidContent() { return !"UNLISTED".equals(status); }
    }

    public record GoodsApply(long id, long goodsId, Long requestedPriceFen, Integer requestedTotalStock,
                             String applyReason, String attachmentUrl, String approvalId, String status, String rejectReason, String submission,
                             String contentObjectKey) {}

    public record Order(long id, String orderNo, long goodsId, long buyerId, long sellerId, String nowpayProductId,
                        String nowpaySkuId, long amountFen, String status, String purchaseUrl, String purchaseQrCode,
                        String purchaseLinkId, String callbackUrl, String alipayTradeNo, LocalDateTime expiresAt,
                        LocalDateTime paidAt, LocalDateTime createdAt) {}

    public record Notice(String id, String postId, String title, String event, String remark) {}

    Goods listing(long id, boolean lock) {
        return jdbc.sql("SELECT * FROM goods WHERE id=?" + (lock ? " FOR UPDATE" : ""))
                .param(id).query(Goods.class).optional().orElse(null);
    }

    Goods listingForPost(long postId) {
        return jdbc.sql("SELECT * FROM goods WHERE post_id=?")
                .param(postId).query(Goods.class).optional().orElse(null);
    }

    void insertListing(long id, long postId, long sellerId) {
        jdbc.sql("INSERT INTO goods(id, post_id, seller_id) VALUES (?, ?, ?)")
                .params(id, postId, sellerId).update();
    }

    long lockPost(long postId) {
        return jdbc.sql("SELECT id FROM know_posts WHERE id=? FOR UPDATE").param(postId)
                .query(Long.class).optional().orElse(0L);
    }

    boolean productBoundElsewhere(String productId, long goodsId) {
        return jdbc.sql("SELECT EXISTS(SELECT 1 FROM goods WHERE nowpay_product_id=? AND id<>?)")
                .params(productId, goodsId).query(Boolean.class).single();
    }

    void activate(long id, String productId, String skuId, GoodsApply application) {
        jdbc.sql("""
                UPDATE goods
                   SET nowpay_product_id=?, nowpay_sku_id=?, price_fen=?, total_stock=?, status='ON_SALE'
                 WHERE id=? AND status='UNLISTED'
                """).params(productId, skuId, application.requestedPriceFen(), application.requestedTotalStock(), id).update();
    }

    void updateListingStatus(long id, String status) {
        jdbc.sql("UPDATE goods SET status=? WHERE id=?").params(status, id).update();
    }

    GoodsApply application(long id) {
        return jdbc.sql("SELECT * FROM goods_apply WHERE id=?")
                .param(id).query(GoodsApply.class).optional().orElse(null);
    }

    GoodsApply latestApplication(long goodsId) {
        return jdbc.sql("SELECT * FROM goods_apply WHERE goods_id=? ORDER BY id DESC LIMIT 1")
                .param(goodsId).query(GoodsApply.class).optional().orElse(null);
    }

    void insertApplication(long id, long goodsId, MarketApplyRequest request, String submission, String objectKey) {
        jdbc.sql("""
                INSERT INTO goods_apply
                       (id, goods_id, requested_price_fen, requested_total_stock, apply_reason, attachment_url,
                        submission, content_object_key, next_notify_at, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3), 'PENDING_APPROVAL')
                """).params(id, goodsId, request.requestedPriceFen(), request.requestedTotalStock(),
                        request.applyReason(), request.attachmentUrl(), submission, objectKey).update();
    }

    List<Long> applicationsDue() {
        return jdbc.sql("""
                SELECT id FROM goods_apply
                 WHERE status='PENDING_APPROVAL' AND approval_id IS NULL AND next_notify_at <= UTC_TIMESTAMP(3)
                 ORDER BY next_notify_at, id LIMIT 20
                """).query(Long.class).list();
    }

    boolean claimApplication(long id) {
        return jdbc.sql("""
                UPDATE goods_apply SET next_notify_at=UTC_TIMESTAMP(3) + INTERVAL 1 MINUTE
                 WHERE id=? AND status='PENDING_APPROVAL' AND approval_id IS NULL AND next_notify_at <= UTC_TIMESTAMP(3)
                """).param(id).update() == 1;
    }

    boolean recordApprovalId(long id, String approvalId) {
        return jdbc.sql("""
                UPDATE goods_apply SET approval_id=?
                 WHERE id=? AND status='PENDING_APPROVAL' AND approval_id IS NULL
                """).params(approvalId, id).update() == 1;
    }

    void finishApplication(long id, String approvalId, String productId, String status, String reason) {
        jdbc.sql("""
                UPDATE goods_apply
                   SET approval_id=?, nowpay_product_id=?, status=?, reject_reason=?
                 WHERE id=? AND status='PENDING_APPROVAL' AND approval_id IS NOT NULL
                """).params(approvalId, productId, status, reason, id).update();
    }

    Order findOrder(String orderNo, boolean lock) {
        return jdbc.sql("SELECT * FROM goods_order WHERE order_no=?" + (lock ? " FOR UPDATE" : ""))
                .param(orderNo).query(Order.class).optional().orElse(null);
    }

    Order pendingOrder(long goodsId, long buyerId) {
        return jdbc.sql("""
                SELECT * FROM goods_order
                 WHERE goods_id=? AND buyer_id=? AND status='PENDING_PAYMENT'
                """).params(goodsId, buyerId).query(Order.class).optional().orElse(null);
    }

    long occupied(long goodsId) {
        return jdbc.sql("""
                SELECT COUNT(*) FROM goods_order
                 WHERE goods_id=? AND status IN ('PENDING_PAYMENT', 'PAID')
                """).param(goodsId).query(Long.class).single();
    }

    void insertOrder(long id, Goods listing, long buyerId, String callbackUrl) {
        jdbc.sql("""
                INSERT INTO goods_order
                       (id, order_no, goods_id, buyer_id, seller_id, nowpay_product_id, nowpay_sku_id, amount_fen, callback_url)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """).params(id, Long.toString(id), listing.id(), buyerId, listing.sellerId(), listing.nowpayProductId(),
                        listing.nowpaySkuId(), listing.priceFen(), callbackUrl).update();
    }

    void recordPurchaseLink(Order order, NowpayMarketClient.PurchaseLink link) {
        jdbc.sql("""
                UPDATE goods_order
                   SET purchase_url=?, purchase_qr_code=?, purchase_link_id=?, expires_at=?
                 WHERE id=? AND status='PENDING_PAYMENT' AND purchase_url IS NULL
                """).params(link.url(), link.qrCode(), link.linkId(), link.expiresAt(), order.id()).update();
    }

    List<String> ordersDue() {
        return jdbc.sql("""
                SELECT order_no FROM goods_order
                 WHERE status='PENDING_PAYMENT' AND next_check_at <= UTC_TIMESTAMP(3)
                 ORDER BY next_check_at, id LIMIT 30
                """).query(String.class).list();
    }

    boolean claimOrder(String orderNo) {
        return jdbc.sql("""
                UPDATE goods_order
                   SET next_check_at=DATE_ADD(UTC_TIMESTAMP(3), INTERVAL
                       (CASE WHEN created_at < UTC_TIMESTAMP(3) - INTERVAL 1 DAY THEN 360
                             WHEN expires_at < UTC_TIMESTAMP(3) THEN 15 ELSE 2 END) MINUTE)
                 WHERE order_no=? AND status='PENDING_PAYMENT' AND next_check_at <= UTC_TIMESTAMP(3)
                """).param(orderNo).update() == 1;
    }

    void markPaid(long id, String tradeNo) {
        jdbc.sql("""
                UPDATE goods_order SET status='PAID', alipay_trade_no=?, paid_at=UTC_TIMESTAMP(3)
                 WHERE id=? AND status='PENDING_PAYMENT'
                """).params(tradeNo, id).update();
    }

    public boolean hasEntitlement(long postId, long userId) {
        return jdbc.sql("SELECT EXISTS(SELECT 1 FROM goods_right WHERE post_id=? AND user_id=?)")
                .params(postId, userId).query(Boolean.class).single();
    }

    void grant(long id, long postId, Order order) {
        jdbc.sql("""
                INSERT INTO goods_right(id, user_id, post_id, order_id) VALUES (?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE id=goods_right.id
                """).params(id, order.buyerId(), postId, order.id()).update();
    }

    public Set<Long> protectedPosts(Collection<Long> postIds) {
        return restrictedBodies(postIds, null);
    }

    public Set<Long> restrictedBodies(Collection<Long> postIds, Long viewer) {
        if (postIds != null && postIds.isEmpty()) return Set.of();
        String sql = "SELECT l.post_id FROM goods l WHERE l.status IN ('ON_SALE','OFF_SALE')";
        if (postIds != null) sql += " AND l.post_id IN (:ids)";
        if (viewer != null) sql += """
                 AND l.seller_id <> :viewer AND NOT EXISTS
                      (SELECT 1 FROM goods_right e WHERE e.post_id=l.post_id AND e.user_id=:viewer)
                """;
        var query = jdbc.sql(sql);
        if (postIds != null) query.param("ids", postIds);
        if (viewer != null) query.param("viewer", viewer);
        return query.query(Long.class).set();
    }

    void appendLog(long id, long goodsId, String bizType, long bizId, String event, String fromStatus,
                   String toStatus, String operatorType, Long operatorId, String remark) {
        jdbc.sql("""
                INSERT INTO goods_log
                       (id, goods_id, biz_type, biz_id, event, from_status, to_status, operator_type, operator_id, remark)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """).params(id, goodsId, bizType, bizId, event, fromStatus, toStatus, operatorType, operatorId, remark).update();
    }

    List<Notice> nextNotice(long viewer, long after) {
        return jdbc.sql("""
                SELECT CAST(a.id AS CHAR) AS id, CAST(l.post_id AS CHAR) AS post_id, p.title, a.event, a.remark
                  FROM goods_log a
                  JOIN goods l ON l.id=a.goods_id
                  JOIN know_posts p ON p.id=l.post_id
                  LEFT JOIN goods_order o ON a.biz_type='GOODS_ORDER' AND o.id=a.biz_id
                 WHERE a.id > :after AND (
                     (a.event IN ('APPROVAL_APPROVED', 'APPROVAL_REJECTED') AND l.seller_id=:viewer)
                     OR (a.event='ORDER_PAID' AND o.buyer_id=:viewer)
                 )
                 ORDER BY a.id LIMIT 1
                """).param("after", after).param("viewer", viewer).query(Notice.class).list();
    }
}
