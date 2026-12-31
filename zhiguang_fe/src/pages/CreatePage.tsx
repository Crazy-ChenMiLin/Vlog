import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Navigate, useNavigate } from "react-router-dom";
import AppLayout from "@/components/layout/AppLayout";
import MainHeader from "@/components/layout/MainHeader";
import DocumentFileUpload from "@/components/common/DocumentFileUpload";
import type { UploadFileItem } from "@/components/common/DocumentFileUpload";
import InteractiveHtmlViewer from "@/components/common/InteractiveHtmlViewer";
import AuthStatus from "@/features/auth/AuthStatus";
import { useAuth } from "@/context/AuthContext";
import { ApiError } from "@/services/apiClient";
import { computeSha256, knowpostService, uploadToPresigned } from "@/services/knowpostService";
import { extractHtmlSummary, MAX_INTERACTIVE_HTML_BYTES } from "@/utils/htmlSandbox";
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
const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp,image/gif,image/bmp,.jpg,.jpeg,.png,.webp,.gif,.bmp";

const MAX_VIDEO_SIZE = 500 * 1024 * 1024; // 500MB，单次 PUT 直传的舒适上限
const VIDEO_ACCEPT = "video/mp4,video/webm,.mov,.mkv";
const HTML_ACCEPT = ".html,.htm,text/html";

async function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === "function") {
    return await file.text();
  }
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("读取 HTML 文件失败"));
    reader.readAsText(file, "utf-8");
  });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const DefaultDevilGraphic = () => (
  <svg viewBox="0 0 100 100" width="80" height="80">
    <path d="M 22 28 C 12 18 10 36 24 38 Z" fill="#ff2442" />
    <path d="M 78 28 C 88 18 90 36 76 38 Z" fill="#ff2442" />
    <ellipse cx="50" cy="56" rx="34" ry="28" fill="#fdfaf3" stroke="#2d2b28" strokeWidth="2.5" />
    <ellipse cx="38" cy="50" rx="3" ry="4" fill="#2d2b28" />
    <ellipse cx="62" cy="50" rx="3" ry="4" fill="#2d2b28" />
    <path d="M 32 44 Q 38 41 44 44" fill="none" stroke="#2d2b28" strokeWidth="2" strokeLinecap="round" />
    <path d="M 56 44 Q 62 41 68 44" fill="none" stroke="#2d2b28" strokeWidth="2" strokeLinecap="round" />
    <path d="M 44 62 Q 50 67 56 62" fill="none" stroke="#2d2b28" strokeWidth="2" strokeLinecap="round" />
    <circle cx="28" cy="57" r="4.5" fill="#ffb4a2" opacity="0.6" />
    <circle cx="72" cy="57" r="4.5" fill="#ffb4a2" opacity="0.6" />
    <ellipse cx="50" cy="74" rx="12" ry="7" fill="#fdfaf3" stroke="#2d2b28" strokeWidth="2" />
  </svg>
);

const CreatePage = () => {
  const { user, tokens, isLoading, refresh } = useAuth();
  const navigate = useNavigate();

  const [contentMode, setContentMode] = useState<"markdown" | "html">("markdown");
  const [htmlInputMode, setHtmlInputMode] = useState<"file" | "code">("file");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [summary, setSummary] = useState("");
  const [htmlContent, setHtmlContent] = useState("");
  const [htmlReading, setHtmlReading] = useState(false);
  const [htmlItems, setHtmlItems] = useState<UploadFileItem[]>([]);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [showAllTags, setShowAllTags] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showMoreSettings, setShowMoreSettings] = useState(true);
  const [visiblePublic, setVisiblePublic] = useState(true);

  const [coverItems, setCoverItems] = useState<UploadFileItem[]>([]);
  const [coverCleared, setCoverCleared] = useState(false);
  const [imageItems, setImageItems] = useState<UploadFileItem[]>([]);
  const [videoItems, setVideoItems] = useState<UploadFileItem[]>([]);
  const [previewTab, setPreviewTab] = useState<"feed" | "detail">("feed");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [postId, setPostId] = useState<string | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLTextAreaElement>(null);
  const htmlCodeRef = useRef<HTMLTextAreaElement>(null);
  const htmlUploadRef = useRef<HTMLDivElement>(null);
  const htmlReadSeqRef = useRef(0);

  // 顶部错误提示 4 秒后自动消失；手动关闭会清掉计时器
  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(null), 4000);
    return () => clearTimeout(timer);
  }, [error]);

  const coverPreviewUrl = coverItems[0]?.url ?? null;
  const uploadedCoverUrl =
    coverItems[0]?.status === "done" && coverItems[0]?.url && !coverItems[0].url.startsWith("blob:")
      ? coverItems[0].url
      : null;
  const coverUploading = coverItems.some(it => it.status === "uploading" || it.status === "ready");
  const coverFailed = coverItems.some(it => it.status === "error");
  const uploadedImgUrls = imageItems.map(it => it.url).filter((u): u is string => Boolean(u));
  const imageUploading = imageItems.some(it => it.status === "uploading" || it.status === "ready");
  const effectiveCoverPreviewUrl = coverPreviewUrl ?? uploadedImgUrls[0] ?? null;
  const videoPreviewUrl = videoItems[0]?.url ?? null;
  const uploadedVideoUrl =
    videoItems[0]?.status === "done" && videoItems[0]?.url && !videoItems[0].url.startsWith("blob:")
      ? videoItems[0].url
      : null;
  const videoUploading = videoItems.some(it => it.status === "uploading" || it.status === "ready");

  const htmlBytes = useMemo(
    () => (htmlContent ? new Blob([htmlContent]).size : 0),
    [htmlContent]
  );
  const htmlSummaryPreview = useMemo(
    () => (contentMode === "html" && htmlContent ? extractHtmlSummary(htmlContent, 80) : ""),
    [contentMode, htmlContent]
  );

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

  const uploadCoverFile = async (
    file: File,
    helpers: { onProgress: (percent: number) => void }
  ) => {
    setError(null);
    setMessage(null);
    setCoverCleared(false);
    const id = await ensureDraft();
    const match = file.name.match(/\.[^.]+$/);
    const ext = match ? match[0] : ".jpg";
    const contentType = file.type || "image/jpeg";
    const presign = await knowpostService.presign({
      scene: "knowpost_cover",
      postId: id,
      contentType,
      ext
    });
    await uploadToPresigned(presign.putUrl, presign.headers, file, helpers.onProgress);
    return { url: presign.publicUrl ?? presign.putUrl.split("?")[0] };
  };

  const handleCoverChange = (items: UploadFileItem[]) => {
    setCoverItems(items);
    if (items.length > 0) {
      setCoverCleared(false);
    }
  };

  const handleDeleteCover = () => {
    setCoverItems([]);
    setCoverCleared(true);
  };

  const uploadImageFile = async (
    file: File,
    helpers: { onProgress: (percent: number) => void }
  ) => {
    setError(null);
    setMessage(null);
    const id = await ensureDraft();
    const match = file.name.match(/\.[^.]+$/);
    const ext = match ? match[0] : ".jpg";
    const contentType = file.type || "image/jpeg";
    const presign = await knowpostService.presign({
      scene: "knowpost_image",
      postId: id,
      contentType,
      ext
    });
    await uploadToPresigned(presign.putUrl, presign.headers, file, helpers.onProgress);
    return { url: presign.publicUrl ?? presign.putUrl.split("?")[0] };
  };

  const handleDeleteImage = (index: number) => {
    setImageItems(prev => prev.filter((_, i) => i !== index));
  };

  const uploadVideoFile = async (
    file: File,
    helpers: { onProgress: (percent: number) => void }
  ) => {
    setError(null);
    setMessage(null);
    const id = await ensureDraft();
    const match = file.name.match(/\.[^.]+$/);
    const ext = match ? match[0] : ".mp4";
    const contentType = file.type || "video/mp4";
    const presign = await knowpostService.presign({
      scene: "knowpost_video",
      postId: id,
      contentType,
      ext
    });
    await uploadToPresigned(presign.putUrl, presign.headers, file, helpers.onProgress);
    setMessage("视频上传成功");
    return { url: presign.publicUrl ?? presign.putUrl.split("?")[0] };
  };

  const handleDeleteVideo = () => {
    setVideoItems([]);
  };

  const handleClearImages = () => {
    setImageItems([]);
  };

  const handleHtmlItemsChange = (items: UploadFileItem[]) => {
    const seq = ++htmlReadSeqRef.current;
    setHtmlItems(items);
    const nextFile = items[0]?.file;
    if (!nextFile) {
      setHtmlReading(false);
      setHtmlContent("");
      return;
    }
    setHtmlReading(true);
    setHtmlContent("");
    void readFileAsText(nextFile)
      .then(text => {
        if (seq !== htmlReadSeqRef.current) return;
        setHtmlReading(false);
        setHtmlContent(text);
        if ((text.match(/\uFFFD/g)?.length ?? 0) >= 3) {
          setError("检测到乱码，请使用 UTF-8 编码保存 HTML 后重新上传");
        }
        if (!title.trim()) {
          const baseName = nextFile.name.replace(/\.(?:html|htm)$/i, "").slice(0, 50);
          if (baseName) setTitle(baseName);
        }
      })
      .catch(err => {
        if (seq !== htmlReadSeqRef.current) return;
        setHtmlReading(false);
        setHtmlItems([]);
        setHtmlContent("");
        setError(err instanceof Error ? err.message : "读取 HTML 文件失败");
      });
  };

  const handleRemoveHtmlFile = () => {
    htmlReadSeqRef.current += 1;
    setHtmlReading(false);
    setHtmlItems([]);
    setHtmlContent("");
  };

  const handleToggleTag = (tag: string) => {
    if (selectedTags.includes(tag)) {
      setSelectedTags(prev => prev.filter(t => t !== tag));
    } else {
      setSelectedTags(prev => [...prev, tag]);
      if (contentMode === "markdown") {
        setContent(prev => (prev ? `${prev} #${tag}` : `#${tag}`));
      }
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
      titleRef.current?.focus();
      return;
    }
    if (contentMode === "markdown" && !content.trim()) {
      setError("请填写笔记正文描述");
      contentRef.current?.focus();
      return;
    }
    if (contentMode === "html" && htmlReading) {
      setError("HTML 文件读取中，请稍候");
      return;
    }
    if (contentMode === "html" && !htmlContent.trim()) {
      setError("请上传 HTML 文件或粘贴 HTML 代码");
      if (htmlInputMode === "code") {
        htmlCodeRef.current?.focus();
      } else {
        htmlUploadRef.current?.focus();
      }
      return;
    }
    if (contentMode === "html" && htmlBytes > MAX_INTERACTIVE_HTML_BYTES) {
      setError("交互网页文件大小请控制在 2MB 以内");
      return;
    }
    if (coverFailed) {
      setError("封面上传失败，请移除后重试");
      return;
    }
    if (coverUploading || (coverPreviewUrl && !uploadedCoverUrl)) {
      setError("封面上传中，请稍候");
      return;
    }
    if (contentMode === "markdown" && imageUploading) {
      setError("图片上传中，请稍候");
      return;
    }
    if (contentMode === "markdown" && videoUploading) {
      setError("视频上传中，请稍候");
      return;
    }

    setSubmitting(true);
    try {
      // 令牌只有 15 分钟，发布前先续期，避免长文写完点发布时刚好过期。
      await refresh();
      const id = await ensureDraft();
      const isHtmlMode = contentMode === "html";
      const file = isHtmlMode
        ? new File([htmlContent], "content.html", { type: "text/html" })
        : new File([content], "content.md", { type: "text/markdown" });
      const size = file.size;
      const sha256 = await computeSha256(file);
      const presign = await knowpostService.presign({
        scene: "knowpost_content",
        postId: id,
        contentType: isHtmlMode ? "text/html" : "text/markdown",
        ext: isHtmlMode ? ".html" : ".md"
      });
      const { etag } = await uploadToPresigned(presign.putUrl, presign.headers, file);

      await knowpostService.confirmContent(id, {
        objectKey: presign.objectKey,
        etag,
        size,
        sha256
      });

      const resolvedDescription = isHtmlMode
        ? (summary.trim() || extractHtmlSummary(htmlContent, 50))
        : content.slice(0, 50);

      await knowpostService.update(id, {
        title: title.trim(),
        tags: selectedTags.length ? selectedTags : undefined,
        coverUrl: uploadedCoverUrl ?? (coverCleared ? "" : undefined),
        imgUrls: isHtmlMode ? [] : uploadedImgUrls.filter(u => !u.startsWith("blob:")),
        videoUrl: isHtmlMode ? undefined : (uploadedVideoUrl ?? undefined),
        visible: visiblePublic ? "public" : "private",
        isTop: false,
        description: resolvedDescription
      });

      await knowpostService.publish(id);
      setMessage("发布成功！正在打开笔记…");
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
          headline="发布图文笔记"
          subtitle="分享真实有价值的知识与灵感"
          rightSlot={<AuthStatus />}
        />
      }
      variant="cardless"
    >
      {error ? (
        <div className={styles.toast} role="alert">
          <span className={styles.toastText}>{error}</span>
          <button
            type="button"
            className={styles.toastClose}
            onClick={() => setError(null)}
            aria-label="关闭提示"
          >
            ×
          </button>
        </div>
      ) : null}
      <div className={styles.pageLayout}>
        <div className={styles.leftCol}>
          <div className={styles.modeSwitch} role="group" aria-label="内容类型">
            <button
              type="button"
              aria-pressed={contentMode === "markdown"}
              className={contentMode === "markdown" ? `${styles.modeBtn} ${styles.modeBtnActive}` : styles.modeBtn}
              onClick={() => setContentMode("markdown")}
            >
              图文笔记
            </button>
            <button
              type="button"
              aria-pressed={contentMode === "html"}
              className={contentMode === "html" ? `${styles.modeBtn} ${styles.modeBtnActive}` : styles.modeBtn}
              onClick={() => setContentMode("html")}
            >
              交互网页 (HTML)
            </button>
          </div>

          <div className={styles.card}>
            <div className={styles.coverSection}>
              <div className={styles.imageCardHeader}>
                <div className={styles.imageTitleWrap}>
                  <span>封面（选填）</span>
                  <span className={styles.videoHint}>建议 16:9 横图 · JPG / PNG / WebP / GIF / BMP</span>
                </div>
              </div>
              {coverItems.length > 0 ? (
                <div className={styles.coverThumbWrap}>
                  {coverPreviewUrl ? (
                    <img src={coverPreviewUrl} alt="笔记封面" className={styles.thumbImg} />
                  ) : (
                    <div className={styles.coverFallbackText}>
                      {coverFailed ? "封面上传失败" : "封面上传中…"}
                    </div>
                  )}
                  <button
                    type="button"
                    className={styles.deleteBtn}
                    onClick={handleDeleteCover}
                    aria-label="移除封面"
                  >
                    ✕
                  </button>
                </div>
              ) : (
                <DocumentFileUpload
                  value={coverItems}
                  onChange={handleCoverChange}
                  uploadRequest={uploadCoverFile}
                  accept={IMAGE_ACCEPT}
                  limit={1}
                  showFileList={false}
                  ariaLabel="上传笔记封面"
                  onError={msg => setError(msg)}
                >
                  <div className={styles.coverUploadBox} role="button" tabIndex={0}>
                    <span>+</span>
                    <span className={styles.uploadBoxHint}>点击 / 拖拽<br />Ctrl+V 粘贴</span>
                  </div>
                </DocumentFileUpload>
              )}
            </div>

            {contentMode === "markdown" ? (
              <>
            <div className={styles.mediaSectionDivider}>
              <div className={styles.imageCardHeader}>
                <div className={styles.imageTitleWrap}>
                  <span>图片编辑（选填）</span>
                  <span className={styles.imageCount}>{uploadedImgUrls.length}/{MAX_IMAGES}</span>
                  <span className={styles.videoHint}>JPG / PNG / WebP / GIF / BMP</span>
                </div>
                {uploadedImgUrls.length > 0 && (
                  <button
                    type="button"
                    className={styles.trashBtn}
                    title="清空所有图片"
                    onClick={handleClearImages}
                  >
                    🗑️
                  </button>
                )}
              </div>

              <div className={styles.imageGrid}>
                <DocumentFileUpload
                  value={imageItems}
                  onChange={setImageItems}
                  uploadRequest={uploadImageFile}
                  accept={IMAGE_ACCEPT}
                  limit={MAX_IMAGES}
                  multiple
                  showFileList={false}
                  ariaLabel="上传知文图片"
                  onError={msg => setError(msg)}
                >
                  <div className={styles.uploadBox} role="button" tabIndex={0}>
                    <span>+</span>
                    <span className={styles.uploadBoxHint}>点击 / 拖拽<br />Ctrl+V 粘贴</span>
                  </div>
                </DocumentFileUpload>

                {uploadedImgUrls.map((url, index) => (
                  <div key={imageItems[index]?.uid ?? index} className={styles.imageThumbWrap}>
                    <img src={url} alt={`已上传 ${index + 1}`} className={styles.thumbImg} />
                    <span className={styles.indexBadge}>{index + 1}</span>
                    <button
                      type="button"
                      className={styles.deleteBtn}
                      onClick={() => handleDeleteImage(index)}
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className={styles.videoSection}>
              <div className={styles.videoSectionHeader}>
                <span>视频（可选，仅 1 个）</span>
                <span className={styles.videoHint}>MP4 / WebM / MOV / MKV · ≤ 500MB</span>
              </div>
              {videoPreviewUrl ? (
                <div className={styles.videoPreviewWrap}>
                  <video src={videoPreviewUrl} controls className={styles.videoPreview} />
                  <button
                    type="button"
                    className={`${styles.deleteBtn} ${styles.videoDeleteBtn}`}
                    title="移除视频"
                    onClick={handleDeleteVideo}
                  >
                    ✕
                  </button>
                </div>
              ) : (
                <DocumentFileUpload
                  value={videoItems}
                  onChange={setVideoItems}
                  uploadRequest={uploadVideoFile}
                  accept={VIDEO_ACCEPT}
                  limit={1}
                  maxSize={MAX_VIDEO_SIZE}
                  showFileList={false}
                  ariaLabel="上传知文视频"
                  onError={msg => setError(msg)}
                >
                  <div className={styles.uploadBox} role="button" tabIndex={0}>
                    <span>🎬</span>
                    <span className={styles.uploadBoxHint}>点击 / 拖拽<br />Ctrl+V 粘贴</span>
                  </div>
                </DocumentFileUpload>
              )}
              {videoUploading && (
                <div className={styles.videoHint} style={{ marginTop: 8 }}>
                  视频上传中，大文件可能需要一点时间…
                </div>
              )}
            </div>
              </>
            ) : null}
          </div>

          <div className={styles.card}>
            <div className={styles.editorFields}>
              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel} htmlFor="note-title">
                  标题<span className={styles.required} aria-hidden="true">*</span>
                </label>
                <input
                  ref={titleRef}
                  id="note-title"
                  type="text"
                  className={styles.titleInput}
                  placeholder="请输入标题"
                  maxLength={50}
                  value={title}
                  aria-required="true"
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>

              {contentMode === "markdown" ? (
                <div className={styles.fieldGroup}>
                  <label className={styles.fieldLabel} htmlFor="note-content">
                    正文<span className={styles.required} aria-hidden="true">*</span>
                  </label>
                  <textarea
                    ref={contentRef}
                    id="note-content"
                    className={styles.bodyTextarea}
                    placeholder="请输入正文"
                    maxLength={1000}
                    value={content}
                    aria-required="true"
                    onChange={(e) => setContent(e.target.value)}
                  />
                </div>
              ) : (
                <>
                  <div className={styles.fieldGroup}>
                    <label className={styles.fieldLabel} htmlFor="note-summary">
                      简介<span className={styles.optionalTag}>（选填）</span>
                    </label>
                    <input
                      id="note-summary"
                      type="text"
                      className={styles.summaryInput}
                      placeholder="用于列表展示，留空时自动提取网页文本"
                      maxLength={200}
                      value={summary}
                      onChange={(e) => setSummary(e.target.value)}
                    />
                  </div>

                  <div className={styles.fieldGroup}>
                    <div className={styles.htmlLabelRow}>
                      <label
                        className={styles.fieldLabel}
                        htmlFor={htmlInputMode === "code" ? "note-html" : "note-html-file"}
                      >
                        {htmlInputMode === "code" ? "HTML 代码" : "HTML 文件"}
                        <span className={styles.required} aria-hidden="true">*</span>
                      </label>
                      <div className={styles.htmlSubSwitch}>
                        <button
                          type="button"
                          className={htmlInputMode === "file" ? `${styles.subSwitchBtn} ${styles.subSwitchBtnActive}` : styles.subSwitchBtn}
                          onClick={() => setHtmlInputMode("file")}
                        >
                          上传文件
                        </button>
                        <button
                          type="button"
                          className={htmlInputMode === "code" ? `${styles.subSwitchBtn} ${styles.subSwitchBtnActive}` : styles.subSwitchBtn}
                          onClick={() => setHtmlInputMode("code")}
                        >
                          粘贴代码
                        </button>
                      </div>
                    </div>

                    {htmlInputMode === "file" ? (
                      htmlItems.length > 0 ? (
                        <div className={styles.htmlFileBar}>
                          <span className={styles.htmlFileName}>{htmlItems[0].name}</span>
                          <span className={styles.htmlFileMeta}>
                            {formatBytes(htmlItems[0].size ?? new Blob([htmlContent]).size)}
                          </span>
                          <button
                            type="button"
                            className={styles.htmlRemoveBtn}
                            onClick={handleRemoveHtmlFile}
                          >
                            移除
                          </button>
                        </div>
                      ) : (
                        <DocumentFileUpload
                          className={styles.htmlUploader}
                          inputId="note-html-file"
                          value={htmlItems}
                          onChange={handleHtmlItemsChange}
                          autoUpload={false}
                          accept={HTML_ACCEPT}
                          limit={1}
                          maxSize={MAX_INTERACTIVE_HTML_BYTES}
                          showFileList={false}
                          ariaLabel="上传交互网页 HTML 文件"
                          onError={msg => setError(msg)}
                        >
                          <div ref={htmlUploadRef} className={styles.htmlUploadBox} role="button" tabIndex={0}>
                            <span className={styles.htmlUploadPlus}>+</span>
                            <span className={styles.uploadBoxHint}>点击 / 拖拽 / Ctrl+V 粘贴</span>
                            <span className={styles.htmlFormatText}>.html / .htm · ≤ 2MB</span>
                          </div>
                        </DocumentFileUpload>
                      )
                    ) : (
                      <textarea
                        ref={htmlCodeRef}
                        id="note-html"
                        className={styles.htmlTextarea}
                        placeholder="粘贴单文件 HTML 代码（支持内联 CSS / JS / SVG / Canvas）"
                        value={htmlContent}
                        aria-required="true"
                        onChange={(e) => {
                          htmlReadSeqRef.current += 1;
                          setHtmlReading(false);
                          const nextVal = e.target.value;
                          setHtmlContent(nextVal);
                          if (htmlItems.length > 0) setHtmlItems([]);
                          if (new Blob([nextVal]).size > MAX_INTERACTIVE_HTML_BYTES) {
                            setError("交互网页文件大小请控制在 2MB 以内");
                          }
                        }}
                      />
                    )}
                  </div>
                </>
              )}
            </div>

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

            {contentMode === "markdown" ? (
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
            ) : null}
          </div>

          {contentMode === "html" && htmlContent.trim() ? (
            <div className={styles.card}>
              <div className={styles.htmlPreviewHeading}>沙箱预览</div>
              <InteractiveHtmlViewer
                html={htmlContent}
                title={title.trim() || htmlItems[0]?.name || "交互网页预览"}
              />
            </div>
          ) : null}

          <div className={styles.settingsCard}>
            <div
              className={styles.settingsHeader}
              onClick={() => setShowMoreSettings(!showMoreSettings)}
            >
              <span className={styles.settingsTitle}>更多设置</span>
              <span className={styles.toggleText}>
                {showMoreSettings ? "收起 ^" : "展开 ⌄"}
              </span>
            </div>

            {showMoreSettings && (
              <div className={styles.settingsBody}>
                <div className={styles.settingItem}>
                  <div className={styles.settingLabelWrap}>
                    <span>👤</span>
                    <span>可见范围</span>
                  </div>
                  <select
                    className={styles.selectInput}
                    value={visiblePublic ? "public" : "private"}
                    onChange={(e) => setVisiblePublic(e.target.value === "public")}
                  >
                    <option value="public">公开可见</option>
                    <option value="private">仅自己可见</option>
                  </select>
                </div>
              </div>
            )}
          </div>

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
              disabled={submitting || coverUploading || imageUploading || videoUploading || htmlReading}
            >
              {submitting ? "发布中…" : "发布"}
            </button>
          </div>
        </div>

        <div className={styles.rightCol}>
          <div className={styles.previewTabNav}>
            <button
              type="button"
              className={previewTab === "detail" ? `${styles.previewTabBtn} ${styles.previewTabBtnActive}` : styles.previewTabBtn}
              onClick={() => setPreviewTab("detail")}
            >
              笔记预览
            </button>
            <button
              type="button"
              className={previewTab === "feed" ? `${styles.previewTabBtn} ${styles.previewTabBtnActive}` : styles.previewTabBtn}
              onClick={() => setPreviewTab("feed")}
            >
              封面预览
            </button>
          </div>

          <div className={styles.phoneFrame}>
            <div className={styles.phoneScreen}>
              <div className={styles.phoneStatusBar}>
                <span>9:41</span>
                <span>📶 🛜 🔋</span>
              </div>

              {previewTab === "feed" ? (
                <>
                  <div className={styles.phoneTopNav}>
                    <span>☰</span>
                    <div className={styles.phoneTopTabs}>
                      <span>关注</span>
                      <span className={styles.phoneTabActive}>发现</span>
                      <span>附近</span>
                    </div>
                    <span>🔍</span>
                  </div>

                  <div className={styles.phoneSubNav}>
                    <span className={styles.phoneSubActive}>推荐</span>
                    <span>直播</span>
                    <span>短剧</span>
                    <span>穿搭</span>
                    <span>旅行</span>
                    <span>动漫</span>
                  </div>

                  <div className={styles.phoneBody}>
                    <div className={styles.feedGrid}>
                      <div className={styles.feedCard}>
                        <div className={styles.feedCardImageWrap}>
                          {videoPreviewUrl ? (
                            <video
                              src={videoPreviewUrl}
                              muted
                              playsInline
                              className={styles.feedCardImage}
                            />
                          ) : effectiveCoverPreviewUrl ? (
                            <img
                              src={effectiveCoverPreviewUrl}
                              alt="封面"
                              className={styles.feedCardImage}
                            />
                          ) : (
                            <DefaultDevilGraphic />
                          )}
                        </div>
                        <div className={styles.feedCardBody}>
                          <div className={styles.feedCardTitle}>
                            {title.trim() || "示例笔记标题1"}
                          </div>
                          <div className={styles.feedCardFooter}>
                            <div className={styles.feedAuthor}>
                              <div className={styles.feedAvatar}>
                                {authorName.slice(0, 1)}
                              </div>
                              <span>{authorName}</span>
                            </div>
                            <span className={styles.feedLike}>♡ 0</span>
                          </div>
                        </div>
                      </div>

                      <div className={styles.feedCard}>
                        <div className={styles.feedCardImageWrap}>
                          <div className={styles.placeholderCover} />
                        </div>
                        <div className={styles.feedCardBody}>
                          <div className={styles.feedCardTitle}>示例笔记标题1</div>
                          <div className={styles.feedCardFooter}>
                            <div className={styles.feedAuthor}>
                              <div className={styles.feedAvatar}>用</div>
                              <span>用户名</span>
                            </div>
                            <span className={styles.feedLike}>♡ 0</span>
                          </div>
                        </div>
                      </div>

                      <div className={styles.feedCard}>
                        <div className={styles.feedCardImageWrap}>
                          <div className={styles.placeholderCover} />
                        </div>
                        <div className={styles.feedCardBody}>
                          <div className={styles.feedCardTitle}>示例笔记标题2</div>
                          <div className={styles.feedCardFooter}>
                            <div className={styles.feedAuthor}>
                              <div className={styles.feedAvatar}>用</div>
                              <span>用户名</span>
                            </div>
                            <span className={styles.feedLike}>♡ 0</span>
                          </div>
                        </div>
                      </div>

                      <div className={styles.feedCard}>
                        <div className={styles.feedCardImageWrap}>
                          <div className={styles.placeholderCover} />
                        </div>
                        <div className={styles.feedCardBody}>
                          <div className={styles.feedCardTitle}>示例笔记标题3</div>
                          <div className={styles.feedCardFooter}>
                            <div className={styles.feedAuthor}>
                              <div className={styles.feedAvatar}>用</div>
                              <span>用户名</span>
                            </div>
                            <span className={styles.feedLike}>♡ 0</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className={styles.phoneBottomNav}>
                    <span className={styles.phoneBottomActive}>首页</span>
                    <span>市集</span>
                    <span className={styles.phonePlusBtn}>+</span>
                    <span>消息</span>
                    <span>我</span>
                  </div>
                </>
              ) : (
                <>
                  <div className={styles.detailTopNav}>
                    <button type="button" className={styles.detailBackBtn}>
                      ‹
                    </button>
                    <div className={styles.detailAuthorGroup}>
                      <div className={styles.detailAvatar}>
                        {authorName.slice(0, 1)}
                      </div>
                      <span className={styles.detailAuthorName}>{authorName}</span>
                      <span className={styles.detailFollowBtn}>+ 关注</span>
                    </div>
                    <button type="button" className={styles.detailShareBtn}>
                      ↗
                    </button>
                  </div>

                  <div className={styles.phoneBody}>
                    <div className={styles.detailView}>
                      <div className={styles.detailImageWrap}>
                        {videoPreviewUrl ? (
                          <video
                            src={videoPreviewUrl}
                            controls
                            className={styles.detailImage}
                          />
                        ) : effectiveCoverPreviewUrl ? (
                          <img
                            src={effectiveCoverPreviewUrl}
                            alt="主图"
                            className={styles.detailImage}
                          />
                        ) : (
                          <DefaultDevilGraphic />
                        )}
                      </div>
                      <div className={styles.detailContent}>
                        <h4 className={styles.detailTitle}>
                          {title.trim() || "示例笔记标题"}
                        </h4>
                        <p className={styles.detailDesc}>
                          {contentMode === "html"
                            ? (summary.trim() || htmlSummaryPreview || "交互网页内容")
                            : (content.trim() || "输入正文描述，真诚有价值的分享予人温暖")}
                        </p>
                        {selectedTags.length > 0 && (
                          <div className={styles.detailTags}>
                            {selectedTags.map((tag) => (
                              <span key={tag} className={styles.detailTag}>
                                #{tag}
                              </span>
                            ))}
                          </div>
                        )}
                        <div className={styles.detailMeta}>刚刚 · 发布于 重庆</div>
                      </div>
                    </div>
                  </div>

                  <div className={styles.detailBottomBar}>
                    <div className={styles.detailCommentPill}>
                      <span>✏️</span>
                      <span>说点什么...</span>
                    </div>
                    <div className={styles.detailActionIcons}>
                      <span>♡ 0</span>
                      <span>⭐ 0</span>
                      <span>💬 0</span>
                    </div>
                  </div>
                </>
              )}

              <div className={styles.homeIndicator} />
            </div>
          </div>
        </div>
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
