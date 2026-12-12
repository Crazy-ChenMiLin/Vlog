import { computeSha256, knowpostService, uploadToPresigned } from "@/services/knowpostService";
import type { KnowpostDetailResponse } from "@/types/knowpost";

/**
 * 旧知文的正文还在公开桶里。开通单篇收费前，必须先把当前正文复制到私有桶，
 * 否则详情接口仍会暴露公开正文地址，付费墙形同虚设。
 *
 * 上传完成后由 confirmContent 把 know_posts 的 content_object_key 切到私有对象。
 */
export async function ensurePrivateContent(detail: KnowpostDetailResponse, content: string): Promise<void> {
  if (!detail.needsPrivateContent) return;
  if (!content.trim()) {
    throw new Error("正文尚未加载完成，请稍后重试");
  }

  const file = new File([content], "content.md", { type: "text/markdown" });
  const presign = await knowpostService.presign({
    scene: "knowpost_content",
    postId: detail.id,
    contentType: file.type,
    ext: ".md"
  });
  if (!presign.objectKey.startsWith("private/posts/")) {
    throw new Error("站点尚未配置私有正文存储");
  }

  const { etag } = await uploadToPresigned(presign.putUrl, presign.headers, file);
  await knowpostService.confirmContent(detail.id, {
    objectKey: presign.objectKey,
    etag,
    size: file.size,
    sha256: await computeSha256(file)
  });
}
