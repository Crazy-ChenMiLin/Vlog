import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Navigate, useNavigate } from "react-router-dom";
import AppLayout from "@/components/layout/AppLayout";
import MainHeader from "@/components/layout/MainHeader";
import AuthStatus from "@/features/auth/AuthStatus";
import { useAuth } from "@/context/AuthContext";
import { ApiError } from "@/services/apiClient";
import { computeSha256, knowpostService, uploadToPresigned } from "@/services/knowpostService";
import { marketService } from "@/services/marketService";
import SaleApplicationFields, {
  emptySaleFields, prepareSaleApplication, validateSaleFields
} from "@/features/market/SaleApplicationFields";
import type { ApplicationRules } from "@/types/market";
import styles from "./CreatePage.module.css";

const SUGGESTED_TAGS = [
  "喂饱你的相册贪吃蛇",
  "负鼠表情包",
  "原创表情包",
  "热门表情包",
  "表情包制作",
  "表情包",
  "知光精选",
  "AI大模型",
  "架构设计"
];

const QUICK_EMOJIS = ["❤️", "👍", "🔥", "☕", "🌟", "👏", "😊", "🎉", "🥳", "🚀", "✨", "👀", "💯", "🐱", "🐾", "💡", "💪", "🙌"];

const MAX_IMAGES = 18;

const CreatePage = () => {
  const { user, tokens, isLoading, refresh } = useAuth();
  const navigate = useNavigate();

  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [showAllTags, setShowAllTags] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [visiblePublic, setVisiblePublic] = useState(true);
  const [saleRequested, setSaleRequested] = useState(false);
  const [saleFields, setSaleFields] = useState(emptySaleFields);
  const [saleRules, setSaleRules] = useState<ApplicationRules>();

  const [uploadedImgUrls, setUploadedImgUrls] = useState<string[]>([]);
  const [imageUploading, setImageUploading] = useState(false);
  const [previewTab, setPreviewTab] = useState<"feed" | "detail">("feed");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [postId, setPostId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!saleRequested || !tokens?.accessToken) return;
    const controller = new AbortController();
    void marketService.applicationRules(controller.signal).then(setSaleRules).catch(() => {
      if (!controller.signal.aborted) setSaleRules({ available: false, minPriceFen: 100, maxPriceFen: 1000000 });
    });
    return () => controller.abort();
  }, [saleRequested, tokens?.accessToken]);

  // 所有 hooks 之后再判断登录态：未登录直接去登录页，避免写完才在发布时报 401。
  if (isLoading) {
    return null;
  }
  if (!user || !tokens) {
    return <Navigate to="/login" state={{ from: "/create" }} replace />;
  }

  const authorName = user?.nickname || user?.zhId || "ChenMiLin";

  const ensureDraft = async (): Promise<string> => {
    if (postId) return postId;
    const resp = await knowpostService.createDraft();
    const idStr = String(resp.id);
    setPostId(idStr);
    return idStr;
  };

  const handleSelectImages = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    setMessage(null);
    setImageUploading(true);

    const remaining = Math.max(0, MAX_IMAGES - uploadedImgUrls.length);
    if (remaining <= 0) {
      setError(`最多只可上传 ${MAX_IMAGES} 张图片`);
      setImageUploading(false);
      return;
    }

    const selectedList = Array.from(files).slice(0, remaining);

    const localPreviewUrls = selectedList.map(f => URL.createObjectURL(f));
    setUploadedImgUrls(prev => [...prev, ...localPreviewUrls]);

    try {
      const id = await ensureDraft();
      const uploadedRemoteUrls: string[] = [];

      for (const f of selectedList) {
        const match = f.name.match(/\.[^.]+$/);
        const ext = match ? match[0] : ".jpg";
        const contentType = f.type || "image/jpeg";
        const presign = await knowpostService.presign({
          scene: "knowpost_image",
          postId: id,
          contentType,
          ext
        });
        await uploadToPresigned(presign.putUrl, presign.headers, f);
        const publicUrl = presign.publicUrl ?? presign.putUrl.split("?")[0];
        uploadedRemoteUrls.push(publicUrl);
      }

      setUploadedImgUrls(prev => {
        const base = prev.slice(0, prev.length - localPreviewUrls.length);
        return [...base, ...uploadedRemoteUrls];
      });
    } catch {
      // 保留本地预览 URL
    } finally {
      setImageUploading(false);
    }
  };

  const handleDeleteImage = (index: number) => {
    setUploadedImgUrls(prev => prev.filter((_, i) => i !== index));
  };

  const handleClearImages = () => {
    setUploadedImgUrls([]);
  };

  const handleToggleTag = (tag: string) => {
    if (selectedTags.includes(tag)) {
      setSelectedTags(prev => prev.filter(t => t !== tag));
    } else {
      setSelectedTags(prev => [...prev, tag]);
      setContent(prev => (prev ? `${prev} #${tag}` : `#${tag}`));
    }
  };

  const handleAddEmoji = (emoji: string) => {
    setContent(prev => `${prev}${emoji}`);
    setShowEmojiPicker(false);
  };

  const handlePublish = async () => {
    setMessage(null);
    setError(null);

    if (!title.trim()) {
      setError("请填写笔记标题");
      return;
    }
    if (!content.trim()) {
      setError("请填写笔记正文描述");
      return;
    }

    setSubmitting(true);
    try {
      let saleInput: ReturnType<typeof validateSaleFields> | undefined;
      if (saleRequested) {
        if (!visiblePublic) throw new Error("只有公开知文可以申请收费");
        if (!saleRules?.available) throw new Error("收费申请暂未开放");
        saleInput = validateSaleFields(saleFields, saleRules);
      }
      // 令牌只有 15 分钟，发布前先续期，避免长文写完点发布时刚好过期。
      await refresh();
      const id = await ensureDraft();
      const application = saleInput && await prepareSaleApplication(id, saleInput, saleFields.attachment);
      const file = new File([content], "content.md", { type: "text/markdown" });
      const size = file.size;
      const sha256 = await computeSha256(file);
      const presign = await knowpostService.presign({
        scene: "knowpost_content",
        postId: id,
        contentType: "text/markdown",
        ext: ".md"
      });
      const { etag } = await uploadToPresigned(presign.putUrl, presign.headers, file);

      await knowpostService.confirmContent(id, {
        objectKey: presign.objectKey,
        etag,
        size,
        sha256
      });

      await knowpostService.update(id, {
        title: title.trim(),
        tags: selectedTags.length ? selectedTags : undefined,
        imgUrls: uploadedImgUrls.filter(u => !u.startsWith("blob:")),
        visible: visiblePublic ? "public" : "private",
        isTop: false,
        description: content.slice(0, 50)
      });

      if (application) {
        await knowpostService.publishWithApplication(id, application);
      } else {
        await knowpostService.publish(id);
      }
      setMessage(application ? "已发布并提交收费申请" : "发布成功！正在打开笔记…");
      // 发布完成后直接进入这篇笔记的详情页。
      navigate(`/post/${id}`, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError("登录已过期，请重新登录后再发布");
        navigate("/login", { state: { from: "/create" } });
      } else {
        const msg = err instanceof Error ? err.message : "发布失败，已为您保存草稿";
        setError(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleLeave = () => {
    try {
      localStorage.setItem("zhiguang_post_draft", JSON.stringify({
        title,
        content,
        selectedTags,
        date: new Date().toISOString()
      }));
    } catch {}
    navigate("/");
  };

  const visibleTags = showAllTags ? SUGGESTED_TAGS : SUGGESTED_TAGS.slice(0, 6);

  return (
    <AppLayout
      header={
        <MainHeader
          headline="创作知文"
          rightSlot={<AuthStatus />}
        />
      }
      variant="cardless"
    >
      <div className={styles.pageLayout}>
        <div className={styles.leftCol}>
          <div className={styles.card}>
            <input
              type="text"
              className={styles.titleInput}
              aria-label="知文标题"
              placeholder="给知文起个标题"
              maxLength={50}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />

            <textarea
              className={styles.bodyTextarea}
              aria-label="知文正文"
              placeholder="写下正文…"
              maxLength={1000}
              value={content}
              onChange={(e) => setContent(e.target.value)}
            />

            <div className={styles.tagsRow}>
              {visibleTags.map((tag) => {
                const isActive = selectedTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    className={isActive ? `${styles.tagPill} ${styles.tagPillActive}` : styles.tagPill}
                    onClick={() => handleToggleTag(tag)}
                  >
                    #{tag}
                  </button>
                );
              })}
              <button
                type="button"
                className={styles.moreTagsBtn}
                onClick={() => setShowAllTags(!showAllTags)}
              >
                {showAllTags ? "收起 ^" : "更多 ⌄"}
              </button>
            </div>

            <div className={styles.editorToolbar}>
              <div className={styles.toolButtons}>
                <button
                  type="button"
                  className={styles.toolBtn}
                  onClick={() => setContent((prev) => `${prev} #话题`)}
                >
                  # 话题 ⌄
                </button>
                <button
                  type="button"
                  className={styles.toolBtn}
                  onClick={() => setContent((prev) => `${prev} @`)}
                >
                  @ 用户
                </button>
                <button
                  type="button"
                  className={styles.toolBtn}
                  onClick={() => setShowEmojiPicker(!showEmojiPicker)}
                >
                  😊 表情
                </button>

                {showEmojiPicker && (
                  <div className={styles.emojiPopover}>
                    {QUICK_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        className={styles.emojiItem}
                        onClick={() => handleAddEmoji(emoji)}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <span className={styles.wordCount}>{content.length}/1000</span>
            </div>
          </div>

          <div className={styles.card}>
            <div className={styles.imageCardHeader}>
              <div className={styles.imageTitleWrap}>
                <span>图片与封面</span>
                <span className={styles.imageCount}>{uploadedImgUrls.length}/{MAX_IMAGES}</span>
              </div>
              {uploadedImgUrls.length > 0 && (
                <button
                  type="button"
                  className={styles.trashBtn}
                  title="清空所有图片"
                  onClick={handleClearImages}
                >
                  清空图片
                </button>
              )}
            </div>

            <div className={styles.imageGrid}>
              <div
                className={styles.uploadBox}
                role="button"
                tabIndex={0}
                aria-label="添加图片"
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") fileInputRef.current?.click(); }}
              >
                +
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/*"
                  className={styles.fileInput}
                  onChange={(e) => handleSelectImages(e.target.files)}
                />
              </div>

              {uploadedImgUrls.map((url, index) => (
                <div key={index} className={styles.imageThumbWrap}>
                  <img src={url} alt={`已上传 ${index + 1}`} className={styles.thumbImg} />
                  <span className={styles.indexBadge}>{index + 1}</span>
                  {index === 0 && <span className={styles.coverBadge}>封面</span>}
                  <button
                    type="button"
                    className={styles.deleteBtn}
                    aria-label={"删除第 " + (index + 1) + " 张图片"}
                    onClick={() => handleDeleteImage(index)}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          </div>

          <section className={styles.settingsCard} aria-label="发布设置">
            <div className={styles.settingsHeader}>
              <h2 className={styles.settingsTitle}>发布设置</h2>
              <label className={styles.visibility}>
                可见范围
                <select
                  className={styles.selectInput}
                  value={visiblePublic ? "public" : "private"}
                  onChange={event => {
                    setVisiblePublic(event.target.value === "public");
                    setError(null);
                  }}
                >
                  <option value="public">公开</option>
                  <option value="private">仅自己</option>
                </select>
              </label>
            </div>

            <section className={styles.saleSettings} aria-label="收费设置">
              <label className={styles.saleToggle}>
                <span className={styles.saleLabel}>
                  <strong id="apply-for-sale-label">申请收费</strong>
                  <small>审核通过后开售</small>
                </span>
                <input
                  type="checkbox"
                  checked={saleRequested}
                  aria-labelledby="apply-for-sale-label"
                  onChange={event => {
                    setSaleRequested(event.target.checked);
                    setError(null);
                  }}
                />
                <span className={styles.saleSwitch} aria-hidden="true" />
              </label>
              {saleRequested && (
                <div className={styles.saleBody}>
                  <p className={styles.saleHint}>审核期间，读者可以免费阅读这篇知文。</p>
                  <SaleApplicationFields values={saleFields} rules={saleRules} onChange={fields => {
                    setSaleFields(fields);
                    setError(null);
                  }} />
                  {!visiblePublic && <p className={styles.saleStatus} role="status">收费申请只支持公开知文，请将可见范围改为公开。</p>}
                  {saleRules?.available === false && (
                    <p className={styles.saleStatus} role="status">当前环境暂未开放收费申请，取消勾选可正常发布。</p>
                  )}
                </div>
              )}
            </section>
          </section>

          {error && <div className={`${styles.alertBox} ${styles.alertError}`} role="alert">{error}</div>}
          {message && <div className={`${styles.alertBox} ${styles.alertSuccess}`}>{message}</div>}

          <div className={styles.bottomBar}>
            <button
              type="button"
              className={styles.leaveBtn}
              onClick={handleLeave}
              disabled={submitting}
            >
              暂存离开
            </button>
            <button
              type="button"
              className={styles.publishBtn}
              onClick={handlePublish}
              disabled={submitting || imageUploading || (saleRequested && (!visiblePublic || !saleRules?.available))}
            >
              {submitting ? "发布中…" : saleRequested ? "发布并提交收费申请" : "发布"}
            </button>
          </div>
        </div>

        <aside className={styles.rightCol} aria-label="知文预览">
          <div className={styles.previewHeader}>
            <h2>知文预览</h2>
            <div className={styles.previewTabNav} role="group" aria-label="预览内容">
              <button type="button" className={styles.previewTabBtn}
                aria-pressed={previewTab === "feed"} onClick={() => setPreviewTab("feed")}>封面</button>
              <button type="button" className={styles.previewTabBtn}
                aria-pressed={previewTab === "detail"} onClick={() => setPreviewTab("detail")}>正文</button>
            </div>
          </div>
          <article className={styles.previewArticle}>
            {uploadedImgUrls[0] && previewTab === "feed" && (
              <img className={styles.previewCover} src={uploadedImgUrls[0]} alt="知文封面" />
            )}
            <div className={styles.previewCopy}>
              <h3>{title.trim() || "未命名知文"}</h3>
              <p className={styles.previewAuthor}>{authorName}</p>
              {previewTab === "detail" && uploadedImgUrls.length > 0 && (
                <div className={styles.previewGallery}>
                  {uploadedImgUrls.map((url, index) => (
                    <img src={url} key={url + index} alt={"预览图片 " + (index + 1)} />
                  ))}
                </div>
              )}
              <p className={previewTab === "feed" ? styles.previewSummary : styles.previewContent}>
                {content.trim() || "正文预览会随编辑更新。"}
              </p>
              {selectedTags.length > 0 && (
                <div className={styles.previewTags}>
                  {selectedTags.map(tag => <span key={tag}>#{tag}</span>)}
                </div>
              )}
            </div>
          </article>
        </aside>
      </div>
      {submitting &&
        createPortal(
          <div className={styles.publishOverlay} role="status" aria-live="assertive">
            <div className={styles.publishSpinner} aria-hidden="true" />
            <div className={styles.publishOverlayText}>正在发布，请稍候…</div>
          </div>,
          document.body
        )}
    </AppLayout>
  );
};

export default CreatePage;
