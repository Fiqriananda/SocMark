"use client";

import { useState, useEffect, useRef } from "react";
import Footer from "./Footer";
import {
  Avatar,
  NoticeBar,
  ProductPins,
  ProductQuickView,
  type Notice,
} from "./FeedShared";
import { useAuth } from "../context/AuthContext";
import {
  authorName,
  createComment,
  deleteComment,
  errorMessage,
  fetchComments,
  fetchFeed,
  formatTimeAgo,
  isAuthError,
  postImage,
  toggleLike,
  type CommentItem,
  type FeedPost,
  type FeedType,
} from "../lib/feedApi";

const FEED_PAGE_SIZE = 12;
const SAVED_STORAGE_KEY = "socmark_saved";

const FEED_TABS: { id: FeedType; label: string }[] = [
  { id: "for_you", label: "Untuk Kamu" },
  { id: "following", label: "Mengikuti" },
];

/** Remove a comment (or a reply) from a loaded thread list. */
function withoutComment(list: CommentItem[], commentId: string): CommentItem[] {
  return list
    .filter((comment) => comment.id !== commentId)
    .map((comment) => ({
      ...comment,
      replies: (comment.replies ?? []).filter(
        (reply) => reply.id !== commentId,
      ),
    }));
}

function CommentRow({
  comment,
  deletingId,
  onDelete,
}: {
  comment: CommentItem;
  deletingId: string | null;
  onDelete: (comment: CommentItem) => void;
}) {
  const deleting = deletingId === comment.id;
  const replies = comment.replies ?? [];

  return (
    <div className="modal-comment-item">
      <Avatar
        className="modal-comment-avatar"
        avatarUrl={comment.author.avatarUrl}
        label={authorName(comment.author)}
      />
      <div className="modal-comment-body">
        <span className="modal-comment-name">{authorName(comment.author)}</span>
        <span className="modal-comment-ago">
          {formatTimeAgo(comment.createdAt)}
        </span>
        <p className="modal-comment-text">{comment.content}</p>
        {comment.isAuthor && (
          <button
            type="button"
            onClick={() => onDelete(comment)}
            disabled={deleting}
            aria-label="Hapus komentar"
            style={{
              border: 0,
              background: "transparent",
              padding: 0,
              fontSize: "12px",
              color: "#b91c1c",
              cursor: deleting ? "not-allowed" : "pointer",
            }}
          >
            {deleting ? "Menghapus…" : "Hapus"}
          </button>
        )}
        {replies.length > 0 && (
          <div
            style={{
              marginTop: "8px",
              display: "flex",
              flexDirection: "column",
              gap: "8px",
            }}
          >
            {replies.map((reply) => (
              <CommentRow
                key={reply.id}
                comment={reply}
                deletingId={deletingId}
                onDelete={onDelete}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default function FeedView() {
  const { status, user } = useAuth();

  const [feedType, setFeedType] = useState<FeedType>("for_you");
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [likingIds, setLikingIds] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<Notice | null>(null);

  const [modalPostId, setModalPostId] = useState<string | null>(null);
  const [activeProductId, setActiveProductId] = useState<string | null>(null);

  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsError, setCommentsError] = useState("");
  const [commentsCursor, setCommentsCursor] = useState<string | null>(null);
  const [commentsHasMore, setCommentsHasMore] = useState(false);
  const [loadingMoreComments, setLoadingMoreComments] = useState(false);
  const [newCommentText, setNewCommentText] = useState("");
  const [posting, setPosting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const commentInputRef = useRef<HTMLInputElement>(null);

  const modalPost = posts.find((post) => post.id === modalPostId) ?? null;
  const followingNeedsLogin = feedType === "following" && status === "guest";

  // Bookmarks stay on the device (the backend has no "save" endpoint). Old fake like/comment caches are dropped.
  useEffect(() => {
    try {
      const storedSaved = localStorage.getItem(SAVED_STORAGE_KEY);
      /* eslint-disable react-hooks/set-state-in-effect -- one-time rehydrate of bookmarks from localStorage */
      if (storedSaved)
        setSavedIds(
          new Set((JSON.parse(storedSaved) as unknown[]).map(String)),
        );
      /* eslint-enable react-hooks/set-state-in-effect */
      localStorage.removeItem("socmark_liked");
      localStorage.removeItem("socmark_comments");
    } catch {
      // ignore
    }
  }, []);

  // Load the first page of the live feed (re-runs when the tab changes or the auth state settles).
  useEffect(() => {
    if (status === "loading") return;
    let cancelled = false;
    (async () => {
      try {
        const page = await fetchFeed({ feedType, limit: FEED_PAGE_SIZE });
        if (cancelled) return;
        setPosts(page.data);
        setNextCursor(page.nextCursor);
        setHasMore(page.hasMore);
        setError("");
      } catch (caught) {
        if (cancelled) return;
        setPosts([]);
        setNextCursor(null);
        setHasMore(false);
        setError(
          errorMessage(
            caught,
            "Gagal memuat posting. Periksa koneksi lalu muat ulang.",
          ),
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [status, feedType, reloadKey]);

  // Load the comments of the open post.
  useEffect(() => {
    if (!modalPostId) return;
    let cancelled = false;
    (async () => {
      try {
        const page = await fetchComments(modalPostId);
        if (cancelled) return;
        setComments(page.data);
        setCommentsCursor(page.nextCursor);
        setCommentsHasMore(page.hasMore);
        setCommentsError("");
      } catch (caught) {
        if (cancelled) return;
        setComments([]);
        setCommentsCursor(null);
        setCommentsHasMore(false);
        setCommentsError(errorMessage(caught, "Gagal memuat komentar."));
      } finally {
        if (!cancelled) setCommentsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [modalPostId, status]);

  const patchPost = (postId: string, patch: (post: FeedPost) => FeedPost) => {
    setPosts((previous) =>
      previous.map((post) => (post.id === postId ? patch(post) : post)),
    );
  };

  const promptLogin = (message: string) =>
    setNotice({ message, needsLogin: true });

  const selectFeedType = (next: FeedType) => {
    if (next === feedType) return;
    setLoading(true);
    setError("");
    setNotice(null);
    setFeedType(next);
  };

  const retryLoad = () => {
    setLoading(true);
    setError("");
    setReloadKey((key) => key + 1);
  };

  const loadMorePosts = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await fetchFeed({
        feedType,
        cursor: nextCursor,
        limit: FEED_PAGE_SIZE,
      });
      setPosts((previous) => {
        const seen = new Set(previous.map((post) => post.id));
        return [...previous, ...page.data.filter((post) => !seen.has(post.id))];
      });
      setNextCursor(page.nextCursor);
      setHasMore(page.hasMore);
    } catch (caught) {
      setNotice({
        message: errorMessage(caught, "Gagal memuat posting lainnya."),
        needsLogin: false,
      });
    } finally {
      setLoadingMore(false);
    }
  };

  const toggleSave = (id: string) => {
    setSavedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(
          SAVED_STORAGE_KEY,
          JSON.stringify(Array.from(next)),
        );
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleToggleLike = async (post: FeedPost) => {
    if (status !== "authenticated") {
      promptLogin("Masuk untuk menyukai postingan.");
      return;
    }
    if (likingIds.has(post.id)) return;
    setLikingIds((previous) => new Set(previous).add(post.id));
    try {
      const result = await toggleLike(post.id);
      patchPost(post.id, (current) => ({
        ...current,
        metrics: { ...current.metrics, likesCount: result.likesCount },
        userContext: { ...current.userContext, isLiked: result.isLiked },
      }));
    } catch (caught) {
      if (isAuthError(caught))
        promptLogin("Sesi Anda berakhir. Masuk lagi untuk menyukai postingan.");
      else setNotice({ message: errorMessage(caught), needsLogin: false });
    } finally {
      setLikingIds((previous) => {
        const next = new Set(previous);
        next.delete(post.id);
        return next;
      });
    }
  };

  const handleOpenModal = (post: FeedPost, focusComment = false) => {
    setModalPostId(post.id);
    setActiveProductId(null);
    setComments([]);
    setCommentsCursor(null);
    setCommentsHasMore(false);
    setCommentsError("");
    setCommentsLoading(true);
    setNewCommentText("");
    setNotice(null);
    if (focusComment) {
      setTimeout(() => commentInputRef.current?.focus(), 150);
    }
  };

  const handleCloseModal = () => {
    setModalPostId(null);
    setActiveProductId(null);
    setNotice(null);
  };

  const loadMoreComments = async () => {
    if (!modalPostId || !commentsCursor || loadingMoreComments) return;
    setLoadingMoreComments(true);
    try {
      const page = await fetchComments(modalPostId, { cursor: commentsCursor });
      setComments((previous) => {
        const seen = new Set(previous.map((comment) => comment.id));
        return [
          ...previous,
          ...page.data.filter((comment) => !seen.has(comment.id)),
        ];
      });
      setCommentsCursor(page.nextCursor);
      setCommentsHasMore(page.hasMore);
    } catch (caught) {
      setNotice({
        message: errorMessage(caught, "Gagal memuat komentar lainnya."),
        needsLogin: false,
      });
    } finally {
      setLoadingMoreComments(false);
    }
  };

  const handleAddComment = async () => {
    if (!modalPost) return;
    const content = newCommentText.trim();
    if (!content || posting) return;
    if (status !== "authenticated") {
      promptLogin("Masuk untuk menulis komentar.");
      return;
    }
    setPosting(true);
    try {
      const result = await createComment(modalPost.id, content);
      setComments((previous) => [result.comment, ...previous]);
      patchPost(modalPost.id, (current) => ({
        ...current,
        metrics: { ...current.metrics, commentsCount: result.commentsCount },
      }));
      setNewCommentText("");
    } catch (caught) {
      if (isAuthError(caught))
        promptLogin("Sesi Anda berakhir. Masuk lagi untuk menulis komentar.");
      else setNotice({ message: errorMessage(caught), needsLogin: false });
    } finally {
      setPosting(false);
    }
  };

  const handleDeleteComment = async (comment: CommentItem) => {
    if (!modalPost || deletingId) return;
    setDeletingId(comment.id);
    try {
      const result = await deleteComment(modalPost.id, comment.id);
      setComments((previous) => withoutComment(previous, comment.id));
      patchPost(modalPost.id, (current) => ({
        ...current,
        metrics: { ...current.metrics, commentsCount: result.commentsCount },
      }));
    } catch (caught) {
      if (isAuthError(caught))
        promptLogin("Sesi Anda berakhir. Masuk lagi untuk menghapus komentar.");
      else setNotice({ message: errorMessage(caught), needsLogin: false });
    } finally {
      setDeletingId(null);
    }
  };

  const ownName = user?.displayName || user?.username || "Kamu";

  return (
    <div className="feed-page-body flex-1 flex flex-col">
      <main className="product-page flex-1">
        <div className="product-page-heading">
          <div className="feed-header-badge">
            <span className="feed-badge-pulse" aria-hidden="true" />
            <span>Komunitas &amp; Tren Terkini</span>
          </div>
          <h1>Explore Community Feed</h1>
          <p className="feed-page-subtitle">
            Temukan inspirasi produk pilihan, koleksi kurasi, dan interaksi
            langsung dengan kreator di SocMark.
          </p>
        </div>

        {/* Feed tabs (the backend feed supports For You / Following) */}
        <div className="feed-filter-bar" role="tablist" aria-label="Jenis feed">
          {FEED_TABS.map((tab) => (
            <button
              key={tab.id}
              className={`feed-filter-pill ${feedType === tab.id ? "active" : ""}`}
              onClick={() => selectFeedType(tab.id)}
              role="tab"
              aria-selected={feedType === tab.id}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {!modalPost && notice && (
          <NoticeBar notice={notice} onClose={() => setNotice(null)} />
        )}

        {/* Masonry / Grid */}
        <section
          id="product-container"
          className="product-container"
          aria-live="polite"
        >
          {loading && <p className="product-state">Memuat posting…</p>}
          {!loading && error && (
            <p className="product-state product-error">
              {error}{" "}
              <button type="button" className="btn-explore" onClick={retryLoad}>
                Coba lagi
              </button>
            </p>
          )}
          {!loading && !error && followingNeedsLogin && (
            <p className="product-state">
              Masuk untuk melihat posting dari kreator yang Anda ikuti.
            </p>
          )}
          {!loading && !error && !followingNeedsLogin && posts.length === 0 && (
            <p className="product-state">
              {feedType === "following"
                ? "Belum ada posting dari kreator yang Anda ikuti."
                : "Belum ada posting."}
            </p>
          )}

          {!loading &&
            !error &&
            posts.map((post) => {
              const isLiked = post.userContext.isLiked;
              const isSaved = savedIds.has(post.id);
              const name = authorName(post.author);

              return (
                <article
                  key={post.id}
                  className="product-card"
                  tabIndex={0}
                  role="button"
                  onClick={() => handleOpenModal(post)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      handleOpenModal(post);
                    }
                  }}
                >
                  <div className="product-visual">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      className="product-image"
                      src={postImage(post)}
                      alt={post.caption || `Postingan ${name}`}
                      loading="lazy"
                    />

                    {/* Tagged-products pill top-left */}
                    {post.taggedProducts.length > 0 && (
                      <span className="product-category-pill">
                        {post.taggedProducts.length} produk
                      </span>
                    )}

                    {/* Save button top-right */}
                    <button
                      type="button"
                      className={`product-save-btn ${isSaved ? "saved" : ""}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSave(post.id);
                      }}
                      aria-label={isSaved ? "Hapus simpanan" : "Simpan posting"}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill={isSaved ? "currentColor" : "none"}
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                      </svg>
                    </button>
                  </div>

                  {/* Card footer: poster info + actions */}
                  <div className="post-card-footer">
                    <div className="post-poster-row">
                      <Avatar
                        className="post-avatar"
                        avatarUrl={post.author.avatarUrl}
                        label={name}
                      />
                      <div className="post-poster-info">
                        <span className="post-poster-name">{name}</span>
                        <span className="post-poster-meta">
                          @{post.author.username}
                        </span>
                      </div>
                    </div>
                    <p className="post-card-title">{post.caption}</p>
                    <div className="post-card-actions">
                      <button
                        type="button"
                        className={`post-action-btn like-btn ${isLiked ? "active" : ""}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleLike(post);
                        }}
                        disabled={likingIds.has(post.id)}
                        aria-label="Suka"
                        aria-pressed={isLiked}
                      >
                        <svg
                          viewBox="0 0 24 24"
                          width="16"
                          height="16"
                          fill={isLiked ? "currentColor" : "none"}
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                        </svg>
                        <span className="like-count">
                          {post.metrics.likesCount}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="post-action-btn comment-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenModal(post, true);
                        }}
                        aria-label="Komentar"
                      >
                        <svg
                          viewBox="0 0 24 24"
                          width="16"
                          height="16"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                        </svg>
                        <span>{post.metrics.commentsCount}</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
        </section>

        {!loading && !error && hasMore && (
          <div
            style={{
              display: "flex",
              justifyContent: "center",
              margin: "1.5rem 0",
            }}
          >
            <button
              type="button"
              className="btn-explore"
              onClick={loadMorePosts}
              disabled={loadingMore}
            >
              {loadingMore ? "Memuat…" : "Muat lebih banyak"}
            </button>
          </div>
        )}
      </main>

      {/* Post Detail Modal */}
      {modalPost && (
        <div
          className="product-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Detail posting"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleCloseModal();
          }}
        >
          <div className="product-modal-card">
            <button
              type="button"
              className="product-modal-close"
              onClick={handleCloseModal}
              aria-label="Tutup detail posting"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>

            <div className="product-modal-inner">
              {/* Gallery Side: post image with tappable product pins */}
              <div className="modal-gallery">
                <div
                  style={{
                    position: "relative",
                    display: "inline-block",
                    maxWidth: "100%",
                  }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    className="modal-main-img"
                    src={postImage(modalPost)}
                    alt={
                      modalPost.caption ||
                      `Postingan ${authorName(modalPost.author)}`
                    }
                  />
                  <ProductPins
                    products={modalPost.taggedProducts}
                    activeProductId={activeProductId}
                    onSelect={setActiveProductId}
                  />
                </div>
              </div>

              {/* Info / Comment Side */}
              <div className="modal-info">
                {notice && (
                  <NoticeBar notice={notice} onClose={() => setNotice(null)} />
                )}

                {/* Poster */}
                <div className="modal-poster-row">
                  <Avatar
                    className="modal-poster-avatar"
                    avatarUrl={modalPost.author.avatarUrl}
                    label={authorName(modalPost.author)}
                  />
                  <div>
                    <p className="modal-poster-name">
                      {authorName(modalPost.author)}
                    </p>
                    <p className="modal-poster-meta">
                      @{modalPost.author.username}
                    </p>
                  </div>
                  <div className="modal-meta-right">
                    <button
                      type="button"
                      className={`modal-save-btn ${savedIds.has(modalPost.id) ? "saved" : ""}`}
                      onClick={() => toggleSave(modalPost.id)}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill={
                          savedIds.has(modalPost.id) ? "currentColor" : "none"
                        }
                        stroke="currentColor"
                        strokeWidth="2"
                        width="15"
                        height="15"
                      >
                        <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                      </svg>
                      {savedIds.has(modalPost.id) ? "Tersimpan" : "Simpan"}
                    </button>
                  </div>
                </div>

                {modalPost.caption && (
                  <h2 className="modal-title">{modalPost.caption}</h2>
                )}

                {/* Product pins: quick-view + zero-click add-to-cart */}
                <ProductQuickView
                  key={modalPost.id}
                  postId={modalPost.id}
                  products={modalPost.taggedProducts}
                  activeProductId={activeProductId}
                  onSelect={setActiveProductId}
                  onRequireLogin={() =>
                    promptLogin("Masuk untuk menambahkan produk ke keranjang.")
                  }
                />

                {/* Like row */}
                <div className="modal-like-row">
                  <button
                    type="button"
                    className={`modal-like-btn ${modalPost.userContext.isLiked ? "active" : ""}`}
                    onClick={() => handleToggleLike(modalPost)}
                    disabled={likingIds.has(modalPost.id)}
                    aria-pressed={modalPost.userContext.isLiked}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      width="18"
                      height="18"
                      fill={
                        modalPost.userContext.isLiked ? "currentColor" : "none"
                      }
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                    </svg>
                    <span className="modal-like-count">
                      {modalPost.metrics.likesCount} suka
                    </span>
                  </button>
                  <span className="modal-comment-stat">
                    <svg
                      viewBox="0 0 24 24"
                      width="16"
                      height="16"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                    </svg>
                    {modalPost.metrics.commentsCount} komentar
                  </span>
                </div>

                {/* Comments List */}
                <div className="modal-comments-section">
                  <p className="modal-comments-label">Komentar</p>
                  <div className="modal-comments-list">
                    {commentsLoading && (
                      <p className="modal-comment-text">Memuat komentar…</p>
                    )}
                    {!commentsLoading && commentsError && (
                      <p
                        className="modal-comment-text"
                        role="alert"
                        style={{ color: "#b91c1c" }}
                      >
                        {commentsError}
                      </p>
                    )}
                    {!commentsLoading &&
                      !commentsError &&
                      comments.length === 0 && (
                        <p className="modal-comment-text">
                          Belum ada komentar. Jadilah yang pertama!
                        </p>
                      )}
                    {!commentsLoading &&
                      comments.map((comment) => (
                        <CommentRow
                          key={comment.id}
                          comment={comment}
                          deletingId={deletingId}
                          onDelete={handleDeleteComment}
                        />
                      ))}
                    {!commentsLoading && commentsHasMore && (
                      <button
                        type="button"
                        onClick={loadMoreComments}
                        disabled={loadingMoreComments}
                        style={{
                          alignSelf: "flex-start",
                          border: 0,
                          background: "transparent",
                          padding: 0,
                          fontSize: "12px",
                          fontWeight: 600,
                          color: "#2563eb",
                          cursor: "pointer",
                        }}
                      >
                        {loadingMoreComments
                          ? "Memuat…"
                          : "Muat komentar lainnya"}
                      </button>
                    )}
                  </div>

                  {/* Input comment */}
                  <div className="modal-comment-input-row">
                    <Avatar
                      className="modal-comment-avatar"
                      avatarUrl={user?.avatarUrl}
                      label={ownName}
                    />
                    <div className="modal-comment-input-wrap">
                      <input
                        ref={commentInputRef}
                        type="text"
                        className="modal-comment-input"
                        placeholder={
                          status === "authenticated"
                            ? "Tulis komentar…"
                            : "Masuk untuk menulis komentar…"
                        }
                        maxLength={280}
                        value={newCommentText}
                        onChange={(e) => setNewCommentText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleAddComment();
                        }}
                        aria-label="Tulis komentar"
                      />
                      <button
                        type="button"
                        className="modal-comment-send"
                        onClick={handleAddComment}
                        disabled={posting}
                        aria-label="Kirim komentar"
                      >
                        <svg
                          viewBox="0 0 24 24"
                          width="16"
                          height="16"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <line x1="22" y1="2" x2="11" y2="13" />
                          <polygon points="22 2 15 22 11 13 2 9 22 2" />
                        </svg>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <Footer />
    </div>
  );
}
