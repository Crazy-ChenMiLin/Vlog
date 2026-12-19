# 知光 CLI（`zg`）

知光社区的命令行工具：**在本地终端发文章、看文章**。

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
--description <摘要>  摘要；不传时取正文前 50 个字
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

## 其他命令

| 命令 | 作用 |
| --- | --- |
| `zg login` | 密码 / 验证码登录，登录态按 API 地址保存 |
| `zg send-code` | 发送短信或邮箱验证码（`LOGIN` / `REGISTER` / `RESET_PASSWORD`） |
| `zg logout` | 撤销 refresh token 并清除本地登录态 |
| `zg whoami [--json]` | 查看当前登录用户 |
| `zg publish <文件> [...]` | 发布文章 |
| `zg detail <文章ID> [--json]` | 查看知文详情 |
| `zg mine [--page 1] [--size 20] [--json]` | 查看我发布的文章（不含草稿） |

验证码登录示例：

```bash
zg send-code --identifier me@example.com --scene LOGIN
zg login --identifier me@example.com --code 123456
```

账号类型默认按是否包含 `@` 判断，也可用 `--type phone|email` 指定。

## 环境变量

| 变量 | 说明 |
| --- | --- |
| `ZG_API_BASE` | API 地址，默认 `https://web.chenmilin.xyz`；本地联调可设为 `http://localhost:8080` |
| `ZG_WEB_BASE` | 站点地址，用于拼文章链接，默认同 `ZG_API_BASE` |
| `ZG_TOKEN` | 直接使用指定 accessToken，优先于登录态文件 |
| `ZG_PASSWORD` | 密码登录用，适合脚本，避免交互输入 |
| `ZG_IDENTIFIER` | 登录 / 发送验证码时的账号 |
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

测试用本地 mock HTTP 服务完整走一遍：登录 → 建草稿 → 预签名 → PUT 上传 → 确认 → 元数据 → 发布，并覆盖 401 自动刷新、失败保留草稿和 `--dry-run`。**不需要真实后端和账号。**

## 已知限制

- 图片/视频会整体读入内存再上传，超大视频建议先用网页端上传。
- 重复 `publish` 会将 `publish_time` 重置为当前时间（后端行为）。
- 后端本身不校验发布时标题、正文是否齐全，完整性由前端/CLI 保证；本 CLI 在发布前要求标题和正文非空。
- 只能发布新文章或续传本 CLI 创建的草稿；暂不支持在 CLI 里编辑已有草稿的正文（可重新 `--draft` 上传覆盖）。
- 后端返回的错误信息会原样显示；如果返回 401，会自动尝试刷新一次。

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
