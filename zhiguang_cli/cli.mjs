#!/usr/bin/env node
import fs from "node:fs";
import { parseArgs, parsePositiveInt } from "./lib/args.mjs";
import { resolveConfig } from "./lib/config.mjs";
import { ApiError, CliError } from "./lib/errors.mjs";
import { ZhiguangClient } from "./lib/client.mjs";
import { publishArticle, VISIBLE_VALUES } from "./lib/publish.mjs";
import { promptHidden, promptLine } from "./lib/prompt.mjs";

const VERSION = JSON.parse(fs.readFileSync(new URL("./package.json", import.meta.url), "utf8")).version;
const SEND_CODE_SCENES = ["LOGIN", "REGISTER", "RESET_PASSWORD"];

const MAIN_HELP = `知光命令行（zg）v${VERSION}

用法：zg <命令> [选项]

命令：
  login       登录知光（密码或验证码），登录态按 API 地址保存
  send-code   发送短信/邮箱验证码（验证码登录、注册、重置密码用）
  logout      退出登录并清除本地登录态
  whoami      查看当前登录用户
  publish     发布 Markdown / 文本文章（草稿 → 直传 → 确认 → 元数据 → 发布）
  detail      查看知文详情             zg detail <文章ID> [--json]
  mine        查看我发布的文章         zg mine [--page 1] [--size 20] [--json]
  help        显示本帮助

常用环境变量：
  ZG_API_BASE     API 地址，默认 https://web.chenmilin.xyz
  ZG_WEB_BASE     站点地址，用于拼文章链接，默认同 ZG_API_BASE
  ZG_TOKEN        直接使用指定 accessToken（优先于登录态文件）
  ZG_PASSWORD     密码登录用，避免交互输入
  ZG_CONFIG_DIR   登录态目录，默认 ~/.zhiguang

示例：
  zg login
  zg publish article.md --tags "java,编程" --visible public
  zg publish article.md --dry-run
  zg publish article.md --title "标题" --tags "随笔" --visible private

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
  --description <摘要>    摘要；不填时取正文前 50 个字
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

function hasHelp(args) {
  return args.includes("--help") || args.includes("-h");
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
    case "logout":
      return cmdLogout(config, rest);
    case "whoami":
      return cmdWhoami(config, rest);
    case "publish":
      return cmdPublish(config, rest);
    case "detail":
      return cmdDetail(config, rest);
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
