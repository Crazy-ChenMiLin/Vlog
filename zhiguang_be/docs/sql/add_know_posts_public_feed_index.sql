-- 首页公开知文流：按 status、visible 等值过滤，按 publish_time 倒序分页。
-- 在目标环境核对基线，并使用相同参数的 EXPLAIN 比较迁移前后计划。
-- 执行前先检查 SHOW INDEX FROM know_posts，已有同名或等价索引时不要重复执行。
-- 允许并发 DML；仍需留意开始和结束时的元数据锁及建索引开销。
ALTER TABLE know_posts
    ADD INDEX ix_know_posts_public_feed (status, visible, publish_time),
    ALGORITHM=INPLACE,
    LOCK=NONE;

-- 如确认需要回退，仅由运维手动执行：
-- ALTER TABLE know_posts DROP INDEX ix_know_posts_public_feed, ALGORITHM=INPLACE, LOCK=NONE;
