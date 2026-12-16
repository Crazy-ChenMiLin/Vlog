import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { commentService } from "@/services/commentService";
import type { CommentItem } from "@/types/comment";
import { ChatBubbleIcon } from "@/components/icons/Icon";
import styles from "./CommentSection.module.css";

type CommentSectionProps = {
  postId: string;
};

const PAGE_SIZE = 20;

const CommentSection = ({ postId }: CommentSectionProps) => {
  const { tokens, user } = useAuth();
  const navigate = useNavigate();
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  const loadPage = useCallback(async (p: number, append: boolean) => {
    setLoading(true);
    setError(null);
    try {
      const list = await commentService.list(postId, p, PAGE_SIZE);
      if (append) {
        setComments(prev => [...prev, ...list]);
      } else {
        setComments(list);
      }
      setHasMore(list.length === PAGE_SIZE);
      setPage(p);
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载评论失败");
    } finally {
      setLoading(false);
    }
  }, [postId]);

  useEffect(() => {
    void loadPage(1, false);
  }, [loadPage]);

  const goLogin = () => {
    navigate("/login", { state: { from: window.location.pathname } });
  };

  const handleSubmit = async () => {
    const text = input.trim();
    if (!text || submitting) return;
    if (!tokens?.accessToken) {
      goLogin();
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await commentService.create({ postId, content: text }, tokens.accessToken);
      setInput("");
      await loadPage(1, false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "发表评论失败");
    } finally {
      setSubmitting(false);
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      void handleSubmit();
    }
  };

  const handleLoadMore = () => {
    if (!loading && hasMore) {
      void loadPage(page + 1, true);
    }
  };

  const formatTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleString("zh-CN", {
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      });
    } catch {
      return iso;
    }
  };

  const isAgent = (item: CommentItem) => item.authorType === "AGENT";

  const totalCount = comments.reduce((sum, c) => sum + 1 + (c.replies?.length ?? 0), 0);
  const countLabel = hasMore ? `${totalCount}+` : String(totalCount);

  return (
    <section className={styles.section} aria-labelledby="comment-section-title">
      <div className={styles.heading}>
        <h3 id="comment-section-title" className={styles.title}>评论</h3>
        <span className={styles.count}>{countLabel}</span>
      </div>

      {tokens?.accessToken ? (
        <div className={styles.composer}>
          <div className={styles.composerAvatar} aria-hidden="true">
            {user?.avatar ? (
              <img src={user.avatar} alt="" />
            ) : (
              <span>{user?.nickname?.trim().charAt(0).toUpperCase() || "我"}</span>
            )}
          </div>
          <div className={styles.composerBox}>
            <textarea
              className={styles.textarea}
              placeholder="写下你的评论，分享你的看法…"
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              maxLength={1024}
              rows={3}
              disabled={submitting}
              aria-label="评论内容"
            />
            <div className={styles.inputFooter}>
              <span className={styles.charCount}>{input.length}/1024</span>
              <div className={styles.footerRight}>
                <span className={styles.shortcut}>Ctrl + Enter 发送</span>
                <button
                  type="button"
                  className={styles.submitBtn}
                  onClick={() => void handleSubmit()}
                  disabled={submitting || !input.trim()}
                >
                  {submitting ? "发送中…" : "发表评论"}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className={styles.loginPrompt}>
          <span className={styles.loginIcon} aria-hidden="true">
            <ChatBubbleIcon width={20} height={20} />
          </span>
          <div className={styles.loginText}>
            <p>登录后参与讨论</p>
            <span>说说你的看法，和作者一起交流</span>
          </div>
          <button type="button" className={styles.loginButton} onClick={goLogin}>
            去登录
          </button>
        </div>
      )}

      {error ? <div className={styles.error} role="alert">{error}</div> : null}

      <div className={styles.list} ref={listEndRef}>
        {loading && comments.length === 0 ? (
          <div className={styles.loading}>正在加载评论…</div>
        ) : null}
        {!loading && comments.length === 0 ? (
          <div className={styles.empty}>
            <ChatBubbleIcon width={26} height={26} />
            <p>还没有评论，来留下第一条想法吧</p>
          </div>
        ) : null}
        {comments.map(c => {
          const agent = isAgent(c);
          const replies = c.replies ?? [];
          return (
            <div key={c.id} className={styles.comment}>
              <div className={styles.avatarWrap}>
                {c.avatar ? (
                  <img className={styles.avatar} src={c.avatar} alt={c.nickname} />
                ) : (
                  <div className={agent ? `${styles.avatarFallback} ${styles.agentAvatarFallback}` : styles.avatarFallback}>
                    {agent ? "光" : c.nickname?.charAt(0).toUpperCase() || "?"}
                  </div>
                )}
              </div>
              <div className={styles.commentBody}>
                <div className={styles.commentMeta}>
                  <span className={styles.nickname}>{c.nickname || (agent ? "知光 Agent" : "用户")}</span>
                  {agent ? <span className={styles.agentBadge}>知光 Agent</span> : null}
                  {c.replyToNickname ? (
                    <span className={styles.replyTarget}>回复 @{c.replyToNickname}</span>
                  ) : null}
                  {user && String(user.id) === String(c.userId) ? (
                    <span className={styles.selfBadge}>我</span>
                  ) : null}
                  <span className={styles.time}>{formatTime(c.createTime)}</span>
                </div>
                <div className={styles.commentContent}>{c.content}</div>

                {replies.length > 0 ? (
                  <div className={styles.replies} aria-label="知光回复">
                    {replies.map(reply => {
                      const replyAgent = isAgent(reply);
                      const targetName = reply.replyToNickname || c.nickname;
                      return (
                        <div key={reply.id} className={styles.replyItem}>
                          <div className={styles.replyAvatarWrap}>
                            {reply.avatar ? (
                              <img className={styles.replyAvatar} src={reply.avatar} alt={reply.nickname} />
                            ) : (
                              <div className={replyAgent ? `${styles.replyAvatarFallback} ${styles.agentAvatarFallback}` : styles.replyAvatarFallback}>
                                {replyAgent ? "光" : reply.nickname?.charAt(0).toUpperCase() || "?"}
                              </div>
                            )}
                          </div>
                          <div className={styles.replyBody}>
                            <div className={styles.commentMeta}>
                              <span className={styles.nickname}>
                                {reply.nickname || (replyAgent ? "知光 Agent" : "用户")}
                              </span>
                              {replyAgent ? <span className={styles.agentBadge}>知光 Agent</span> : null}
                              {targetName ? (
                                <span className={styles.replyTarget}>回复 @{targetName}</span>
                              ) : null}
                              {user && String(user.id) === String(reply.userId) ? (
                                <span className={styles.selfBadge}>我</span>
                              ) : null}
                              <span className={styles.time}>{formatTime(reply.createTime)}</span>
                            </div>
                            <div className={styles.replyContent}>{reply.content}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      {hasMore ? (
        <button
          type="button"
          className={styles.loadMore}
          onClick={handleLoadMore}
          disabled={loading}
        >
          {loading ? "加载中…" : "加载更多评论"}
        </button>
      ) : null}
    </section>
  );
};

export default CommentSection;
