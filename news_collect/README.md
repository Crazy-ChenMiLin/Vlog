# 资讯采集链路（Cloudflare Worker → D1 → MySQL）

## 当前部署状态（2026-12-12）

| 项 | 值 |
| --- | --- |
| Worker | `https://news.chenmilin.xyz`（Custom Domain；`zhiguang-news.2648740368-855.workers.dev` 仍可用作逃生口） |
| D1 | `zhiguang-news` / `5101da55-eafb-4b2e-b608-77d8010f09a8`（账号 `0855a037…b89b24a74`，zone `chenmilin.xyz` / `b960d5f6…9b3789`） |
| 频道 | `TestFlightCN, appinnfeed, sspai` |
| 首次采集 | 60 条 / 3 频道，D1 与 MySQL `zhiguang_auth.know_posts_bot` 已一致 |
| 手动补跑 | `POST /sync`（需 Bearer `SYNC_TOKEN`），排障时不用等 cron |
| GitHub 配置 | Variables `NEWS_WORKER_URL` / `ZG_API_BASE`，Secrets `NEWS_SYNC_TOKEN` / `AGENT_INTERNAL_TOKEN` 已写入 |

```
Cloudflare Cron Trigger (每 15 分钟)
  └─ cf-worker：抓 https://t.me/s/<channel> 公开预览页，解析后写 D1（按 channel+message_id 去重）
       └─ D1（SQLite）：news 表暂存，sync_run 表记录每次跑批统计
内网侧（GitHub self-hosted runner 或服务器 cron）
  └─ d1_pull.py：带 Bearer 令牌拉 Worker 的 /items（游标 id > lastId）
       └─ POST {后端}/api/internal/know-posts-bot/ingest（X-Agent-Internal-Token）
            └─ MySQL know_posts_bot（唯一键去重、入库后清 botfeed 缓存）
```

设计要点：

- **采集与写库分离**：Worker 不碰 MySQL，内网不碰 t.me；Worker 只出网抓取，内网只出站拉取，双向都不需要暴露数据库。
- **两层去重**：D1 的 `UNIQUE(channel, message_id)` + MySQL 的 `uk_channel_message`，重复拉取天然幂等。
- **游标在本地**：`d1_pull.py` 记 `.d1_watermark.json`（已 gitignore）；丢了也没关系，从头拉一遍只会被判为重复。
- **无明文密钥入库**：Worker 侧 `SYNC_TOKEN` 用 `wrangler secret`，拉取侧 `AGENT_INTERNAL_TOKEN` 用 GitHub Secrets。

## 一、部署 Worker

```bash
cd news_collect/cf-worker
npm install -D wrangler          # 或 npx wrangler
npx wrangler login               # 或设置 CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID

npx wrangler d1 create zhiguang-news      # 输出 database_id，填进 wrangler.toml
npx wrangler d1 execute zhiguang-news --file=schema.sql --remote
npx wrangler secret put SYNC_TOKEN        # 自己生成一个强随机串，拉取侧要用同一个

npx wrangler deploy
```

自定义域名：`wrangler.toml` 里用 `routes = [{ pattern = "news.chenmilin.xyz", custom_domain = true }]`，`deploy` 时 Cloudflare 自动建 DNS 记录与证书（zone 必须在本账号下）。若 deploy 没挂上，可用 API 显式建：

```bash
curl -X PUT "https://api.cloudflare.com/client/v4/accounts/$ACCT/workers/domains" \
  -H "X-Auth-Email: $EMAIL" -H "X-Auth-Key: $GLOBAL_KEY" -H "Content-Type: application/json" \
  -d '{"environment":"production","hostname":"news.chenmilin.xyz","service":"zhiguang-news","zone_id":"<zone_id>"}'
```

验证：

```bash
curl https://news.chenmilin.xyz/health
npx wrangler dev --test-scheduled          # 本地触发一次 cron
curl -H "Authorization: Bearer <SYNC_TOKEN>" "https://news.chenmilin.xyz/items?after=0&limit=5"
```

频道在 `wrangler.toml` 的 `[vars] CHANNELS` 里改（逗号分隔，不要带 `@`）；`MAX_PER_CHANNEL` 控制每频道每次解析条数。

## 二、配置拉取入库

后端需要先重启到包含 `/api/internal/know-posts-bot/ingest` 的版本（契约见 Swagger UI `/swagger-ui/index.html`，知识见 `zhiguang_be/docs/API interface/模块说明_资讯.md`）。

```bash
export NEWS_WORKER_URL="https://news.chenmilin.xyz"
export NEWS_SYNC_TOKEN="<与 Worker secret 相同>"
export ZG_API_BASE="http://127.0.0.1:8080"
export AGENT_INTERNAL_TOKEN="<后端内部令牌>"

python news_collect/d1_pull.py --dry-run     # 先看拉到什么
python news_collect/d1_pull.py               # 真正入库
python news_collect/d1_pull.py --reset       # 游标丢了/想全量重拉（靠唯一键去重）
```

## 三、定时执行

仓库内置 `.github/workflows/data-news-sync.yml`，每 15 分钟在 self-hosted runner 上跑一次。需要配置：

| 类型 | 名称 | 说明 |
| --- | --- | --- |
| Variable | `NEWS_WORKER_URL` | Worker 地址 |
| Variable | `ZG_API_BASE` | 后端地址，默认 `http://127.0.0.1:8080` |
| Secret | `NEWS_SYNC_TOKEN` | Worker 拉取令牌 |
| Secret | `AGENT_INTERNAL_TOKEN` | 后端内部接口令牌 |

也可以不用 GitHub，直接在部署后端那台机器上挂 crontab / systemd timer，脚本完全一样。

## 四、本地自测

```bash
# 解析器单测（无需网络，fixture 模拟 t.me 结构）
node --test news_collect/cf-worker/test/telegram.test.mjs

# 拉取器联调（.tmp/mock_worker.py 是本地假 Worker，不入库）
python .tmp/mock_worker.py &
python news_collect/d1_pull.py --worker-url http://127.0.0.1:8899 --sync-token devtoken --dry-run
```

## 五、常见问题

- **拉取返回 403**：Cloudflare Bot Fight 会拦 `Python-urllib` 默认 UA。`d1_pull.py` 已显式带 `User-Agent: zhiguang-news-puller/1.0`，自己写脚本时别忘了。
- **Worker 抓到 0 条**：先 `/stats` 看 `errors`；t.me 对部分 ASN 有风控，403/超时会在 `sync_run.errors` 里体现，换频道或稍后重试。
- **入库 401**：`AGENT_INTERNAL_TOKEN` 与后端实际值不一致（后端未配置该环境变量时过滤器返回 503）。另外后端必须是包含 `/api/internal/know-posts-bot/ingest` 的版本，旧进程会直接 401。
- **`/api/v1/know-posts-bot/channels` 401**：旧后端只放行了 `/feed`，重启到当前代码后两个公开接口都可用。
- **入库了但 Feed 没变**：入库会清 `botfeed:public:*` 缓存，若仍看不到，检查 `know_posts_bot.status='published'` 与 `published_at` 是否为空。
- **D1 免费额度**：10 万行写入/天，按 3 频道 × 20 条 × 96 次/天 ≈ 5.8k 行，余量充足。
- **D1 自增 id 不归零**：`DELETE FROM news` 后再采，id 会从上次最大值继续（SQLite AUTOINCREMENT 行为），游标仍是单调的，不影响拉取。
