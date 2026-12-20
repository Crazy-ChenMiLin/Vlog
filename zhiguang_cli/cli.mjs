#!/usr/bin/env node
import fs from "node:fs";
import { parseArgs, parsePositiveInt } from "./lib/args.mjs";
import { resolveConfig } from "./lib/config.mjs";
import { ApiError, CliError } from "./lib/errors.mjs";
import { ZhiguangClient } from "./lib/client.mjs";
import { parseTags, publishArticle, VISIBLE_VALUES } from "./lib/publish.mjs";
import { promptHidden, promptLine } from "./lib/prompt.mjs";
import {
  printChannels,
  printComments,
  printNewsPage,
  printPostPage,
  printSearchResults,
  printSites,
} from "./lib/display.mjs";

const VERSION = JSON.parse(fs.readFileSync(new URL("./package.json", import.meta.url), "utf8")).version;
const SEND_CODE_SCENES = ["LOGIN", "REGISTER", "RESET_PASSWORD"];
const PRICE_TYPES = ["all", "free", "paid"];

const MAIN_HELP = `知光命令行（zg）v${VERSION}

用法：zg <命令> [选项]

账号：
  login           登录（密码或验证码），登录态按 API 地址保存
  send-code       发送短信/邮箱验证码（登录、注册、重置密码用）
  register        注册新账号并自动登录（需 --agree-terms）
  reset-password  用验证码重置密码
  logout          退出登录并清除本地登录态
  whoami          查看当前登录用户

阅读 / 检索：
  feed            查看首页知文流             zg feed [--page 1] [--size 20] [--price-type all] [--json]
  search          搜索知文                   zg search <关键词> [--size 20] [--tags ...] [--price-type all] [--json]
  suggest         搜索联想建议               zg suggest <前缀> [--size 10] [--json]
  detail          查看知文详情               zg detail <文章ID> [--json]
  markdown        输出公开知文 Markdown 原文 zg markdown <文章ID>
  news            查看资讯 Feed              zg news [--page 1] [--size 20] [--channel ...] [--json]
  channels        查看资讯来源频道           zg channels [--json]
  sites           搜索或筛选站点导航         zg sites [关键词] [--category ai] [--json]
  directory       输出 llms.txt 站点目录     zg directory
  comments        查看帖子评论               zg comments <文章ID> [--page 1] [--size 20] [--json]
  comment         发表评论                   zg comment <文章ID> <评论内容>

创作 / 管理：
  publish         发布 Markdown / 文本文章   zg publish <文件> [选项]
  update          更新文章元数据             zg update <文章ID> [--title ...] [--tags ...] [--description ...] [--visible ...] [--top | --no-top]
  visibility      设置文章可见性             zg visibility <文章ID> <public|followers|school|private|unlisted>
  top             置顶文章                   zg top <文章ID> [--off]
  delete          删除文章（需确认）         zg delete <文章ID> [--yes]
  mine            查看我发布的文章           zg mine [--page 1] [--size 20] [--json]
  help            显示本帮助

常用环境变量：
  ZG_API_BASE     API 地址，默认 https://web.chenmilin.xyz
  ZG_WEB_BASE     站点地址，用于拼文章链接，默认同 ZG_API_BASE
  ZG_TOKEN        直接使用指定 accessToken（优先于登录态文件）
  ZG_PASSWORD     密码登录用，避免交互输入
  ZG_IDENTIFIER   登录 / 注册 / 重置密码时的账号
  ZG_CONFIG_DIR   登录态目录，默认 ~/.zhiguang

示例：
  zg login
  zg feed --page 1 --size 10 --json
  zg search "MCP" --tags "编程" --price-type free
  zg publish article.md --tags "java,编程" --visible public
  zg publish article.md --dry-run

运行 zg <命令> --help 查看该命令的详细用法。`;

const LOGIN_HELP = `用法：zg login [选项]

选项：
  --identifier <账号>   手机号或邮箱；不传时交互输入（也可用 ZG_IDENTIFIER）
  --password <密码>     密码（不推荐写在命令里，建议用 ZG_PASSWORD 或交互输入）
  --code <验证码>       用短信/邮箱验证码登录（先运行 zg send-code 获取）
  --type <phone|email>  账号类型；默认按是否包含 @ 自动判断
  --help                显示本帮助

示例：
  zg login
  zg login --identifier me@example.com
  zg login --identifier 13800138000 --code 123456`;

const SEND_CODE_HELP = `用法：zg send-code [选项]

选项：
  --identifier <账号>   手机号或邮箱；不传时交互输入（也可用 ZG_IDENTIFIER）
  --type <phone|email>  账号类型；默认按是否包含 @ 自动判断
  --scene <场景>        LOGIN | REGISTER | RESET_PASSWORD，默认 LOGIN
  --email <邮箱>        可选，验证码投递邮箱
  --help                显示本帮助

示例：
  zg send-code --identifier me@example.com
  zg login --identifier me@example.com --code 123456`;

const PUBLISH_HELP = `用法：zg publish <文章文件> [选项]

支持的文章文件：.md / .markdown / .txt / .html / .htm

选项：
  --title <标题>          标题；不填时取正文里第一个 "# 标题" 作为标题，并从正文移除该行
  --tags <标签>           标签，逗号分隔，例如 --tags "java,编程"（最多 20 个）
  --visible <范围>        可见性：${VISIBLE_VALUES.join(" | ")}，默认 public
  --description <摘要>    摘要；不填时取正文前 50 个字（最长 50 个字符）
  --image <文件>          上传一张图片，可重复多次（jpg/jpeg/png/webp/gif/bmp）
  --video <文件>          上传一个视频（mp4/webm/mov/mkv）
  --draft <草稿ID>        在已有草稿上继续（上传失败后重试时使用）
  --top                   发布时置顶
  --dry-run               只打印计划，不发送请求、不登录
  --help                  显示本帮助

示例：
  zg publish article.md
  zg publish article.md --title "我的文章" --tags "随笔,生活" --visible public
  zg publish article.md --image cover.png --image img2.jpg
  zg publish article.md --draft 123456789`;

const EXTRA_HELP = {
  register: `用法：zg register [选项]

先运行 zg send-code --identifier <账号> --scene REGISTER 获取验证码。

选项：
  --identifier <账号>   手机号或邮箱（也可用 ZG_IDENTIFIER）
  --type <phone|email>  账号类型；默认按是否包含 @ 自动判断
  --code <验证码>       注册验证码
  --password <密码>     可选；设置登录密码
  --agree-terms         同意服务条款（必填）
  --help                显示本帮助

示例：
  zg send-code --identifier me@example.com --scene REGISTER
  zg register --identifier me@example.com --code 123456 --password <密码> --agree-terms`,
  "reset-password": `用法：zg reset-password [选项]

先运行 zg send-code --identifier <账号> --scene RESET_PASSWORD 获取验证码。

选项：
  --identifier <账号>      手机号或邮箱（也可用 ZG_IDENTIFIER）
  --type <phone|email>     账号类型；默认按是否包含 @ 自动判断
  --code <验证码>          重置密码验证码
  --new-password <新密码>  新密码；不传时在交互终端隐藏输入
  --help                   显示本帮助

示例：
  zg send-code --identifier me@example.com --scene RESET_PASSWORD
  zg reset-password --identifier me@example.com --code 123456 --new-password <新密码>`,
  feed: `用法：zg feed [选项]

选项：
  --page <页码>        页码，默认 1
  --size <条数>        每页条数，1-50，默认 20
  --price-type <类型>  all | free | paid，默认 all
  --json               输出原始 JSON
  --help               显示本帮助

示例：
  zg feed
  zg feed --page 2 --size 10 --price-type paid --json`,
  search: `用法：zg search <关键词> [选项]

选项：
  --size <条数>        返回条数，1-20，默认 20
  --tags <标签>        标签过滤，逗号分隔
  --price-type <类型>  all | free | paid，默认 all
  --after <游标>       上一页返回的 nextAfter，用于继续翻页
  --json               输出原始 JSON
  --help               显示本帮助

示例：
  zg search "MCP" --size 5 --tags "编程" --price-type free
  zg search "MCP" --after <nextAfter>`,
  suggest: `用法：zg suggest <前缀> [选项]

选项：
  --size <条数>  返回条数，1-20，默认 10
  --json         输出原始 JSON
  --help         显示本帮助`,
  markdown: `用法：zg markdown <文章ID>

输出公开知文的 Markdown 原文（非公开知文不可读取；付费未解锁仅输出摘要与获取提示）。`,
  news: `用法：zg news [选项]

选项：
  --page <页码>       页码，默认 1
  --size <条数>       每页条数，1-50，默认 20
  --channel <频道>    来源频道，可选
  --json              输出原始 JSON
  --help              显示本帮助

示例：
  zg news --channel GitHub --size 10`,
  channels: `用法：zg channels [--json]

查看资讯来源频道及各自条数。`,
  sites: `用法：zg sites [关键词] [选项]

选项：
  --category <分类>  分类 key，如 all / cloud / ai / tools / portal / service
  --json             输出原始 JSON
  --help             显示本帮助

示例：
  zg sites 导航 --category ai`,
  directory: `用法：zg directory

输出 llmstxt.org 格式的站点目录（llms.txt）。`,
  comments: `用法：zg comments <文章ID> [选项]

选项：
  --page <页码>  页码，默认 1
  --size <条数>  每页条数，默认 20
  --json         输出原始 JSON
  --help         显示本帮助`,
  comment: `用法：zg comment <文章ID> <评论内容>

发表评论；需要登录，评论内容最长 1024 字。`,
  delete: `用法：zg delete <文章ID> [--yes]

删除文章（后端为软删除）。非交互环境必须加 --yes；交互终端会二次确认。`,
  visibility: `用法：zg visibility <文章ID> <范围>

范围：${VISIBLE_VALUES.join(" | ")}`,
  top: `用法：zg top <文章ID> [--off]

不带 --off 时置顶；加 --off 取消置顶。`,
  update: `用法：zg update <文章ID> [选项]

至少提供以下一项：
  --title <标题>        新标题
  --tags <标签>         新标签，逗号分隔（最多 20 个）
  --description <摘要>  新摘要（最长 50 个字符；传空串可清空）
  --visible <范围>      新可见性：${VISIBLE_VALUES.join(" | ")}
  --top                 置顶
  --no-top              取消置顶
  --help                显示本帮助

示例：
  zg update 1001 --title "新标题" --tags "java,编程"
  zg update 1001 --visible private --no-top`,
};

function hasHelp(args) {
  return args.includes("--help") || args.includes("-h");
}

function showHelpIfRequested(command, args) {
  if (!hasHelp(args)) return false;
  console.log(EXTRA_HELP[command]);
  return true;
}

function normalizePriceType(raw) {
  const value = String(raw ?? "all").toLowerCase();
  if (!PRICE_TYPES.includes(value)) {
    throw new CliError(`--price-type 只能是：${PRICE_TYPES.join(" | ")}`);
  }
  return value;
}

function printRawText(text) {
  const value = text === null || text === undefined ? "" : String(text);
  if (!value) return;
  process.stdout.write(value.endsWith("\n") ? value : `${value}\n`);
}

function detectIdentifierType(opts, identifier) {
  const rawType = (opts.type || (identifier.includes("@") ? "email" : "phone")).toLowerCase();
  if (rawType === "email") return "EMAIL";
  if (rawType === "phone") return "PHONE";
  throw new CliError("--type 只能是 phone 或 email");
}

async function cmdLogin(config, args) {
  if (hasHelp(args)) {
    console.log(LOGIN_HELP);
    return;
  }
  const { opts, positional } = parseArgs(args, {
    values: ["identifier", "password", "code", "type"],
  });
  if (positional.length > 0) throw new CliError("login 不接受多余的位置参数");

  const interactive = Boolean(process.stdin.isTTY);
  let identifier = (opts.identifier || process.env.ZG_IDENTIFIER || "").trim();
  if (!identifier) {
    if (!interactive) throw new CliError("非交互环境请用 --identifier 指定手机号或邮箱");
    identifier = (await promptLine("知光账号（手机号或邮箱）：")).trim();
  }
  if (!identifier) throw new CliError("账号不能为空");
  const identifierType = detectIdentifierType(opts, identifier);

  const code = opts.code;
  let password = opts.password ?? process.env.ZG_PASSWORD;
  if (!code && !password) {
    if (!interactive) {
      throw new CliError("非交互环境请通过 ZG_PASSWORD 提供密码，或用 --code 指定验证码");
    }
    password = await promptHidden("密码（输入不回显）：");
    if (!password) throw new CliError("密码不能为空");
  }

  const client = new ZhiguangClient(config);
  console.log(`正在登录：${config.apiBase}`);
  const user = await client.login({
    identifier,
    identifierType,
    password: code ? undefined : password,
    code,
  });
  const name = user.nickname || user.zhId || `用户 ${user.id ?? ""}`;
  console.log(`✓ 登录成功：${name}`);
  console.log(`  登录态已保存（按 API 地址区分）：${config.tokenFile}`);
}

async function cmdSendCode(config, args) {
  if (hasHelp(args)) {
    console.log(SEND_CODE_HELP);
    return;
  }
  const { opts, positional } = parseArgs(args, {
    values: ["identifier", "type", "scene", "email"],
  });
  if (positional.length > 0) throw new CliError("send-code 不接受多余的位置参数");

  const interactive = Boolean(process.stdin.isTTY);
  let identifier = (opts.identifier || process.env.ZG_IDENTIFIER || "").trim();
  if (!identifier) {
    if (!interactive) throw new CliError("非交互环境请用 --identifier 指定手机号或邮箱");
    identifier = (await promptLine("知光账号（手机号或邮箱）：")).trim();
  }
  if (!identifier) throw new CliError("账号不能为空");
  const identifierType = detectIdentifierType(opts, identifier);
  const scene = (opts.scene || "LOGIN").toUpperCase();
  if (!SEND_CODE_SCENES.includes(scene)) {
    throw new CliError(`--scene 只能是：${SEND_CODE_SCENES.join(" | ")}`);
  }

  const client = new ZhiguangClient(config);
  const data = await client.sendCode({
    identifier,
    identifierType,
    scene,
    deliveryEmail: opts.email,
  });
  console.log(`✓ 验证码已发送到 ${identifier}（场景 ${scene}），${data?.expireSeconds ?? "?"} 秒内有效`);
  console.log(`  获取验证码后运行：zg login --identifier ${identifier} --code <验证码>`);
}

async function cmdLogout(config, args) {
  if (hasHelp(args)) {
    console.log("用法：zg logout\n\n撤销当前 API 地址保存的 refresh token，并删除本地登录态。\n不会影响 ZG_TOKEN 环境变量。");
    return;
  }
  const { positional } = parseArgs(args, {});
  if (positional.length > 0) throw new CliError("logout 不接受位置参数");

  const client = new ZhiguangClient(config);
  const stored = client.tokens();
  const hadStored = Boolean(stored && (stored.accessToken || stored.refreshToken));
  await client.logout();
  console.log(hadStored ? "✓ 已退出登录并清除本地登录态" : "本地没有保存的登录态（无需清理）");
  if (client.envToken()) console.log("提示：ZG_TOKEN 环境变量不会被清除。");
}

async function cmdWhoami(config, args) {
  if (hasHelp(args)) {
    console.log("用法：zg whoami [--json]\n\n查看当前登录用户（需要登录或设置 ZG_TOKEN）。");
    return;
  }
  const { opts, positional } = parseArgs(args, { flags: ["json"] });
  if (positional.length > 0) throw new CliError("whoami 不接受位置参数");

  const client = new ZhiguangClient(config);
  const user = await client.me();
  if (opts.json) {
    console.log(JSON.stringify(user, null, 2));
    return;
  }
  console.log(`昵称：${user?.nickname || "（无）"}`);
  console.log(`用户 ID：${user?.id ?? "?"}`);
  if (user?.zhId) console.log(`知光号：${user.zhId}`);
  if (user?.role) console.log(`角色：${user.role}`);
  if (user?.email) console.log(`邮箱：${user.email}`);
  if (user?.phone) console.log(`手机：${user.phone}`);
}

async function cmdPublish(config, args) {
  if (hasHelp(args)) {
    console.log(PUBLISH_HELP);
    return;
  }
  const { opts, positional } = parseArgs(args, {
    values: ["title", "tags", "visible", "description", "image", "video", "draft"],
    flags: ["dry-run", "top"],
    repeatable: ["image"],
  });
  if (positional.length !== 1) {
    throw new CliError("用法：zg publish <文章文件> [选项]\n运行 zg publish --help 查看全部选项");
  }
  const visible = opts.visible || "public";
  if (!VISIBLE_VALUES.includes(visible)) {
    throw new CliError(`--visible 只能是：${VISIBLE_VALUES.join(" | ")}`);
  }
  await publishArticle(config, {
    file: positional[0],
    title: opts.title,
    tagsRaw: opts.tags,
    visible,
    description: opts.description,
    images: opts.image || [],
    video: opts.video,
    draftId: opts.draft,
    isTop: Boolean(opts.top),
    dryRun: Boolean(opts["dry-run"]),
  });
}

async function cmdDetail(config, args) {
  if (hasHelp(args)) {
    console.log("用法：zg detail <文章ID> [--json]\n\n查看知文详情（公开知文无需登录；非公开知文需要登录）。");
    return;
  }
  const { opts, positional } = parseArgs(args, { flags: ["json"] });
  if (positional.length !== 1) throw new CliError("用法：zg detail <文章ID> [--json]");

  const client = new ZhiguangClient(config);
  const post = await client.detail(positional[0]);
  if (opts.json || !post || typeof post !== "object") {
    console.log(JSON.stringify(post, null, 2));
    return;
  }
  const id = post.id ?? positional[0];
  console.log(`标题：${post.title ?? "（无）"}`);
  console.log(`文章 ID：${id}`);
  console.log(`作者：${post.authorNickname ?? "（未知）"}`);
  console.log(`可见性：${post.visible ?? "（未知）"}`);
  if (post.description) console.log(`摘要：${post.description}`);
  if (typeof post.canRead === "boolean") console.log(`可读：${post.canRead ? "是" : "否"}`);
  console.log(`链接：${config.webBase}/post/${id}`);
}

async function cmdMine(config, args) {
  if (hasHelp(args)) {
    console.log("用法：zg mine [--page 1] [--size 20] [--json]\n\n查看我发布的文章（不含草稿）。");
    return;
  }
  const { opts, positional } = parseArgs(args, {
    values: ["page", "size"],
    flags: ["json"],
  });
  if (positional.length > 0) throw new CliError("mine 不接受位置参数");
  const page = parsePositiveInt(opts.page, "--page", 1);
  const size = parsePositiveInt(opts.size, "--size", 20);

  const client = new ZhiguangClient(config);
  const data = await client.mine({ page, size });
  if (opts.json) {
    console.log(JSON.stringify(data, null, 2));
    return;
  }
  const items = Array.isArray(data?.items) ? data.items : [];
  if (!items.length) {
    console.log("还没有已发布的文章");
    return;
  }
  const offset = (page - 1) * size;
  items.forEach((item, index) => {
    console.log(`${offset + index + 1}. [${item.id ?? "?"}] ${item.title || "（无标题）"}`);
  });
  if (data?.hasMore) console.log(`…还有更多（当前第 ${data.page ?? page} 页）`);
}

async function cmdRegister(config, args) {
  if (showHelpIfRequested("register", args)) return;
  const { opts, positional } = parseArgs(args, {
    values: ["identifier", "code", "password", "type"],
    flags: ["agree-terms"],
  });
  if (positional.length > 0) throw new CliError("register 不接受多余的位置参数");

  const interactive = Boolean(process.stdin.isTTY);
  let identifier = (opts.identifier || process.env.ZG_IDENTIFIER || "").trim();
  if (!identifier) {
    if (!interactive) throw new CliError("非交互环境请用 --identifier 指定手机号或邮箱");
    identifier = (await promptLine("知光账号（手机号或邮箱）：")).trim();
  }
  if (!identifier) throw new CliError("账号不能为空");
  const identifierType = detectIdentifierType(opts, identifier);
  if (!opts["agree-terms"]) {
    throw new CliError("注册需要同意服务条款，请在命令中加 --agree-terms");
  }
  const code = (opts.code || "").trim();
  if (!code) {
    throw new CliError("请先用 zg send-code --scene REGISTER 获取验证码，再用 --code 指定验证码");
  }
  if (opts.password !== undefined && !String(opts.password).trim()) {
    throw new CliError("密码不能为空");
  }

  const client = new ZhiguangClient(config);
  console.log(`正在注册：${config.apiBase}`);
  const user = await client.register({
    identifier,
    identifierType,
    code,
    password: opts.password,
    agreeTerms: true,
  });
  const name = user.nickname || user.zhId || `用户 ${user.id ?? ""}`;
  console.log(`✓ 注册成功：${name}`);
  console.log(`  登录态已保存（按 API 地址区分）：${config.tokenFile}`);
}

async function cmdResetPassword(config, args) {
  if (showHelpIfRequested("reset-password", args)) return;
  const { opts, positional } = parseArgs(args, {
    values: ["identifier", "type", "code", "new-password"],
  });
  if (positional.length > 0) throw new CliError("reset-password 不接受多余的位置参数");

  const interactive = Boolean(process.stdin.isTTY);
  let identifier = (opts.identifier || process.env.ZG_IDENTIFIER || "").trim();
  if (!identifier) {
    if (!interactive) throw new CliError("非交互环境请用 --identifier 指定手机号或邮箱");
    identifier = (await promptLine("知光账号（手机号或邮箱）：")).trim();
  }
  if (!identifier) throw new CliError("账号不能为空");
  const identifierType = detectIdentifierType(opts, identifier);
  const code = (opts.code || "").trim();
  if (!code) {
    throw new CliError("请先用 zg send-code --scene RESET_PASSWORD 获取验证码，再用 --code 指定验证码");
  }
  let newPassword = opts["new-password"];
  if (!newPassword) {
    if (!interactive) throw new CliError("非交互环境请用 --new-password 指定新密码");
    newPassword = await promptHidden("新密码（输入不回显）：");
  }
  if (!newPassword || !String(newPassword).trim()) throw new CliError("新密码不能为空");

  const client = new ZhiguangClient(config);
  await client.resetPassword({ identifier, identifierType, code, newPassword });
  try {
    client.clearTokens();
  } catch (err) {
    console.error(`警告：密码已重置，但清除本地登录态失败：${err.message}；请手动删除 ${config.tokenFile} 或运行 zg logout。`);
  }
  console.log("✓ 密码已重置，请重新登录（服务端已撤销刷新令牌）");
}

async function cmdFeed(config, args) {
  if (showHelpIfRequested("feed", args)) return;
  const { opts, positional } = parseArgs(args, {
    values: ["page", "size", "price-type"],
    flags: ["json"],
  });
  if (positional.length > 0) throw new CliError("feed 不接受位置参数");

  const page = parsePositiveInt(opts.page, "--page", 1);
  const size = parsePositiveInt(opts.size, "--size", 20, 50);
  const priceType = normalizePriceType(opts["price-type"]);
  const client = new ZhiguangClient(config);
  const data = await client.feed({ page, size, priceType });
  if (opts.json) {
    console.log(JSON.stringify(data, null, 2));
    return;
  }
  printPostPage(data, { page, size, empty: "首页还没有内容" });
}

async function cmdSearch(config, args) {
  if (showHelpIfRequested("search", args)) return;
  const { opts, positional } = parseArgs(args, {
    values: ["size", "tags", "price-type", "after"],
    flags: ["json"],
  });
  if (positional.length !== 1) throw new CliError("用法：zg search <关键词> [选项]");
  const q = positional[0].trim();
  if (!q) throw new CliError("搜索关键词不能为空");

  const size = parsePositiveInt(opts.size, "--size", 20, 20);
  const priceType = normalizePriceType(opts["price-type"]);
  const client = new ZhiguangClient(config);
  const data = await client.search({
    q,
    size,
    tags: opts.tags || undefined,
    after: opts.after || undefined,
    priceType,
  });
  if (opts.json) {
    console.log(JSON.stringify(data, null, 2));
    return;
  }
  printSearchResults(data);
}

async function cmdSuggest(config, args) {
  if (showHelpIfRequested("suggest", args)) return;
  const { opts, positional } = parseArgs(args, {
    values: ["size"],
    flags: ["json"],
  });
  if (positional.length !== 1) throw new CliError("用法：zg suggest <前缀> [选项]");
  const prefix = positional[0].trim();
  if (!prefix) throw new CliError("联想前缀不能为空");

  const size = parsePositiveInt(opts.size, "--size", 10, 20);
  const client = new ZhiguangClient(config);
  const data = await client.suggest({ prefix, size });
  if (opts.json) {
    console.log(JSON.stringify(data, null, 2));
    return;
  }
  const items = Array.isArray(data?.items) ? data.items : [];
  if (!items.length) {
    console.log("没有联想词");
    return;
  }
  items.forEach((item, index) => console.log(`${index + 1}. ${item}`));
}

async function cmdMarkdown(config, args) {
  if (showHelpIfRequested("markdown", args)) return;
  const { positional } = parseArgs(args, {});
  if (positional.length !== 1) throw new CliError("用法：zg markdown <文章ID>");

  const client = new ZhiguangClient(config);
  const data = await client.postMarkdown(positional[0]);
  printRawText(data);
}

async function cmdNews(config, args) {
  if (showHelpIfRequested("news", args)) return;
  const { opts, positional } = parseArgs(args, {
    values: ["page", "size", "channel"],
    flags: ["json"],
  });
  if (positional.length > 0) throw new CliError("news 不接受位置参数");

  const page = parsePositiveInt(opts.page, "--page", 1);
  const size = parsePositiveInt(opts.size, "--size", 20, 50);
  const client = new ZhiguangClient(config);
  const data = await client.news({ page, size, channel: opts.channel || undefined });
  if (opts.json) {
    console.log(JSON.stringify(data, null, 2));
    return;
  }
  printNewsPage(data, { page, size });
}

async function cmdChannels(config, args) {
  if (showHelpIfRequested("channels", args)) return;
  const { opts, positional } = parseArgs(args, { flags: ["json"] });
  if (positional.length > 0) throw new CliError("channels 不接受位置参数");

  const client = new ZhiguangClient(config);
  const data = await client.newsChannels();
  if (opts.json) {
    console.log(JSON.stringify(data, null, 2));
    return;
  }
  printChannels(data);
}

async function cmdSites(config, args) {
  if (showHelpIfRequested("sites", args)) return;
  const { opts, positional } = parseArgs(args, {
    values: ["category"],
    flags: ["json"],
  });
  if (positional.length > 1) throw new CliError("用法：zg sites [关键词] [选项]");
  const q = positional[0]?.trim();
  if (q && q.length > 50) throw new CliError("站点搜索关键词最长 50 个字符");

  const client = new ZhiguangClient(config);
  const data = await client.sites({ q: q || undefined, category: opts.category || undefined });
  if (opts.json) {
    console.log(JSON.stringify(data, null, 2));
    return;
  }
  printSites(data);
}

async function cmdDirectory(config, args) {
  if (showHelpIfRequested("directory", args)) return;
  const { positional } = parseArgs(args, {});
  if (positional.length > 0) throw new CliError("directory 不接受位置参数");

  const client = new ZhiguangClient(config);
  const data = await client.siteDirectory();
  printRawText(data);
}

async function cmdComments(config, args) {
  if (showHelpIfRequested("comments", args)) return;
  const { opts, positional } = parseArgs(args, {
    values: ["page", "size"],
    flags: ["json"],
  });
  if (positional.length !== 1) throw new CliError("用法：zg comments <文章ID> [选项]");

  const page = parsePositiveInt(opts.page, "--page", 1);
  const size = parsePositiveInt(opts.size, "--size", 20);
  const client = new ZhiguangClient(config);
  const data = await client.comments({ postId: positional[0], page, size });
  if (opts.json) {
    console.log(JSON.stringify(data, null, 2));
    return;
  }
  printComments(data);
}

async function cmdComment(config, args) {
  if (showHelpIfRequested("comment", args)) return;
  const { positional } = parseArgs(args, {});
  if (positional.length !== 2) throw new CliError("用法：zg comment <文章ID> <评论内容>");
  const content = positional[1];
  if (!content.trim()) throw new CliError("评论内容不能为空");
  if (content.length > 1024) throw new CliError("评论内容最多 1024 个字符");

  const client = new ZhiguangClient(config);
  await client.createComment({ postId: positional[0], content });
  console.log("✓ 评论已发表");
}

async function cmdDelete(config, args) {
  if (showHelpIfRequested("delete", args)) return;
  const { opts, positional } = parseArgs(args, { flags: ["yes"] });
  if (positional.length !== 1) throw new CliError("用法：zg delete <文章ID> [--yes]");
  const postId = positional[0];
  if (!opts.yes) {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      throw new CliError("删除文章需要交互终端确认；非交互环境请加 --yes 直接执行");
    }
    const answer = await promptLine(`确认删除文章 ${postId}？此操作不可撤销（y/N）：`);
    if (!/^y(es)?$/i.test(answer.trim())) throw new CliError("已取消删除", 130);
  }

  const client = new ZhiguangClient(config);
  await client.deletePost(postId);
  console.log(`✓ 已删除文章 ${postId}`);
}

async function cmdVisibility(config, args) {
  if (showHelpIfRequested("visibility", args)) return;
  const { positional } = parseArgs(args, {});
  if (positional.length !== 2) {
    throw new CliError(`用法：zg visibility <文章ID> <${VISIBLE_VALUES.join("|")}>`);
  }
  const visible = positional[1];
  if (!VISIBLE_VALUES.includes(visible)) {
    throw new CliError(`可见性只能是：${VISIBLE_VALUES.join(" | ")}`);
  }

  const client = new ZhiguangClient(config);
  await client.patchVisibility(positional[0], visible);
  console.log(`✓ 可见性已更新为 ${visible}`);
}

async function cmdTop(config, args) {
  if (showHelpIfRequested("top", args)) return;
  const { opts, positional } = parseArgs(args, { flags: ["off"] });
  if (positional.length !== 1) throw new CliError("用法：zg top <文章ID> [--off]");
  const isTop = !opts.off;

  const client = new ZhiguangClient(config);
  await client.patchTop(positional[0], isTop);
  console.log(isTop ? "✓ 已置顶文章" : "✓ 已取消置顶");
}

async function cmdUpdate(config, args) {
  if (showHelpIfRequested("update", args)) return;
  const { opts, positional } = parseArgs(args, {
    values: ["title", "tags", "description", "visible"],
    flags: ["top", "no-top"],
  });
  if (positional.length !== 1) throw new CliError("用法：zg update <文章ID> [选项]");
  if (opts.top && opts["no-top"]) throw new CliError("--top 与 --no-top 不能同时使用");

  const body = {};
  if (opts.title !== undefined) {
    const title = opts.title.trim();
    if (!title) throw new CliError("--title 不能为空");
    body.title = title;
  }
  if (opts.tags !== undefined) {
    const tags = parseTags(opts.tags);
    if (tags.length > 20) throw new CliError(`标签最多 20 个，当前 ${tags.length} 个`);
    body.tags = tags;
  }
  if (opts.description !== undefined) {
    const description = opts.description.trim();
    if ([...description].length > 50) throw new CliError("--description 最长 50 个字符");
    body.description = description;
  }
  if (opts.visible !== undefined) {
    if (!VISIBLE_VALUES.includes(opts.visible)) {
      throw new CliError(`--visible 只能是：${VISIBLE_VALUES.join(" | ")}`);
    }
    body.visible = opts.visible;
  }
  if (opts.top) body.isTop = true;
  if (opts["no-top"]) body.isTop = false;
  if (Object.keys(body).length === 0) {
    throw new CliError("update 至少需要 --title / --tags / --description / --visible / --top / --no-top 中的一项");
  }

  const client = new ZhiguangClient(config);
  await client.patchMetadata(positional[0], body);
  console.log("✓ 文章元数据已更新");
}

async function main() {
  const argv = process.argv.slice(2);
  const [command, ...rest] = argv;

  if (!command || command === "help" || command === "--help" || command === "-h") {
    console.log(MAIN_HELP);
    return;
  }
  if (command === "--version" || command === "-v") {
    console.log(VERSION);
    return;
  }

  const config = resolveConfig();
  switch (command) {
    case "login":
      return cmdLogin(config, rest);
    case "send-code":
      return cmdSendCode(config, rest);
    case "register":
      return cmdRegister(config, rest);
    case "reset-password":
      return cmdResetPassword(config, rest);
    case "logout":
      return cmdLogout(config, rest);
    case "whoami":
      return cmdWhoami(config, rest);
    case "feed":
      return cmdFeed(config, rest);
    case "search":
      return cmdSearch(config, rest);
    case "suggest":
      return cmdSuggest(config, rest);
    case "detail":
      return cmdDetail(config, rest);
    case "markdown":
      return cmdMarkdown(config, rest);
    case "news":
      return cmdNews(config, rest);
    case "channels":
      return cmdChannels(config, rest);
    case "sites":
      return cmdSites(config, rest);
    case "directory":
      return cmdDirectory(config, rest);
    case "comments":
      return cmdComments(config, rest);
    case "comment":
      return cmdComment(config, rest);
    case "publish":
      return cmdPublish(config, rest);
    case "update":
      return cmdUpdate(config, rest);
    case "visibility":
      return cmdVisibility(config, rest);
    case "top":
      return cmdTop(config, rest);
    case "delete":
      return cmdDelete(config, rest);
    case "mine":
      return cmdMine(config, rest);
    default:
      throw new CliError(`未知命令：${command}\n运行 zg --help 查看可用命令`);
  }
}

main().catch((err) => {
  if (err instanceof ApiError) {
    console.error(`✗ ${err.message}（HTTP ${err.status}${err.code ? ` · ${err.code}` : ""}）`);
  } else if (err instanceof CliError) {
    console.error(`✗ ${err.message}`);
  } else {
    console.error(`✗ 未预期错误：${err?.stack || err}`);
  }
  if (err && err.draftId) {
    console.error(`  草稿已保留：${err.draftId}，可加 --draft ${err.draftId} 重新运行 publish 继续。`);
  }
  process.exitCode = err?.exitCode ?? 1;
});
