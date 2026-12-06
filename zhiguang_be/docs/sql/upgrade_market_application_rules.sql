-- Apply after the original add_market_listing.sql in an existing deployment.
-- Re-run add_market_listing.sql afterwards to create goods_log.
-- Existing historical applications may predate these fields; all new applications require both.

SET @market_sql = IF(
    EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = DATABASE() AND table_name = 'goods_apply' AND column_name = 'apply_reason'),
    'SELECT 1',
    'ALTER TABLE goods_apply ADD COLUMN apply_reason VARCHAR(500) NULL AFTER requested_total_stock'
);
PREPARE market_statement FROM @market_sql;
EXECUTE market_statement;
DEALLOCATE PREPARE market_statement;

SET @market_sql = IF(
    EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = DATABASE() AND table_name = 'goods_apply' AND column_name = 'attachment_url'),
    'SELECT 1',
    'ALTER TABLE goods_apply ADD COLUMN attachment_url VARCHAR(1024) NULL AFTER apply_reason'
);
PREPARE market_statement FROM @market_sql;
EXECUTE market_statement;
DEALLOCATE PREPARE market_statement;
