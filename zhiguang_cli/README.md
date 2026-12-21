# 知光 CLI（`zg`）

知光社区的命令行工具：**在本地终端登录、检索、阅读、发布与管理知光内容**。

站点入口：`https://web.chenmilin.xyz/cli`（安装命令与常用命令速查）；完整命令、选项与环境变量见本 README 及开发者文档 `/developers`。

它是纯客户端，不需要独立部署，也不依赖 MCP Server——直接调用知光后端 HTTP API。文章发布走的就是网页端同一条链路：

```text
创建草稿 → 申请预签名直传地址 → PUT 上传正文（+图片/视频）
        → 确认内容 → PATCH 元数据 → publish 发布
```

## 安装

需要 Node.js 18 或更高版本（用到内置 `fetch`）。

### 从 npm 安装（推荐）

```bash
npm install -g zhiguang-cli
zg --version
```

不想全局安装，也可以临时运行：

```bash
npx zhiguang-cli@latest --help
```

### 本地开发 / 从仓库安装

```bash
cd zhiguang_cli
npm link          # 之后可以直接在任意目录运行 zg
```

不安装也可以直接使用：`node cli.mjs --help`。

## 快速开始

```bash
# 1. 登录（交互输入密码，不回显）
zg login

# 2. 先看看会发生什么（不发请求、不需要登录）
zg publish article.md --dry-run

# 3. 正式发布
zg publish article.md --tags "java,编程" --visible public
```

`article.md` 示例：

```markdown
# 我的第一篇文章

正文内容……
```

不传 `--title` 时，CLI 会取正文中第一个 `# 标题` 作为标题，并把那一行从正文里移除；传了 `--title` 时正文保持原样。

## 文章发布选项

```text
zg publish <文章文件> [选项]

支持的文件：.md / .markdown / .txt / .html / .htm

--title <标题>        标题；不传则取正文第一个 "# 标题"，并从正文移除该行
--tags <标签>         标签，逗号分隔（最多 20 个），如 --tags "java,编程"
--visible <范围>      public | followers | school | private | unlisted，默认 public
--description <摘要>  摘要；不传时取正文前 50 个字（最长 50 个字符）
--image <文件>        上传一张图片，可重复多次（jpg/jpeg/png/webp/gif/bmp）
--video <文件>        上传一个视频（mp4/webm/mov/mkv）
--draft <草稿ID>      在已有草稿上继续，上传失败后重试时使用
--top                 发布时置顶
--dry-run             只打印计划，不发送请求
--help                查看帮助
```

示例：

```bash
zg publish article.md --title "我的文章" --tags "随笔,生活" --image cover.png
zg publish article.md --visible private --draft 123456789
```

发布成功后输出文章 ID 与链接：

```text
✓ 发布成功
  文章 ID：...
  链接：https://web.chenmilin.xyz/post/...
```

## 阅读与检索

公开内容可直接读取；未登录时 `feed` / `search` / `detail` 按匿名身份请求，已登录时带上令牌，返回与当前账号相关的状态（如 liked / faved、已解锁付费内容）。令牌过期时会先尝试刷新；刷新失败会提示登录态过期并按匿名身份读取公开内容，其他 401 仍按错误返回。

```bash
zg feed --page 1 --size 10
zg search "MCP" --size 5 --tags "编程,AI" --price-type free
zg search "MCP" --after <下一页 nextAfter>
zg suggest "知" --size 5
zg detail 123456789
zg markdown 123456789
zg news --channel GitHub --size 10
zg channels
zg sites 导航 --category ai
zg directory
zg comments 123456789 --page 1 --size 20
```

- `feed --price-type`：`all | free | paid`，`--size` 最大 50；
- `search --size` 最大 20，`--after` 传上一次返回的 `nextAfter` 翻页；
- 所有列表命令都支持 `--json` 输出原始接口响应；`markdown` / `directory` 输出原始文本；
- `markdown` 读取的是公开 Markdown 原文接口，非公开知文无法读取；付费未解锁时仅输出摘要与获取提示。

## 文章管理

```bash
# 更新标题、标签、摘要、可见性或置顶（至少传一项；--top 与 --no-top 互斥）
zg update 123456789 --title "新标题" --tags "java,编程" --description "新摘要" --visible private --top
zg update 123456789 --no-top

# 单独设置可见性 / 置顶 / 取消置顶
zg visibility 123456789 private
zg top 123456789
zg top 123456789 --off

# 发表评论
zg comment 123456789 "写得好"

# 删除文章：交互终端会二次确认；非交互环境必须加 --yes
zg delete 123456789 --yes
```

## 其他命令

| 命令 | 作用 |
| --- | --- |
| `zg login` | 密码 / 验证码登录，登录态按 API 地址保存 |
| `zg send-code` | 发送短信或邮箱验证码（`LOGIN` / `REGISTER` / `RESET_PASSWORD`） |
| `zg register` | 用验证码注册并自动登录；必须加 `--agree-terms` |
| `zg reset-password` | 用验证码重置密码；成功后清除本地登录态 |
| `zg logout` | 撤销 refresh token 并清除本地登录态 |
| `zg whoami [--json]` | 查看当前登录用户 |
| `zg feed [--page 1] [--size 20] [--price-type all] [--json]` | 查看首页知文流 |
| `zg search <关键词> [--size 20] [--tags ...] [--price-type all] [--after ...] [--json]` | 搜索知文 |
| `zg suggest <前缀> [--size 10] [--json]` | 搜索联想建议 |
| `zg detail <文章ID> [--json]` | 查看知文详情 |
| `zg markdown <文章ID>` | 输出公开知文 Markdown 原文 |
| `zg news [--page 1] [--size 20] [--channel ...] [--json]` | 查看资讯 Feed |
| `zg channels [--json]` | 查看资讯来源频道及条数 |
| `zg sites [关键词] [--category ...] [--json]` | 搜索或筛选站点导航 |
| `zg directory` | 输出 `llms.txt` 站点目录 |
| `zg comments <文章ID> [--page 1] [--size 20] [--json]` | 查看帖子评论 |
| `zg comment <文章ID> <评论内容>` | 发表评论 |
| `zg publish <文件> [...]` | 发布文章 |
| `zg update <文章ID> [选项]` | 更新标题 / 标签 / 摘要 / 可见性 / 置顶 |
| `zg visibility <文章ID> <范围>` | 设置可见性 |
| `zg top <文章ID> [--off]` | 置顶 / 取消置顶 |
| `zg delete <文章ID> [--yes]` | 删除文章（非交互环境必须加 `--yes`） |
| `zg mine [--page 1] [--size 20] [--json]` | 查看我发布的文章（不含草稿） |

验证码登录示例：

```bash
zg send-code --identifier me@example.com --scene LOGIN
zg login --identifier me@example.com --code 123456
```

注册与重置密码示例：

```bash
zg send-code --identifier me@example.com --scene REGISTER
zg register --identifier me@example.com --code 123456 --password '<密码>' --agree-terms

zg send-code --identifier me@example.com --scene RESET_PASSWORD
zg reset-password --identifier me@example.com --code 654321 --new-password '<新密码>'
```

账号类型默认按是否包含 `@` 判断，也可用 `--type phone|email` 指定。

## 环境变量

| 变量 | 说明 |
| --- | --- |
| `ZG_API_BASE` | API 地址，默认 `https://web.chenmilin.xyz`；本地联调可设为 `http://localhost:8080` |
| `ZG_WEB_BASE` | 站点地址，用于拼文章链接，默认同 `ZG_API_BASE` |
| `ZG_TOKEN` | 直接使用指定 accessToken，优先于登录态文件 |
| `ZG_PASSWORD` | 密码登录用，适合脚本，避免交互输入 |
| `ZG_IDENTIFIER` | 登录 / 注册 / 重置密码 / 发送验证码时的账号 |
| `ZG_CONFIG_DIR` | 登录态目录，默认 `~/.zhiguang` |

非交互环境（如 CI）示例：

```bash
ZG_TOKEN="<accessToken>" zg publish article.md --title "标题"
# 或
ZG_PASSWORD="<密码>" zg login --identifier me@example.com
```

## 登录态

- 登录成功后保存到 `~/.zhiguang/tokens.json`，按 API 地址分开存。
- accessToken 快过期时自动用 refreshToken 刷新；遇到 401 也会刷新并重试一次；刷新后旧 refreshToken 会被替换。
- 文件不会放进仓库，`ZG_TOKEN` 环境变量也不会写入文件。
- `--password` 会出现在命令行历史里，建议用交互输入或 `ZG_PASSWORD`。

## 测试

```bash
cd zhiguang_cli
npm test
```

测试用本地 mock HTTP 服务完整走一遍登录 → 建草稿 → 预签名 → PUT 上传 → 确认 → 元数据 → 发布，并覆盖 401 自动刷新、失败保留草稿和 `--dry-run`；同时覆盖浏览/检索（feed、search、suggest、markdown、news、channels、sites、directory、comments）、文章管理（update、visibility、top、delete）、评论，以及注册 / 重置密码。**不需要真实后端和账号。**

## 已知限制

- 图片/视频会整体读入内存再上传，超大视频建议先用网页端上传。
- 重复 `publish` 会将 `publish_time` 重置为当前时间（后端行为）。
- 后端本身不校验发布时标题、正文是否齐全，完整性由前端/CLI 保证；本 CLI 在发布前要求标题和正文非空。
- 只能发布新文章或续传本 CLI 创建的草稿；暂不支持在 CLI 里编辑已有草稿的正文（可重新 `--draft` 上传覆盖）。`update` 只更新标题、标签、摘要、可见性和置顶等元数据。
- 当前 CLI 聚焦账号、阅读检索、文章发布/管理、评论等常用内容链路；市集下单/支付、关注/粉丝、点赞/收藏等接口暂未封装成单独命令，可通过网页端或 MCP 的全量接口工具调用。
- 后端返回的错误信息会原样显示；如果返回 401，会自动尝试刷新一次。注册必须显式传 `--agree-terms`；重置密码后服务端会撤销全部刷新令牌，CLI 会清除本地登录态。

## 发布（维护者）

发布到 npm 使用 GitHub Actions + npm Trusted Publishing（OIDC），不在仓库保存 npm token。

首次发布必须先由维护者在本机交互式发布：npm 目前不支持为尚不存在的包预配置 Trusted Publisher。

```bash
npm login --registry=https://registry.npmjs.org
npm test
npm publish --registry=https://registry.npmjs.org --access public
```

首版发布后，在 npm 包设置 → Trusted Publisher 选择 GitHub Actions，仓库填 `Crazy-ChenMiLin/Vlog`，Workflow 填 `release-cli.yml`。

当前自动化（主要方式）：

- `Docs · API（API 文档同步）` 完成后，如果这次提交确实修改了 `zhiguang_be/docs/API interface/openapi.json`，`Release · CLI` 会自动：
  1. 把 `zhiguang_cli/package.json` 的 patch 版本 +1 并提交到 main；
  2. 运行消费者契约检查（`test/contract/check_consumer_contracts.mjs`）和 `npm test`；
  3. 通过 OIDC 发布到 npm。
- 没改 OpenAPI 时不会发布。
- push 到 main 且改动 `zhiguang_cli/**` 的代码/文档也会自动升版发布。
- 需要在 npm 包设置里保留 Trusted Publisher：GitHub Actions / 仓库 `Crazy-ChenMiLin/Vlog` / workflow `release-cli.yml`。

手动指定版本（需要时）：

```bash
cd zhiguang_cli
npm version patch --no-git-tag-version   # 例如 0.1.1 -> 0.1.2
git add package.json
git commit -m "chore(cli): release 0.1.2"
git tag cli-v0.1.2
git push
git push origin cli-v0.1.2
```

tag 会触发 `.github/workflows/release-cli.yml`：校验 tag 与 `package.json` 版本一致 → 契约检查 → `npm test` → `npm publish`。也可以在 Actions 手动运行该 workflow，`force_publish=true` 时强制自动升版发布。

> 如果本机 npm 还是国内镜像（`registry.npmmirror.com`），发布相关命令务必带 `--registry=https://registry.npmjs.org` 或先切回官方源；镜像只读，不能发布。
