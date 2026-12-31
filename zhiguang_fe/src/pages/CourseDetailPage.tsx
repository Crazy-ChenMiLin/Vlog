import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import AppLayout from "@/components/layout/AppLayout";
import HeaderActions from "@/components/layout/HeaderActions";
import Tag from "@/components/common/Tag";
import { ArrowRightIcon, MinimizeIcon, SparkIcon } from "@/components/icons/Icon";
import AuthStatus from "@/features/auth/AuthStatus";
import styles from "./CourseDetailPage.module.css";
import { knowpostService } from "@/services/knowpostService";
import { useAuth } from "@/context/AuthContext";
import type { KnowpostDetailResponse } from "@/types/knowpost";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import LikeFavBar from "@/components/common/LikeFavBar";
import FollowButton from "@/components/common/FollowButton";
import CommentSection from "@/components/common/CommentSection";
import RelatedPostsRail from "@/components/detail/RelatedPostsRail";
import InteractiveHtmlViewer from "@/components/common/InteractiveHtmlViewer";
import { useRagStream } from "@/features/rag/hooks/useRagStream";
import { resolveApiUrl } from "@/services/apiClient";
import MarketPanel from "@/features/market/MarketPanel";
import { extractHtmlSummary, isInteractiveHtmlPost } from "@/utils/htmlSandbox";
import {
  buildExcerpt,
  DEFAULT_DESCRIPTION,
  DEFAULT_OG_IMAGE,
  SITE_NAME,
  SITE_ORIGIN,
  usePageMeta
} from "@/hooks/usePageMeta";

const RAG_SUGGESTIONS = [
  { label: "总结要点", prompt: "用三句话总结这篇知文的核心内容" },
  { label: "核心观点", prompt: "这篇知文的核心观点是什么？" },
  { label: "关键信息", prompt: "这篇知文有哪些值得记住的关键信息？" }
];

const VISIBILITY_LABEL: Record<string, string> = {
  public: "公开",
  followers: "仅关注者",
  school: "同校可见",
  private: "仅自己",
  unlisted: "不公开"
};

const formatPublishDate = (iso?: string) => {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("zh-CN", { year: "numeric", month: "long", day: "numeric" });
};

const estimateReadingMinutes = (text: string) => {
  const plain = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/[#>*_`~\-[\]()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!plain) return 0;
  return Math.max(1, Math.ceil(plain.length / 400));
};

const normalizeUserId = (value: number | string | null | undefined): number | undefined => {
  if (value === null || value === undefined || value === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const initialOf = (name?: string) => name?.trim().charAt(0).toUpperCase() || "知";

const MarkdownBody = ({ text }: { text: string }) => (
  <ReactMarkdown
    remarkPlugins={[remarkGfm]}
    components={{
      a: ({ node, ...props }) => <a {...props} target="_blank" rel="noreferrer" />,
      img: ({ node, ...props }) => (
        <img {...props} style={{ maxWidth: "100%", borderRadius: 12 }} />
      )
    }}
  >
    {text}
  </ReactMarkdown>
);

const CourseDetailPage = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const routerLocation = useLocation();
  const { tokens, user } = useAuth();

  const [detail, setDetail] = useState<KnowpostDetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const reloadDetail = useCallback(() => setReloadKey(key => key + 1), []);

  const [contentText, setContentText] = useState("");
  const [contentLoading, setContentLoading] = useState(false);
  const [contentError, setContentError] = useState<string | null>(null);

  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [avatarBroken, setAvatarBroken] = useState(false);
  const [failedImages, setFailedImages] = useState<string[]>([]);

  const images = (detail?.images ?? []).filter(src => !failedImages.includes(src));
  const previewImageSrc = images[Math.min(previewIndex, Math.max(0, images.length - 1))];

  const articleCardRef = useRef<HTMLElement | null>(null);
  const rowRef = useRef<HTMLDivElement | null>(null);
  const previewBoxRef = useRef<HTMLDivElement | null>(null);
  const answerRef = useRef<HTMLDivElement | null>(null);
  const [visibleCount, setVisibleCount] = useState(0);
  const [showNavLeft, setShowNavLeft] = useState(false);
  const [showNavRight, setShowNavRight] = useState(false);
  const [isTouch, setIsTouch] = useState(false);

  const [ragQuestion, setRagQuestion] = useState("");
  const [ragValidationError, setRagValidationError] = useState<string | null>(null);
  const [ragOpen, setRagOpen] = useState(false);
  const ragTopK = 5;
  const {
    answer: ragAnswer,
    loading: ragLoading,
    error: ragStreamError,
    start: startRagStream,
    stop: stopRag,
    reset: resetRag
  } = useRagStream();
  const ragError = ragValidationError ?? ragStreamError;

  useEffect(() => {
    resetRag();
    setRagQuestion("");
    setRagValidationError(null);
    if (articleCardRef.current) {
      articleCardRef.current.scrollTop = 0;
    }
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "auto" });
    }
  }, [id, user?.id, resetRag]);

  const goBack = () => {
    if (routerLocation.key !== "default") {
      navigate(-1);
    } else {
      navigate("/");
    }
  };

  const goLogin = () => {
    navigate("/login", { state: { from: routerLocation.pathname + routerLocation.search } });
  };

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!id) return;
      setError(null);
      setDetail(null);
      setContentText("");
      setContentError(null);
      setContentLoading(false);
      setAvatarBroken(false);
      setFailedImages([]);
      try {
        const resp = await knowpostService.detail(id, tokens?.accessToken ?? undefined);
        if (cancelled) return;
        setDetail(resp);
        if (resp.contentUrl) {
          const allowAnonymous = resp.visible === "public";
          if (allowAnonymous || !!tokens?.accessToken) {
            setContentLoading(true);
            try {
              const text = await fetch(resp.contentUrl, { credentials: "omit" }).then(r => {
                if (!r.ok) throw new Error(`HTTP ${r.status}`);
                return r.text();
              });
              if (!cancelled) {
                setContentText(text);
                setContentError(null);
              }
            } catch {
              if (!cancelled) setContentError("正文暂时无法加载，可能为非公开内容或网络受限。");
            } finally {
              if (!cancelled) setContentLoading(false);
            }
          } else {
            setContentError("该知文非公开，请登录后查看正文");
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "加载失败";
        if (!cancelled) setError(msg);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [id, tokens?.accessToken, reloadKey]);

  const isInteractiveHtml = isInteractiveHtmlPost(detail);

  const articleDescription = useMemo(() => {
    const desc = buildExcerpt(detail?.description, 160);
    if (desc) return desc;
    const rawBody = isInteractiveHtml ? extractHtmlSummary(contentText, 240) : contentText;
    const fromBody = buildExcerpt(rawBody, 160);
    return fromBody || DEFAULT_DESCRIPTION;
  }, [detail?.description, contentText, isInteractiveHtml]);

  const articleJsonLd = useMemo(() => {
    if (!detail || detail.visible !== "public") return null;
    const postUrl = `${SITE_ORIGIN}/post/${detail.id}`;
    const coverImage = detail.coverUrl || images[0] || DEFAULT_OG_IMAGE;
    const isFree = detail.canRead !== false && !detail.listing;
    return {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "TechArticle",
          "@id": `${postUrl}#article`,
          headline: detail.title,
          description: articleDescription,
          url: postUrl,
          mainEntityOfPage: {
            "@type": "WebPage",
            "@id": postUrl
          },
          inLanguage: "zh-CN",
          image: [coverImage],
          isAccessibleForFree: isFree,
          ...(detail.publishTime ? { datePublished: detail.publishTime } : {}),
          ...(detail.tags && detail.tags.length > 0 ? { keywords: detail.tags.join(", ") } : {}),
          author: {
            "@type": "Person",
            name: detail.authorNickname || "知光作者"
          },
          publisher: {
            "@type": "Organization",
            "@id": `${SITE_ORIGIN}/#organization`,
            name: SITE_NAME,
            logo: {
              "@type": "ImageObject",
              url: DEFAULT_OG_IMAGE
            }
          }
        },
        {
          "@type": "BreadcrumbList",
          itemListElement: [
            {
              "@type": "ListItem",
              position: 1,
              name: SITE_NAME,
              item: `${SITE_ORIGIN}/`
            },
            {
              "@type": "ListItem",
              position: 2,
              name: detail.title,
              item: postUrl
            }
          ]
        }
      ]
    };
  }, [detail, articleDescription, images]);

  const isPublicPost = !detail || detail.visible === "public";
  const canExposeMarkdown = Boolean(detail && detail.visible === "public" && detail.canRead !== false && !detail.listing);

  usePageMeta({
    title: detail?.title ? `${detail.title} - ${SITE_NAME}` : `知文 - ${SITE_NAME}`,
    description: articleDescription,
    canonicalPath: id ? `/post/${id}` : "/post",
    ogType: "article",
    ogImage: detail?.coverUrl || images[0] || DEFAULT_OG_IMAGE,
    robots: isPublicPost
      ? "index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1"
      : "noindex, nofollow",
    markdownAlternateUrl: canExposeMarkdown && detail ? `${SITE_ORIGIN}/api/v1/geo/posts/${detail.id}.md` : undefined,
    jsonLd: articleJsonLd
  });

  // 计算一行可展示的图片数量
  useEffect(() => {
    const calc = () => {
      const el = rowRef.current;
      if (!el) return;
      const width = el.clientWidth;
      const itemW = 180;
      const gap = 12;
      const count = Math.max(1, Math.floor((width + gap) / (itemW + gap)));
      setVisibleCount(count);
    };
    calc();
    window.addEventListener("resize", calc);
    return () => window.removeEventListener("resize", calc);
  }, [detail?.images]);

  useEffect(() => {
    const touch = "ontouchstart" in window || navigator.maxTouchPoints > 0;
    setIsTouch(touch);
    if (touch) {
      setShowNavLeft(true);
      setShowNavRight(true);
    }
  }, []);

  useEffect(() => {
    if (!ragAnswer) return;
    const el = answerRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [ragAnswer]);

  useEffect(() => {
    if (previewOpen && images.length === 0) {
      setPreviewOpen(false);
    }
  }, [previewOpen, images.length]);

  useEffect(() => {
    if (!previewOpen) return;
    const count = images.length;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPreviewOpen(false);
      if (count > 1 && event.key === "ArrowLeft") {
        setPreviewIndex(i => (i - 1 + count) % count);
      }
      if (count > 1 && event.key === "ArrowRight") {
        setPreviewIndex(i => (i + 1) % count);
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [previewOpen, images.length]);

  const handlePreviewMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isTouch) return;
    const el = previewBoxRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const threshold = Math.max(60, Math.min(120, rect.width * 0.08));
    setShowNavLeft(x < threshold);
    setShowNavRight(x > rect.width - threshold);
  };

  const handlePreviewMouseLeave = () => {
    if (isTouch) return;
    setShowNavLeft(false);
    setShowNavRight(false);
  };

  const openPreview = (index: number) => {
    setPreviewIndex(index);
    setPreviewOpen(true);
  };

  const prevImage = () => {
    if (images.length < 2) return;
    setPreviewIndex(i => (i - 1 + images.length) % images.length);
  };

  const nextImage = () => {
    if (images.length < 2) return;
    setPreviewIndex(i => (i + 1) % images.length);
  };

  const startRag = (preset?: string) => {
    if (!id || !detail || detail.canRead === false || isInteractiveHtml) return;
    const question = (preset ?? ragQuestion).trim();
    if (!question) return;
    if (detail.visible !== "public") {
      setRagValidationError("仅“公开”知文支持问答");
      return;
    }
    if (!tokens?.accessToken) {
      goLogin();
      return;
    }
    setRagValidationError(null);
    if (preset) setRagQuestion(preset);
    const query = new URLSearchParams({ question, topK: String(ragTopK) });
    startRagStream(resolveApiUrl(`/api/v1/knowposts/${id}/qa/stream?${query.toString()}`));
  };

  const handleRagKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      startRag();
    }
  };

  const publishedAt = formatPublishDate(detail?.publishTime);
  const readingMinutes = isInteractiveHtml ? 0 : estimateReadingMinutes(contentText);
  const locked = detail?.canRead === false;
  const trimmedDesc = detail?.description?.trim() ?? "";
  const lead = trimmedDesc && trimmedDesc !== detail?.title?.trim()
    && (locked || isInteractiveHtml || (contentText && !contentText.includes(trimmedDesc)))
    ? trimmedDesc : null;
  const rawAuthorId = detail?.authorId ?? null;
  const derivedAuthorId =
    normalizeUserId(rawAuthorId) ??
    normalizeUserId(detail?.authorAvatar?.match(/\/avatars\/(\d+)-/)?.[1]);
  const isSelf = Boolean(
    (derivedAuthorId !== undefined &&
      user?.id !== undefined &&
      String(user.id) === String(derivedAuthorId)) ||
      (detail?.authorNickname && user?.nickname && detail.authorNickname === user.nickname)
  );
  const canAsk = Boolean(tokens?.accessToken) && !locked && detail?.visible === "public";
  const showRagAnswer = ragLoading || Boolean(ragAnswer) || Boolean(ragError);

  const handleImageError = (src: string) => {
    setFailedImages(prev => (prev.includes(src) ? prev : [...prev, src]));
  };

  const topBar = (
    <header className={styles.topBar}>
      <button type="button" className={styles.backButton} onClick={goBack} aria-label="返回上一页">
        <ArrowRightIcon width={15} height={15} className={styles.backIcon} />
        <span className={styles.backLabel}>返回</span>
      </button>
      <div className={styles.topBarRight}>
        {detail && !locked && !isInteractiveHtml ? (
          <button
            type="button"
            className={`${styles.ragTopTrigger} ${ragOpen ? styles.ragTopTriggerActive : ""}`}
            onClick={() => setRagOpen(prev => !prev)}
            aria-expanded={ragOpen}
            aria-label={ragOpen ? "收起知文问答" : "打开知文问答"}
          >
            <SparkIcon width={15} height={15} />
            <span>AI 问答</span>
          </button>
        ) : null}
        <HeaderActions rightSlot={<AuthStatus />} />
      </div>
    </header>
  );

  return (
    <AppLayout header={topBar} variant="cardless">
      <div className={styles.detailWorkspace}>
        <article
          ref={articleCardRef}
          className={styles.detailCard}
          aria-labelledby={detail ? "article-title" : undefined}
        >
        {!detail && !error ? (
          <div className={styles.skeleton} aria-busy="true" aria-label="正在加载知文">
            <div className={styles.skeletonTitle} />
            <div className={styles.skeletonByline}>
              <div className={styles.skeletonAvatar} />
              <div className={styles.skeletonBylineText}>
                <div className={styles.skeletonLine} style={{ width: 128 }} />
                <div className={styles.skeletonLine} style={{ width: 210 }} />
              </div>
            </div>
            <div className={styles.skeletonParagraph}>
              <div className={styles.skeletonLine} />
              <div className={styles.skeletonLine} />
              <div className={styles.skeletonLine} style={{ width: "58%" }} />
            </div>
          </div>
        ) : null}

        {error ? (
          <div className={styles.errorState} role="alert">
            <div className={styles.errorBadge}>!</div>
            <h1 className={styles.errorTitle}>这篇知文暂时无法打开</h1>
            <p className={styles.errorText}>{error}</p>
            <div className={styles.errorActions}>
              <button
                type="button"
                className={styles.primaryButton}
                onClick={() => setReloadKey(key => key + 1)}
              >
                重新加载
              </button>
              <Link className={styles.secondaryButton} to="/">
                返回首页
              </Link>
            </div>
          </div>
        ) : null}

        {detail ? (
          <>
            <header className={styles.articleHeader}>
              <h1 id="article-title" className={styles.title}>
                {detail.title}
              </h1>

              {lead ? <p className={styles.lead}>{lead}</p> : null}

              <div className={styles.byline}>
                <div className={styles.author}>
                  {detail.authorAvatar && !avatarBroken ? (
                    <img
                      className={styles.avatar}
                      src={detail.authorAvatar}
                      alt={detail.authorNickname}
                      onError={() => setAvatarBroken(true)}
                    />
                  ) : (
                    <span className={styles.avatarFallback} aria-hidden="true">
                      {initialOf(detail.authorNickname)}
                    </span>
                  )}
                  <div className={styles.authorText}>
                    <span className={styles.authorName}>{detail.authorNickname}</span>
                    <span className={styles.authorMeta}>
                      {publishedAt ? (
                        <time dateTime={detail.publishTime}>{publishedAt}</time>
                      ) : null}
                      {publishedAt && (readingMinutes || isInteractiveHtml) ? (
                        <span className={styles.dot} aria-hidden="true" />
                      ) : null}
                      {isInteractiveHtml ? (
                        <span className={styles.interactiveBadge}>交互网页</span>
                      ) : readingMinutes ? (
                        <span>约 {readingMinutes} 分钟</span>
                      ) : null}
                      {detail.visible !== "public" ? (
                        <>
                          <span className={styles.dot} aria-hidden="true" />
                          <span className={styles.visibility}>
                            {VISIBILITY_LABEL[detail.visible] ?? detail.visible}
                          </span>
                        </>
                      ) : null}
                    </span>
                  </div>
                  {derivedAuthorId && !isSelf ? (
                    <FollowButton targetUserId={derivedAuthorId} />
                  ) : null}
                </div>
                <LikeFavBar
                  entityId={detail.id}
                  initialCounts={{ like: detail.likeCount ?? 0, fav: detail.favoriteCount ?? 0 }}
                  initialState={{ liked: detail.liked, faved: detail.faved }}
                />
              </div>

              {(detail.tags ?? []).length ? (
                <div className={styles.tagList}>
                  {(detail.tags ?? []).map(tag => (
                    <Tag key={tag}>#{tag}</Tag>
                  ))}
                </div>
              ) : null}
            </header>

            {detail.videoUrl && !locked ? (
              <div className={styles.videoRow}>
                <video
                  className={styles.videoPlayer}
                  src={detail.videoUrl}
                  controls
                  preload="metadata"
                  playsInline
                />
              </div>
            ) : null}

            {images.length ? (
              <div
                ref={rowRef}
                className={`${styles.imageRow} ${images.length === 1 ? styles.imageRowSingle : ""}`}
              >
                {images.slice(0, visibleCount).map((src, idx) => {
                  const isLastVisible = idx === visibleCount - 1 && images.length > visibleCount;
                  return (
                    <div
                      key={src + idx}
                      className={styles.imageItem}
                      onClick={() => openPreview(idx)}
                    >
                      <img
                        className={styles.image}
                        src={src}
                        alt={detail.title}
                        onError={() => handleImageError(src)}
                      />
                      {isLastVisible ? (
                        <div className={styles.moreBadge}>+{images.length - visibleCount}</div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : null}

            <div
              className={`${styles.contentRow} ${locked ? styles.contentRowLocked : ""} ${isInteractiveHtml ? styles.contentRowInteractive : ""}`}
            >
              <div className={styles.contentMain}>
                <MarketPanel
                  key={`${detail.id}:${user?.id ?? "guest"}`}
                  detail={detail}
                  accessToken={tokens?.accessToken}
                  returnedOrder={new URLSearchParams(routerLocation.search).get("marketOrder")}
                  onChanged={reloadDetail}
                  onLogin={goLogin}
                />
                {locked ? null : contentLoading ? (
                  <div className={styles.bodySkeleton} aria-busy="true" aria-label="正在加载正文">
                    <div className={styles.skeletonLine} />
                    <div className={styles.skeletonLine} />
                    <div className={styles.skeletonLine} style={{ width: "76%" }} />
                  </div>
                ) : contentText ? (
                  isInteractiveHtml ? (
                    <InteractiveHtmlViewer html={contentText} title={detail.title} />
                  ) : (
                    <div className={`${styles.body} ${styles.markdown}`}>
                      <MarkdownBody text={contentText} />
                    </div>
                  )
                ) : contentError ? null : (
                  <p className={styles.bodyEmpty}>这篇知文还没有正文内容。</p>
                )}

                {contentError ? (
                  <div className={styles.contentNotice}>
                    <span>{contentError}</span>
                    {detail.contentUrl && !isInteractiveHtml ? (
                      <a href={detail.contentUrl} target="_blank" rel="noreferrer">
                        查看原文
                      </a>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <div className={styles.commentsSection}>
                <CommentSection postId={detail.id} />
              </div>
            </div>
          </>
        ) : null}
        </article>

        <div className={styles.railColumn}>
          <RelatedPostsRail
            postId={id}
            currentTags={detail?.tags}
            enabled={Boolean(id && tokens?.accessToken)}
          />
        </div>
      </div>

      {detail && !locked && !isInteractiveHtml ? (
        <aside className={`${styles.ragPanel} ${ragOpen ? "" : styles.ragHidden}`} aria-label="知文问答">
          <div className={styles.ragHeader}>
            <span className={styles.ragIcon} aria-hidden="true">
              <SparkIcon width={18} height={18} />
            </span>
            <div className={styles.ragHeading}>
              <span className={styles.ragTitle}>知文问答</span>
              <span className={styles.ragSubtitle}>基于本篇内容生成回答</span>
            </div>
            <span className={styles.ragVip}>VIP</span>
            <button
              type="button"
              className={styles.ragClose}
              onClick={() => setRagOpen(false)}
              aria-label="收起问答面板"
              title="收起"
            >
              <MinimizeIcon width={18} height={18} strokeWidth={2} />
            </button>
          </div>

          <div className={styles.ragBody}>
            {!canAsk ? (
              <div className={styles.ragLocked}>
                <p>
                  {tokens?.accessToken
                    ? "仅“公开”知文支持问答，这篇知文暂时无法提问。"
                    : "AI 助手可以帮你快速读懂这篇知文，需要先登录。"}
                </p>
                {!tokens?.accessToken ? (
                  <button type="button" className={styles.ragLoginLink} onClick={goLogin}>
                    登录后可用 ↗
                  </button>
                ) : null}
              </div>
            ) : (
              <>
                <textarea
                  className={styles.ragInput}
                  placeholder="问点什么，例如：这篇知文的核心观点是什么？"
                  value={ragQuestion}
                  onChange={event => {
                    setRagQuestion(event.target.value);
                    setRagValidationError(null);
                  }}
                  onKeyDown={handleRagKeyDown}
                  maxLength={300}
                  rows={3}
                  aria-label="输入关于这篇知文的问题"
                />

                <div className={styles.ragActions}>
                  <span className={styles.ragHint}>
                    {ragLoading ? "正在生成回答…" : "Enter 发送 · Shift + Enter 换行"}
                  </span>
                  {ragLoading ? (
                    <button type="button" className={styles.ragStop} onClick={stopRag}>
                      停止生成
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={styles.ragSend}
                      onClick={() => startRag()}
                      disabled={!ragQuestion.trim()}
                    >
                      提问
                      <ArrowRightIcon width={15} height={15} />
                    </button>
                  )}
                </div>

                {!ragAnswer && !ragLoading && !ragError ? (
                  <div className={styles.ragSuggestions}>
                    <span className={styles.ragSuggestionsLabel}>试试这样问</span>
                    <div className={styles.ragChips}>
                      {RAG_SUGGESTIONS.map(item => (
                        <button
                          key={item.label}
                          type="button"
                          className={styles.ragChip}
                          onClick={() => startRag(item.prompt)}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {ragError ? (
                  <div className={styles.ragError} role="alert">
                    {ragError}
                  </div>
                ) : null}

                {showRagAnswer ? (
                  <div className={styles.ragAnswer} ref={answerRef} aria-live="polite">
                    {ragAnswer ? (
                      <div className={`${styles.markdown} ${styles.ragAnswerBody}`}>
                        <MarkdownBody text={ragAnswer} />
                        {ragLoading ? <span className={styles.caret} aria-hidden="true" /> : null}
                      </div>
                    ) : (
                      <div className={styles.typing} aria-label="正在生成回答">
                        <span />
                        <span />
                        <span />
                      </div>
                    )}
                  </div>
                ) : null}
              </>
            )}
          </div>
        </aside>
      ) : null}

      {detail && !locked && !isInteractiveHtml ? (
        <button
          type="button"
          className={`${styles.ragFab} ${ragOpen ? styles.ragHidden : ""}`}
          onClick={() => setRagOpen(true)}
          aria-label="打开知文问答"
        >
          <SparkIcon width={16} height={16} />
          AI 问答
        </button>
      ) : null}

      {previewOpen && images.length ? (
        <div className={styles.previewOverlay} onClick={() => setPreviewOpen(false)}>
          <div
            className={styles.previewBox}
            ref={previewBoxRef}
            onMouseMove={handlePreviewMouseMove}
            onMouseLeave={handlePreviewMouseLeave}
            onClick={e => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="图片预览"
          >
            <img
              className={styles.previewImage}
              src={previewImageSrc}
              alt={detail?.title}
              onError={() => previewImageSrc && handleImageError(previewImageSrc)}
            />
            {images.length > 1 ? (
              <span className={styles.previewCounter}>
                {Math.min(previewIndex, images.length - 1) + 1} / {images.length}
              </span>
            ) : null}
            <button
              type="button"
              className={`${styles.navButton} ${styles.navButtonLeft} ${showNavLeft ? styles.navButtonVisible : ""}`}
              onClick={event => {
                event.stopPropagation();
                prevImage();
              }}
              aria-label="上一张"
            >
              <ArrowRightIcon width={24} height={24} style={{ transform: "rotate(180deg)" }} />
            </button>
            <button
              type="button"
              className={`${styles.navButton} ${styles.navButtonRight} ${showNavRight ? styles.navButtonVisible : ""}`}
              onClick={event => {
                event.stopPropagation();
                nextImage();
              }}
              aria-label="下一张"
            >
              <ArrowRightIcon width={24} height={24} />
            </button>
            <button
              type="button"
              className={styles.closeButton}
              onClick={event => {
                event.stopPropagation();
                setPreviewOpen(false);
              }}
              aria-label="关闭预览"
            >
              ✕
            </button>
          </div>
        </div>
      ) : null}
    </AppLayout>
  );
};

export default CourseDetailPage;
