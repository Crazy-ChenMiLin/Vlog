-- 可选：把管理员角色持久化到 users.role。
-- 不执行本迁移也可以，用环境变量 ZHIGUANG_ADMIN_USER_IDS 配置管理员白名单。
ALTER TABLE users
    ADD COLUMN role VARCHAR(32) NOT NULL DEFAULT 'USER' AFTER tags_json;

-- 把管理员账号设为 ADMIN（把 <你的用户ID> 换成 users.id，例如 /api/v1/auth/me 返回的 id）：
-- UPDATE users SET role = 'ADMIN' WHERE id = <你的用户ID>;
