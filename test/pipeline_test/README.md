# 全链路流水线测试（pipeline_test）

覆盖「创作发布 -> 提交收费申请 -> 审批回调 -> 商品上架 -> 买家下单 -> 付款核验 -> 永久阅读权益解锁 -> 下架后权益保留」完整闭环。

## 分层说明

1. `backend/`（`@Tag("pipeline")`）：从 Nacos `zhiguang-test / ZHIGUANG_GROUP / zhiguang-runtime.yaml` 读取测试数据源配置并连接隔离测试库 `zhiguang_auth_test`，走真实 Security、JWT、Controller、Service、事务与 SQL，仅 Mock 外部网络网关与对象存储。
   ```bash
   cd zhiguang_be
   NACOS_USERNAME=<nacos_user> NACOS_PASSWORD=<nacos_password> mvn -B -Dtest.excludedGroups= -Dgroups=pipeline test
   ```
2. `e2e/`（Playwright 双角色端到端）：作者与买家双上下文验证 `/create -> /apply -> /applications -> /post/:id -> /orders -> /post/:id`。
   ```bash
   npx playwright test test/pipeline_test/e2e/trade-pipeline.spec.ts --project=chromium
   ```
