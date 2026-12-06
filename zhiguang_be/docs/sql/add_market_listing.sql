-- 单篇付费知文（Goods）相关表
-- 依赖：users、know_posts 已存在（id 均为 BIGINT UNSIGNED，业务层雪花算法生成）
-- 命名约定：商品主表 goods，申请子表 goods_apply，订单子表 goods_order，
-- 权益表 goods_right，状态流水表 goods_log。
-- 执行：mysql -u root -p <库名> < add_market_listing.sql
-- 幂等：可重复执行。

CREATE TABLE IF NOT EXISTS goods (
    id BIGINT UNSIGNED NOT NULL COMMENT '商品ID（雪花算法）',
    post_id BIGINT UNSIGNED NOT NULL COMMENT '文章ID',
    seller_id BIGINT UNSIGNED NOT NULL COMMENT '卖家（作者）用户ID',
    nowpay_product_id VARCHAR(128) NULL COMMENT '即刻收商品ID（核验通过后绑定）',
    nowpay_sku_id VARCHAR(128) NULL COMMENT '即刻收档位SKU ID',
    price_fen BIGINT UNSIGNED NULL COMMENT '核验上架售价，单位分',
    total_stock INT UNSIGNED NULL COMMENT '限售总份数，NULL表示不限售',
    status VARCHAR(32) NOT NULL DEFAULT 'UNLISTED' COMMENT '商品状态：UNLISTED/ON_SALE/OFF_SALE',
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
    PRIMARY KEY (id),
    UNIQUE KEY uk_goods_post (post_id),
    UNIQUE KEY uk_goods_nowpay_product (nowpay_product_id),
    KEY ix_goods_seller_status (seller_id, status),
    CONSTRAINT fk_goods_post FOREIGN KEY (post_id) REFERENCES know_posts(id),
    CONSTRAINT fk_goods_seller FOREIGN KEY (seller_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='付费文章商品主表';

CREATE TABLE IF NOT EXISTS goods_apply (
    id BIGINT UNSIGNED NOT NULL COMMENT '申请子表ID（雪花算法，兼作审批网关 external_id）',
    goods_id BIGINT UNSIGNED NOT NULL COMMENT '关联商品主表ID（goods.id）',
    requested_price_fen BIGINT UNSIGNED NULL COMMENT '本次申请售价，单位分（草稿态可空，提交必填）',
    requested_total_stock INT UNSIGNED NULL COMMENT '本次申请限售份数，NULL表示不限售',
    apply_reason VARCHAR(500) NULL COMMENT '申请收费原因（草稿态可空，提交必填）',
    attachment_url VARCHAR(1024) NULL COMMENT '申请附件OSS地址（草稿态可空，提交必填）',
    approval_id VARCHAR(64) NULL COMMENT '审批网关返回的审批单UUID',
    nowpay_product_id VARCHAR(128) NULL COMMENT '审批同意时传回的即刻收商品ID',
    submission JSON NULL COMMENT '审批提交原始载荷，用于幂等重试（草稿态可空，提交必填）',
    content_object_key VARCHAR(512) NULL COMMENT '提交审批时的私有正文对象键（草稿态可空，提交必填）',
    retry_count INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '定时任务补推重试次数',
    next_notify_at DATETIME(3) NULL COMMENT '审批网关下次投递时间（PENDING_APPROVAL 且 approval_id IS NULL 时生效）',
    status VARCHAR(32) NOT NULL DEFAULT 'DRAFT' COMMENT '申请状态：DRAFT/PENDING_APPROVAL/APPROVED/REJECTED',
    draft_goods_id BIGINT UNSIGNED GENERATED ALWAYS AS
        (CASE WHEN status = 'DRAFT' THEN goods_id ELSE NULL END) STORED,
    reject_reason VARCHAR(512) NULL COMMENT '拒绝或核验失败原因',
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
    PRIMARY KEY (id),
    UNIQUE KEY uk_goods_apply_approval_id (approval_id),
    UNIQUE KEY uk_goods_apply_draft_goods (draft_goods_id),
    KEY ix_goods_apply_goods_created (goods_id, created_at),
    KEY ix_goods_apply_status_created (status, created_at),
    KEY ix_goods_apply_notify (status, next_notify_at),
    CONSTRAINT fk_goods_apply_goods FOREIGN KEY (goods_id) REFERENCES goods(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='付费文章商品申请与审批子表';

CREATE TABLE IF NOT EXISTS goods_order (
    id BIGINT UNSIGNED NOT NULL COMMENT '订单子表ID（雪花算法）',
    order_no VARCHAR(64) NOT NULL COMMENT '本地订单号（兼作即刻收 out_request_no）',
    goods_id BIGINT UNSIGNED NOT NULL COMMENT '关联商品主表ID（goods.id）',
    buyer_id BIGINT UNSIGNED NOT NULL COMMENT '买家用户ID',
    seller_id BIGINT UNSIGNED NOT NULL COMMENT '卖家用户ID',
    nowpay_product_id VARCHAR(128) NOT NULL COMMENT '下单时即刻收商品ID快照',
    nowpay_sku_id VARCHAR(128) NOT NULL COMMENT '下单时即刻收档位SKU ID快照',
    amount_fen BIGINT UNSIGNED NOT NULL COMMENT '下单金额快照，单位分',
    status VARCHAR(32) NOT NULL DEFAULT 'PENDING_PAYMENT' COMMENT '订单状态：PENDING_PAYMENT/PAID/CLOSED',
    purchase_url VARCHAR(1024) NULL COMMENT '即刻收支付链接',
    purchase_qr_code VARCHAR(1024) NULL COMMENT '即刻收支付二维码链接',
    purchase_link_id VARCHAR(128) NULL COMMENT '即刻收返回的购买链接标识',
    callback_url VARCHAR(512) NULL COMMENT '下单时持久化的即刻收回跳地址',
    retry_count INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '定时任务补查重试次数',
    next_check_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)) COMMENT '后台下次查单时间',
    alipay_trade_no VARCHAR(128) NULL COMMENT '支付宝交易号',
    expires_at DATETIME(3) NULL COMMENT '支付链接截止时间',
    active_buyer_id BIGINT UNSIGNED GENERATED ALWAYS AS
        (CASE WHEN status = 'PENDING_PAYMENT' THEN buyer_id ELSE NULL END) STORED,
    paid_at DATETIME(3) NULL COMMENT '支付成功时间',
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
    PRIMARY KEY (id),
    UNIQUE KEY uk_goods_order_order_no (order_no),
    UNIQUE KEY uk_goods_order_active_buyer (goods_id, active_buyer_id),
    UNIQUE KEY uk_goods_order_trade_no (alipay_trade_no),
    KEY ix_goods_order_buyer_goods_status (buyer_id, goods_id, status),
    KEY ix_goods_order_goods_status (goods_id, status),
    KEY ix_goods_order_status_expires (status, expires_at),
    KEY ix_goods_order_check (status, next_check_at),
    CONSTRAINT fk_goods_order_goods FOREIGN KEY (goods_id) REFERENCES goods(id),
    CONSTRAINT fk_goods_order_buyer FOREIGN KEY (buyer_id) REFERENCES users(id),
    CONSTRAINT fk_goods_order_seller FOREIGN KEY (seller_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='付费文章商品订单子表';

CREATE TABLE IF NOT EXISTS goods_right (
    id BIGINT UNSIGNED NOT NULL COMMENT '权益ID（雪花算法）',
    user_id BIGINT UNSIGNED NOT NULL COMMENT '买家用户ID',
    post_id BIGINT UNSIGNED NOT NULL COMMENT '文章ID',
    order_id BIGINT UNSIGNED NOT NULL COMMENT '来源订单子表ID（goods_order.id）',
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '获得权益时间',
    PRIMARY KEY (id),
    UNIQUE KEY uk_goods_right_user_post (user_id, post_id),
    UNIQUE KEY uk_goods_right_order (order_id),
    KEY ix_goods_right_post (post_id),
    CONSTRAINT fk_goods_right_user FOREIGN KEY (user_id) REFERENCES users(id),
    CONSTRAINT fk_goods_right_post FOREIGN KEY (post_id) REFERENCES know_posts(id),
    CONSTRAINT fk_goods_right_order FOREIGN KEY (order_id) REFERENCES goods_order(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='用户文章永久阅读权益表';

CREATE TABLE IF NOT EXISTS goods_log (
    id BIGINT UNSIGNED NOT NULL COMMENT '流水子表ID（雪花算法）',
    goods_id BIGINT UNSIGNED NOT NULL COMMENT '关联商品主表ID（goods.id）',
    biz_type VARCHAR(32) NOT NULL COMMENT '业务对象：GOODS_APPLY/GOODS/GOODS_ORDER',
    biz_id BIGINT UNSIGNED NOT NULL COMMENT '业务对象ID（goods_apply.id / goods.id / goods_order.id）',
    event VARCHAR(64) NOT NULL COMMENT '触发事件（如 APPLY_SUBMITTED/APPROVAL_APPROVED/ORDER_PAID/JOB_ORDER_CHECK）',
    from_status VARCHAR(32) NULL COMMENT '变更前状态，初始创建为NULL',
    to_status VARCHAR(32) NOT NULL COMMENT '变更后状态（定时任务未发生跳转时记当前状态）',
    operator_type VARCHAR(32) NOT NULL COMMENT '触发主体：USER/GATEWAY/JOB/SYSTEM',
    operator_id BIGINT UNSIGNED NULL COMMENT '站内操作者用户ID（网关或定时任务可为NULL）',
    remark VARCHAR(512) NULL COMMENT '附加说明、失败原因或定时任务追踪信息',
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '记录时间',
    PRIMARY KEY (id),
    KEY ix_goods_log_goods_created (goods_id, created_at),
    KEY ix_goods_log_biz_created (biz_type, biz_id, created_at),
    KEY ix_goods_log_event_created (event, created_at),
    CONSTRAINT fk_goods_log_goods FOREIGN KEY (goods_id) REFERENCES goods(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='付费文章商品状态与定时任务流水子表';
