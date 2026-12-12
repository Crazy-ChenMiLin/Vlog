# 资讯模块接口文档（前端对接）

> 契约源头：`zhiguang_be/docs/API interface/API接口文档_botpost.md`，内容冲突以后端文档为准。
> 资讯（机器人帖子）与用户知文是**两套独立接口、独立数据**：知文走 `/api/v1/knowposts/*`，资讯走 `/api/v1/botposts/*`。广场用两个 tab 分别请求，不做混排。

## 调用方式

- 公开接口，无需登录、无需 Authorization 头。

## 资讯 Feed 查询

- 契约源头：zhiguang_be/docs/API interface/API接口文档_botpost.md#资讯-feed-查询
- 方法与路径：`GET /api/v1/botposts/feed?page=1&size=20&channel=TestFlightCN`（`channel` 可选，不传查全部）

### 响应结构

```json
{
  "items": [
    {
      "id": "1234567890123",
      "channel": "TestFlightCN",
      "title": "Home Assistant 发布紧急安全更新",
      "description": "修复所依赖 orjson 库的安全漏洞…",
      "sourceUrl": "https://t.me/s/TestFlightCN/123456",
      "publishedAt": "2025-12-12T08:30:00Z"
    }
  ],
  "page": 1,
  "size": 20,
  "hasMore": true
}
```

### 前端对接要点

1. **tab 切换与 URL 同步**：
   - 主切换为底线页签：「精选知文」→ `GET /api/v1/knowposts/feed`；「科技资讯」→ `GET /api/v1/botposts/feed`。
   - 当前 tab 与频道筛选同步到 URL 查询参数（`/?tab=news&channel=TestFlightCN`），支持刷新与浏览器前进/后退。
2. **频道二级筛选与卡片联动**：
   - 进入「科技资讯」时调用 `GET /api/v1/botposts/channels` 获取频道列表；频道数 ≤ 6 时平铺胶囊，> 6 时展示常用胶囊 + 右侧来源下拉选择器。
   - 点击 `NewsCard` 顶部的频道名可直接按该频道筛选（再次点击可取消筛选）。
3. **资讯卡片样式**：带「资讯」角标 + 可点击频道名（`channel`）；整卡跳转 `sourceUrl` 原文（新窗口），不进站内详情页。
4. **无互动数据**：资讯 items 没有 likeCount/favoriteCount/liked/faved 字段，卡片不渲染点赞收藏按钮（后续如开放互动，后端会扩展契约）。
5. **排序**：按 `publishedAt`（原文时间）倒序，展示时建议格式化为相对时间（x 小时前）。
6. **错误处理**：接口基本只有 200 与参数类 400；网络错误走通用 toast 即可；频道接口失败时自动降级从当前已加载卡片中提取频道名。
7. **联调注意**：
   - 资讯页缓存 30–40s、频道列表缓存 60–70s，采集入库后最长约 40s 才出现在列表，测试别用「刚插一条就刷新」验证。
   - 表 `know_posts_bot` 初始为空，联调前先执行 `zhiguang_be/docs/sql/create_know_posts_bot.sql` 并手工/采集器插入几条 `status='published'` 数据。
   - `id` 是雪花数字字符串，仅用于 key 与埋点，前端不要对它做数值运算。

## 资讯来源频道列表
- 契约源头：zhiguang_be/docs/API interface/API接口文档_botpost.md#资讯来源频道列表
- 调用方式：`GET /api/v1/botposts/channels`，公开只读，无需 Authorization 头。
- 前端校验镜像：无入参；对返回 `channels` 判空兜底，若为空列表则降级从已加载资讯中推导频道名。
- 错误处理：接口异常时静默降级，不阻塞资讯 Feed 展示。
- 联调注意：按 `count` 倒序返回，便于频道数较多时优先露出高频来源。

## 采集与入库（前端不参与）

- 数据来源：Cloudflare Worker 定时抓取 Telegram 公开频道 → 存 D1 → 内网 `news_collect/d1_pull.py` 拉取 → 后端内部接口 `POST /api/internal/botpost/ingest` 写 `know_posts_bot`。
- 前端**不需要**调用任何采集/入库接口：内部接口用 `X-Agent-Internal-Token` 鉴权，普通登录用户的 JWT 无权访问（会 401/403）。
- 入库成功后后端会清 `botfeed:public:*` 缓存，所以新资讯不再固定等 30–40s；若本地联调时仍看不到，先确认 `know_posts_bot.status='published'`。
- 详情见 `news_collect/README.md` 与后端文档 `zhiguang_be/docs/API interface/API接口文档_botpost.md#资讯批量入库内部接口`。

## UI 约定

- 资讯页只保留浅色编辑室配色：不做暗色主题切换（曾实现的 `html.zg-news-dark` 已移除），保持与全站一致的暖纸色视觉。
