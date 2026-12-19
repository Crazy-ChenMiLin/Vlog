import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { CliError } from "./errors.mjs";

const UPLOAD_TIMEOUT_MS = 10 * 60 * 1000;

const IMAGE_TYPES = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".bmp": "image/bmp",
};

const VIDEO_TYPES = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
};

const CONTENT_TYPES = {
  ".md": { ext: ".md", contentType: "text/markdown" },
  ".markdown": { ext: ".md", contentType: "text/markdown" },
  ".txt": { ext: ".txt", contentType: "text/plain" },
  ".html": { ext: ".html", contentType: "text/html" },
  ".htm": { ext: ".html", contentType: "text/html" },
};

function assertReadableFile(filePath, label) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch (err) {
    if (err && err.code === "ENOENT") throw new CliError(`${label}不存在：${filePath}`);
    throw new CliError(`无法读取${label}：${filePath}（${err.message}）`);
  }
  if (!stat.isFile()) throw new CliError(`${label}不是文件：${filePath}`);
  return stat;
}

export function readContentFile(filePath) {
  const resolved = path.resolve(filePath);
  assertReadableFile(resolved, "文章文件");
  const ext = path.extname(resolved).toLowerCase();
  const spec = CONTENT_TYPES[ext];
  if (!spec) {
    throw new CliError(
      `不支持的正文文件类型：${ext || "（无扩展名）"}。支持 .md / .markdown / .txt / .html / .htm`,
    );
  }
  let content = fs.readFileSync(resolved, "utf8");
  if (content.charCodeAt(0) === 0xfeff) content = content.slice(1);
  return { filePath: resolved, content, ext: spec.ext, contentType: spec.contentType };
}

export function inspectMediaFile(filePath, kind) {
  const resolved = path.resolve(filePath);
  const label = kind === "image" ? "图片" : "视频";
  const stat = assertReadableFile(resolved, label);
  const ext = path.extname(resolved).toLowerCase();
  const contentType = (kind === "image" ? IMAGE_TYPES : VIDEO_TYPES)[ext];
  if (!contentType) {
    const hint = kind === "image"
      ? "支持 .jpg / .jpeg / .png / .webp / .gif / .bmp"
      : "支持 .mp4 / .webm / .mov / .mkv";
    throw new CliError(`不支持的${label}格式：${ext || "（无扩展名）"}。${hint}`);
  }
  return { filePath: resolved, ext, contentType, size: stat.size };
}

async function putToPresigned(putUrl, headers, buffer, label) {
  if (!putUrl) throw new CliError(`${label}上传地址为空`);
  let res;
  try {
    res = await fetch(putUrl, {
      method: "PUT",
      headers,
      body: buffer,
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    });
  } catch (err) {
    const reason = err && (err.name === "TimeoutError" || err.name === "AbortError")
      ? "请求超时"
      : err?.message || String(err);
    throw new CliError(`${label}上传失败：${reason}`);
  }
  const text = await res.text().catch(() => "");
  if (!res.ok) {
    throw new CliError(`${label}上传失败（HTTP ${res.status}）：${text.slice(0, 300)}`);
  }
  return res.headers.get("etag") || "";
}

function presignHeaders(presign, contentType) {
  return presign.headers && typeof presign.headers === "object"
    ? presign.headers
    : { "Content-Type": contentType };
}

export async function uploadImage(client, postId, plan) {
  const buffer = fs.readFileSync(plan.filePath);
  const presign = await client.presign({
    scene: "knowpost_image",
    postId: String(postId),
    contentType: plan.contentType,
    ext: plan.ext,
  });
  await putToPresigned(presign.putUrl, presignHeaders(presign, plan.contentType), buffer, "图片");
  if (!presign.publicUrl) throw new CliError("图片上传成功，但服务端没有返回 publicUrl");
  return presign.publicUrl;
}

export async function uploadVideo(client, postId, plan) {
  const buffer = fs.readFileSync(plan.filePath);
  const presign = await client.presign({
    scene: "knowpost_video",
    postId: String(postId),
    contentType: plan.contentType,
    ext: plan.ext,
  });
  await putToPresigned(presign.putUrl, presignHeaders(presign, plan.contentType), buffer, "视频");
  if (!presign.publicUrl) throw new CliError("视频上传成功，但服务端没有返回 publicUrl");
  return presign.publicUrl;
}

export async function uploadContent(client, postId, { buffer, ext, contentType }) {
  const sha256 = createHash("sha256").update(buffer).digest("hex");
  const presign = await client.presign({
    scene: "knowpost_content",
    postId: String(postId),
    contentType,
    ext,
  });
  const etag = await putToPresigned(presign.putUrl, presignHeaders(presign, contentType), buffer, "正文");
  if (!etag) throw new CliError("正文上传成功，但对象存储没有返回 ETag，无法确认正文");

  await client.confirmContent(postId, {
    objectKey: presign.objectKey,
    etag,
    size: buffer.length,
    sha256,
  });
  return { objectKey: presign.objectKey, etag, size: buffer.length, sha256 };
}
