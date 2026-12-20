import path from "node:path";
import { CliError } from "./errors.mjs";
import { ZhiguangClient } from "./client.mjs";
import { inspectMediaFile, readContentFile, uploadContent, uploadImage, uploadVideo } from "./upload.mjs";

export const VISIBLE_VALUES = ["public", "followers", "school", "private", "unlisted"];

export function extractFirstH1(content) {
  const match = /^#\s+(.+?)\s*$/m.exec(content);
  if (!match) return null;
  const title = match[1].replace(/\s+#+\s*$/, "").trim();
  if (!title) return null;
  const before = content.slice(0, match.index);
  const after = content.slice(match.index + match[0].length);
  const rest = `${before}${after}`.replace(/^(?:\r?\n)+/, "");
  return { title, rest };
}

export function parseTags(raw) {
  if (!raw) return [];
  const tags = raw
    .split(/[,，]/)
    .map((tag) => tag.trim())
    .filter(Boolean);
  return [...new Set(tags)];
}

export function deriveDescription(content, maxLength = 50) {
  return content.replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function publishArticle(config, options, { log = console.log } = {}) {
  const file = readContentFile(options.file);
  let content = file.content;
  let title = (options.title ?? "").trim();

  if (!title) {
    const extracted = extractFirstH1(content);
    if (!extracted) {
      throw new CliError(
        "没有提供 --title，且正文里没有找到 `# 标题` 形式的一级标题。请用 --title 指定标题，或在文件里写一行 `# 标题`。",
      );
    }
    title = extracted.title;
    content = extracted.rest;
  }
  if (!content.trim()) throw new CliError("正文不能为空");

  const tags = parseTags(options.tagsRaw);
  if (tags.length > 20) throw new CliError(`标签最多 20 个，当前 ${tags.length} 个`);
  const description = (options.description ?? deriveDescription(content)).trim();
  if ([...description].length > 50) throw new CliError("--description 最长 50 个字符");
  const visible = options.visible || "public";
  if (!VISIBLE_VALUES.includes(visible)) {
    throw new CliError(`--visible 只能是：${VISIBLE_VALUES.join(" | ")}`);
  }

  const imagePlans = (options.images || []).map((image) => inspectMediaFile(image, "image"));
  const videoPlan = options.video ? inspectMediaFile(options.video, "video") : null;
  const contentBuffer = Buffer.from(content, "utf8");

  if (options.dryRun) {
    log("（dry-run：只展示将要执行的操作，不会发送请求）");
    log(`文件：${file.filePath}`);
    log(`标题：${title}`);
    log(`正文：${content.length} 字符 / ${formatBytes(contentBuffer.length)}`);
    log(`标签：${tags.length ? tags.join("、") : "（无）"}`);
    log(`可见性：${visible}`);
    log(`置顶：${options.isTop ? "是" : "否"}`);
    log(`摘要：${description || "（空）"}`);
    log(`图片：${imagePlans.length ? imagePlans.map((image) => path.basename(image.filePath)).join("、") : "（无）"}`);
    log(`视频：${videoPlan ? path.basename(videoPlan.filePath) : "（无）"}`);
    log("流程：创建草稿 → 上传图片/视频 → 上传正文 → 确认正文 → 写入元数据 → 发布");
    return { dryRun: true, title, contentLength: content.length };
  }

  const client = new ZhiguangClient(config);
  let postId = options.draftId ? String(options.draftId) : null;

  try {
    if (!postId) {
      log("→ 创建草稿…");
      const draft = await client.createDraft();
      postId = draft && draft.id !== undefined && draft.id !== null ? String(draft.id) : "";
      if (!postId) throw new CliError("创建草稿的响应里没有 id");
      log(`✓ 草稿 ID：${postId}`);
    } else {
      log(`→ 使用已有草稿：${postId}`);
    }

    const imageUrls = [];
    for (let i = 0; i < imagePlans.length; i++) {
      const image = imagePlans[i];
      log(`→ 上传图片 ${i + 1}/${imagePlans.length}：${path.basename(image.filePath)}（${formatBytes(image.size)}）`);
      imageUrls.push(await uploadImage(client, postId, image));
    }

    let videoUrl;
    if (videoPlan) {
      log(`→ 上传视频：${path.basename(videoPlan.filePath)}（${formatBytes(videoPlan.size)}）`);
      videoUrl = await uploadVideo(client, postId, videoPlan);
    }

    log(`→ 上传正文：${path.basename(file.filePath)}（${formatBytes(contentBuffer.length)}）`);
    await uploadContent(client, postId, {
      buffer: contentBuffer,
      ext: file.ext,
      contentType: file.contentType,
    });

    log("→ 写入元数据…");
    const metadata = {
      title,
      tags,
      imgUrls: imageUrls,
      visible,
      isTop: Boolean(options.isTop),
      description,
    };
    if (videoUrl) metadata.videoUrl = videoUrl;
    await client.patchMetadata(postId, metadata);

    log("→ 发布…");
    await client.publish(postId);

    const url = `${config.webBase}/post/${postId}`;
    log("");
    log("✓ 发布成功");
    log(`  文章 ID：${postId}`);
    log(`  链接：${url}`);
    return { postId, url, title };
  } catch (err) {
    if (err && typeof err === "object" && postId) err.draftId = postId;
    throw err;
  }
}
