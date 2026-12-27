"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import Footer from "../../components/Footer";
import {
  Avatar,
  NoticeBar,
  ProductPins,
  ProductQuickView,
  SafeMediaImage,
  type Notice,
} from "../../components/FeedShared";
import { useAuth } from "../../context/AuthContext";
import { followUser, unfollowUser } from "../../lib/api";
import {
  FALLBACK_IMAGE,
  authorName,
  createComment,
  deleteComment,
  errorMessage,
  fetchComments,
  fetchPostById,
  formatPrice,
  formatTimeAgo,
  isAuthError,
  postImage,
  toggleLike,
  type CommentItem,
  type FeedPost,
} from "../../lib/feedApi";
import "./post-detail.css";

const SAVED_STORAGE_KEY = "socmark_saved";

function roleLabel(roles: string[]): {
  text: string;
  tone: "merchant" | "creator" | "member";
} {
  if (roles.includes("MERCHANT")) return { text: "Merchant", tone: "merchant" };
  if (roles.includes("CONTENT_CREATOR"))
    return { text: "Creator", tone: "creator" };
  return { text: "Member", tone: "member" };
}

function withoutComment(list: CommentItem[], commentId: string): CommentItem[] {
  return list
    .filter((item) => item.id !== commentId)
    .map((item) => ({
      ...item,
      replies: (item.replies ?? []).filter((reply) => reply.id !== commentId),
    }));
}

function ProductThumb({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className: string;
}) {
  const [failed, setFailed] = useState(false);
  const resolved =
    !failed && src && !src.includes("storage.socmark.id")
      ? src
      : FALLBACK_IMAGE;
  return (
    <img
      src={resolved}
      alt={alt}
      className={className}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

function CaptionWithHashtags({ caption }: { caption: string }) {
  const tokens = caption.split(/(#[\p{L}\p{N}_]+)/gu);
  return (
    <>
      {tokens.map((token, idx) => {
        if (/^#[\p{L}\p{N}_]+$/u.test(token)) {
          return (
            <Link
              key={`${token}-${idx}`}
              href={`/discover?q=${encodeURIComponent(token.slice(1))}`}
              className="pd-hashtag-link"
            >
              {token}
            </Link>
          );
        }
        return <span key={idx}>{token}</span>;
      })}
    </>
  );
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
    <div className="pd-comment-row">
      <Avatar
        className="pd-comment-avatar"
        avatarUrl={comment.author.avatarUrl}
        label={authorName(comment.author)}
      />
      <div className="pd-comment-body">
        <div className="pd-comment-meta">
          <Link
            href={`/profile?username=${encodeURIComponent(comment.author.username)}`}
            className="pd-comment-author"
          >
            {authorName(comment.author)}
          </Link>
          <span className="pd-comment-ago">
            {formatTimeAgo(comment.createdAt)}
          </span>
        </div>
        <p className="pd-comment-text">{comment.content}</p>
        {comment.isAuthor && (
          <button
            type="button"
            className="pd-comment-del"
            onClick={() => onDelete(comment)}
            disabled={deleting}
          >
            {deleting ? "Menghapus..." : "Hapus"}
          </button>
        )}
        {replies.length > 0 && (
          <div className="pd-comment-replies">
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

function PostDetailContent({ postId }: { postId: string }) {
  const router = useRouter();
  const { status, user } = useAuth();

  const [post, setPost] = useState<FeedPost | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadNonce, setReloadNonce] = useState(0);

  const [pinsVisible, setPinsVisible] = useState(true);
  const [activeProductId, setActiveProductId] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [liking, setLiking] = useState(false);
  const [followingBusy, setFollowingBusy] = useState(false);
  const [justShared, setJustShared] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(true);
  const [commentsCursor, setCommentsCursor] = useState<string | null>(null);
  const [commentsHasMore, setCommentsHasMore] = useState(false);
  const [loadingMoreComments, setLoadingMoreComments] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [postingComment, setPostingComment] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(
    null,
  );
  const commentInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!postId) return;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      try {
        const raw = localStorage.getItem(SAVED_STORAGE_KEY);
        if (raw) {
          const list = (JSON.parse(raw) as unknown[]).map(String);
          setSaved(list.includes(postId));
        }
      } catch {
        setSaved(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [postId]);

  useEffect(() => {
    if (!postId || status === "loading") return;
    let cancelled = false;
    (async () => {
      try {
        const [postData, commentPage] = await Promise.all([
          fetchPostById(postId),
          fetchComments(postId, { limit: 15 }),
        ]);
        if (cancelled) return;
        setPost(postData);
        setComments(commentPage.data);
        setCommentsCursor(commentPage.nextCursor);
        setCommentsHasMore(commentPage.hasMore);
        setError("");
      } catch (caught) {
        if (cancelled) return;
        setPost(null);
        setError(errorMessage(caught, "Postingan tidak ditemukan."));
      } finally {
        if (!cancelled) {
          setLoading(false);
          setCommentsLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [postId, status, reloadNonce]);

  const loginNextHref = `/login?next=${encodeURIComponent(`/posts/${postId}`)}`;

  const handleToggleSave = () => {
    if (!post) return;
    try {
      const raw = localStorage.getItem(SAVED_STORAGE_KEY);
      const set = new Set<string>(
        raw ? (JSON.parse(raw) as unknown[]).map(String) : [],
      );
      if (set.has(post.id)) set.delete(post.id);
      else set.add(post.id);
      localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify(Array.from(set)));
      setSaved(set.has(post.id));
    } catch {
      setSaved((prev) => !prev);
    }
  };

  const handleToggleLike = async () => {
    if (!post || liking) return;
    if (status !== "authenticated") {
      setNotice({ message: "Masuk untuk menyukai postingan.", needsLogin: true });
      return;
    }
    setLiking(true);
    try {
      const res = await toggleLike(post.id);
      setPost((prev) =>
        prev
          ? {
              ...prev,
              metrics: { ...prev.metrics, likesCount: res.likesCount },
              userContext: { ...prev.userContext, isLiked: res.isLiked },
            }
          : prev,
      );
    } catch (caught) {
      if (isAuthError(caught)) {
        setNotice({
          message: "Sesi Anda berakhir. Masuk lagi untuk menyukai postingan.",
          needsLogin: true,
        });
      } else {
        setNotice({ message: errorMessage(caught), needsLogin: false });
      }
    } finally {
      setLiking(false);
    }
  };

  const handleToggleFollow = async () => {
    if (!post || followingBusy) return;
    if (status !== "authenticated") {
      setNotice({ message: "Masuk untuk mengikuti pengguna.", needsLogin: true });
      return;
    }
    setFollowingBusy(true);
    try {
      const res = post.userContext.isFollowing
        ? await unfollowUser(post.author.userId)
        : await followUser(post.author.userId);
      setPost((prev) =>
        prev
          ? {
              ...prev,
              userContext: { ...prev.userContext, isFollowing: res.isFollowing },
            }
          : prev,
      );
    } catch (caught) {
      if (isAuthError(caught)) {
        setNotice({
          message: "Sesi Anda berakhir. Masuk lagi untuk mengikuti pengguna.",
          needsLogin: true,
        });
      } else {
        setNotice({ message: errorMessage(caught), needsLogin: false });
      }
    } finally {
      setFollowingBusy(false);
    }
  };

  const handleShare = async () => {
    if (!post) return;
    const shareUrl = `${window.location.origin}/posts/${encodeURIComponent(post.id)}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      }
      setJustShared(true);
      window.setTimeout(() => setJustShared(false), 2000);
    } catch {
      setNotice({ message: "Gagal menyalin tautan postingan.", needsLogin: false });
    }
  };

  const handleLoadMoreComments = async () => {
    if (!post || !commentsCursor || loadingMoreComments) return;
    setLoadingMoreComments(true);
    try {
      const page = await fetchComments(post.id, {
        cursor: commentsCursor,
        limit: 15,
      });
      setComments((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        return [...prev, ...page.data.filter((item) => !seen.has(item.id))];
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

  const handleSubmitComment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!post || postingComment) return;
    const content = commentText.trim();
    if (!content) return;
    if (status !== "authenticated") {
      setNotice({ message: "Masuk untuk menulis komentar.", needsLogin: true });
      return;
    }
    setPostingComment(true);
    try {
      const res = await createComment(post.id, content);
      setComments((prev) => [res.comment, ...prev]);
      setCommentText("");
      setPost((prev) =>
        prev
          ? {
              ...prev,
              metrics: { ...prev.metrics, commentsCount: res.commentsCount },
            }
          : prev,
      );
    } catch (caught) {
      if (isAuthError(caught)) {
        setNotice({
          message: "Sesi Anda berakhir. Masuk lagi untuk berkomentar.",
          needsLogin: true,
        });
      } else {
        setNotice({ message: errorMessage(caught), needsLogin: false });
      }
    } finally {
      setPostingComment(false);
    }
  };

  const handleDeleteComment = async (comment: CommentItem) => {
    if (!post || deletingCommentId) return;
    setDeletingCommentId(comment.id);
    try {
      const res = await deleteComment(post.id, comment.id);
      setComments((prev) => withoutComment(prev, comment.id));
      setPost((prev) =>
        prev
          ? {
              ...prev,
              metrics: { ...prev.metrics, commentsCount: res.commentsCount },
            }
          : prev,
      );
    } catch (caught) {
      if (isAuthError(caught)) {
        setNotice({
          message: "Sesi Anda berakhir. Masuk lagi untuk menghapus komentar.",
          needsLogin: true,
        });
      } else {
        setNotice({ message: errorMessage(caught), needsLogin: false });
      }
    } finally {
      setDeletingCommentId(null);
    }
  };

  const hasVisual = Boolean(
    post &&
      (post.mediaUrl?.trim() ||
        post.thumbnailUrl?.trim() ||
        post.taggedProducts.length > 0),
  );
  const displayName = post ? authorName(post.author) : "";
  const badge = post ? roleLabel(post.author.roles) : null;
  const isOwnPost = Boolean(post && user?.id && user.id === post.author.userId);
  const timeAgo = post?.createdAt ? formatTimeAgo(post.createdAt) : "";

  return (
    <div className="pd-shell">
      <main className="pd-main">
        {notice && (
          <NoticeBar
            notice={notice}
            onClose={() => setNotice(null)}
            floating
            loginHref={loginNextHref}
          />
        )}

        <div className="pd-top-nav">
          <button
            type="button"
            className="pd-back-btn"
            onClick={() => {
              if (window.history.length > 1) router.back();
              else router.push("/discover");
            }}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M19 12H5M12 19l-7-7 7-7" />
            </svg>
            <span>Kembali</span>
          </button>

          <div className="pd-top-links">
            <Link href="/discover" className="pd-back-btn">
              Explore
            </Link>
            <Link href="/feed" className="pd-back-btn">
              Feed
            </Link>
          </div>
        </div>

        {loading && (
          <div className="pd-state-card">
            <p className="pd-comment-note">Memuat detail postingan...</p>
          </div>
        )}

        {!loading && (error || !post) && (
          <div className="pd-state-card" role="alert">
            <h1>Postingan tidak ditemukan</h1>
            <p className="pd-comment-note">
              {error || "Postingan mungkin sudah dihapus atau tautan tidak valid."}
            </p>
            <div className="pd-top-links">
              <button
                type="button"
                className="pd-back-btn"
                onClick={() => {
                  setLoading(true);
                  setError("");
                  setReloadNonce((n) => n + 1);
                }}
              >
                Coba Lagi
              </button>
              <Link href="/discover" className="pd-back-btn">
                Kembali ke Explore
              </Link>
            </div>
          </div>
        )}

        {!loading && post && badge && (
          <article className={`pd-card ${hasVisual ? "" : "text-only"}`}>
            {hasVisual && (
              <div className="pd-media-col">
                <SafeMediaImage
                  className="pd-media-img"
                  src={postImage(post)}
                  fallbackSrc={
                    post.taggedProducts[0]?.product.thumbnail || undefined
                  }
                  alt={post.caption || `Postingan ${displayName}`}
                  fallbackLabel={
                    post.taggedProducts[0]?.product.name ||
                    post.caption ||
                    displayName
                  }
                  loading="eager"
                />

                {pinsVisible && post.taggedProducts.length > 0 && (
                  <ProductPins
                    products={post.taggedProducts}
                    activeProductId={activeProductId}
                    onSelect={(productId) =>
                      setActiveProductId((prev) =>
                        prev === productId ? null : productId,
                      )
                    }
                  />
                )}

                {post.taggedProducts.length > 0 && (
                  <button
                    type="button"
                    className={`pd-bag-toggle ${pinsVisible ? "active" : ""}`}
                    onClick={() => setPinsVisible((prev) => !prev)}
                    aria-pressed={pinsVisible}
                  >
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                      <line x1="3" y1="6" x2="21" y2="6" />
                      <path d="M16 10a4 4 0 0 1-8 0" />
                    </svg>
                    <span>{post.taggedProducts.length} Produk</span>
                  </button>
                )}
              </div>
            )}

            <div className="pd-info-col">
              <header className="pd-author-bar">
                <Link
                  href={`/profile?username=${encodeURIComponent(post.author.username)}`}
                  className="pd-author-link"
                >
                  <Avatar
                    className="pd-avatar"
                    avatarUrl={post.author.avatarUrl}
                    label={displayName}
                  />
                  <span className="pd-author-meta">
                    <span className="pd-author-top">
                      <span className="pd-author-name">{displayName}</span>
                      <span className={`pd-role-pill ${badge.tone}`}>
                        {badge.text}
                      </span>
                    </span>
                    <span className="pd-author-sub">
                      <span>@{post.author.username}</span>
                      {timeAgo && <span>{timeAgo}</span>}
                    </span>
                  </span>
                </Link>

                {!isOwnPost && (
                  <button
                    type="button"
                    className={`pd-follow-btn ${post.userContext.isFollowing ? "following" : ""}`}
                    onClick={() => void handleToggleFollow()}
                    disabled={followingBusy}
                  >
                    {followingBusy
                      ? "..."
                      : post.userContext.isFollowing
                        ? "Mengikuti"
                        : "Ikuti"}
                  </button>
                )}
              </header>

              <div className="pd-body">
                {post.caption && (
                  <p className="pd-caption">
                    <CaptionWithHashtags caption={post.caption} />
                  </p>
                )}

                {post.taggedProducts.length > 0 && (
                  <section
                    className="pd-shop-box"
                    aria-label="Produk di postingan ini"
                  >
                    <div className="pd-shop-head">
                      <span>Belanja Produk di Postingan</span>
                      <span>{post.taggedProducts.length} item</span>
                    </div>
                    <div className="pd-shop-list">
                      {post.taggedProducts.map((tag) => {
                        const active = tag.product.id === activeProductId;
                        return (
                          <div
                            key={tag.tagId}
                            className={`pd-shop-row ${active ? "active" : ""}`}
                          >
                            <ProductThumb
                              src={tag.product.thumbnail}
                              alt={tag.product.name}
                              className="pd-shop-thumb"
                            />
                            <div className="pd-shop-meta">
                              <span className="pd-shop-name">
                                {tag.product.name}
                              </span>
                              <span className="pd-shop-store">
                                {tag.product.storeName}
                              </span>
                              <span className="pd-shop-price">
                                {formatPrice(tag.product.basePrice)}
                              </span>
                            </div>
                            <div className="pd-shop-actions">
                              <button
                                type="button"
                                className="pd-buy-btn"
                                onClick={() =>
                                  setActiveProductId((prev) =>
                                    prev === tag.product.id
                                      ? null
                                      : tag.product.id,
                                  )
                                }
                              >
                                {active ? "Tutup" : "Beli Cepat"}
                              </button>
                              <Link
                                href={`/products/${encodeURIComponent(tag.product.id)}`}
                                className="pd-detail-link"
                              >
                                Detail
                              </Link>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {activeProductId && (
                      <ProductQuickView
                        key={`${post.id}-${activeProductId}`}
                        postId={post.id}
                        products={post.taggedProducts}
                        activeProductId={activeProductId}
                        onSelect={setActiveProductId}
                        onRequireLogin={() =>
                          setNotice({
                            message:
                              "Masuk terlebih dahulu untuk menambahkan produk ke keranjang.",
                            needsLogin: true,
                          })
                        }
                        showHeading={false}
                        showProductList={false}
                      />
                    )}
                  </section>
                )}
              </div>

              <div className="pd-actions-bar">
                <div className="pd-actions-left">
                  <button
                    type="button"
                    className={`pd-action-btn ${post.userContext.isLiked ? "liked" : ""}`}
                    onClick={() => void handleToggleLike()}
                    disabled={liking}
                    aria-label={
                      post.userContext.isLiked
                        ? "Batalkan suka"
                        : "Sukai postingan"
                    }
                    aria-pressed={post.userContext.isLiked}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      width="21"
                      height="21"
                      fill={post.userContext.isLiked ? "currentColor" : "none"}
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                    </svg>
                    <span>{post.metrics.likesCount}</span>
                  </button>

                  <button
                    type="button"
                    className="pd-action-btn"
                    onClick={() => commentInputRef.current?.focus()}
                    aria-label="Fokus kolom komentar"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      width="21"
                      height="21"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                    </svg>
                    <span>{post.metrics.commentsCount}</span>
                  </button>

                  <button
                    type="button"
                    className="pd-action-btn"
                    onClick={() => void handleShare()}
                    aria-label="Salin tautan postingan"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      width="20"
                      height="20"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <line x1="22" y1="2" x2="11" y2="13" />
                      <polygon points="22 2 15 22 11 13 2 9 22 2" />
                    </svg>
                    {justShared && <span className="pd-share-ok">Disalin</span>}
                  </button>
                </div>

                <button
                  type="button"
                  className={`pd-action-btn ${saved ? "saved" : ""}`}
                  onClick={handleToggleSave}
                  aria-label={saved ? "Hapus simpanan" : "Simpan postingan"}
                  aria-pressed={saved}
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="21"
                    height="21"
                    fill={saved ? "currentColor" : "none"}
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                  </svg>
                </button>
              </div>

              <section className="pd-comments-wrap" aria-label="Komentar postingan">
                <h2 className="pd-comments-heading">
                  Komentar ({post.metrics.commentsCount})
                </h2>

                <div className="pd-comments-list">
                  {commentsLoading && (
                    <p className="pd-comment-note">Memuat komentar...</p>
                  )}
                  {!commentsLoading && comments.length === 0 && (
                    <p className="pd-comment-note">
                      Belum ada komentar. Jadilah yang pertama berkomentar!
                    </p>
                  )}
                  {!commentsLoading &&
                    comments.map((comment) => (
                      <CommentRow
                        key={comment.id}
                        comment={comment}
                        deletingId={deletingCommentId}
                        onDelete={handleDeleteComment}
                      />
                    ))}
                  {!commentsLoading && commentsHasMore && (
                    <button
                      type="button"
                      className="pd-back-btn"
                      onClick={() => void handleLoadMoreComments()}
                      disabled={loadingMoreComments}
                    >
                      {loadingMoreComments
                        ? "Memuat..."
                        : "Muat komentar lainnya"}
                    </button>
                  )}
                </div>

                <form className="pd-comment-form" onSubmit={handleSubmitComment}>
                  <input
                    ref={commentInputRef}
                    type="text"
                    className="pd-comment-input"
                    placeholder={
                      status === "authenticated"
                        ? "Tulis komentar..."
                        : "Masuk untuk menulis komentar..."
                    }
                    maxLength={280}
                    value={commentText}
                    onChange={(event) => setCommentText(event.target.value)}
                    aria-label="Tulis komentar"
                  />
                  <button
                    type="submit"
                    className="pd-comment-send"
                    disabled={postingComment || commentText.trim().length === 0}
                  >
                    {postingComment ? "..." : "Kirim"}
                  </button>
                </form>
              </section>
            </div>
          </article>
        )}
      </main>
      <Footer />
    </div>
  );
}

function PostDetailRoute() {
  const params = useParams<{ id: string }>();
  const postId = typeof params?.id === "string" ? params.id : "";
  return <PostDetailContent key={postId} postId={postId} />;
}

export default function PostDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="pd-shell">
          <main className="pd-main" aria-busy="true">
            <div className="pd-state-card">
              <p className="pd-comment-note">Memuat detail postingan...</p>
            </div>
          </main>
          <Footer />
        </div>
      }
    >
      <PostDetailRoute />
    </Suspense>
  );
}
