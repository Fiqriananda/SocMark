"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
} from "react";
import Footer from "./Footer";
import {
  Avatar,
  NoticeBar,
  ProductPins,
  ProductQuickView,
  SafeMediaImage,
  type Notice,
} from "./FeedShared";
import { useAuth } from "../context/AuthContext";
import { followUser, unfollowUser } from "../lib/api";
import {
  FALLBACK_IMAGE,
  authorName,
  createComment,
  createPost,
  deleteComment,
  errorMessage,
  fetchComments,
  fetchFeed,
  formatPrice,
  formatTimeAgo,
  isAuthError,
  postImage,
  searchCatalogProducts,
  toggleLike,
  type CatalogProductSummary,
  type CommentItem,
  type FeedPost,
  type FeedType,
} from "../lib/feedApi";
import "./feed-instagram.css";

const FEED_PAGE_SIZE = 8;
const SAVED_STORAGE_KEY = "socmark_saved";

const FEED_TABS: { id: FeedType; label: string }[] = [
  { id: "for_you", label: "Untuk Kamu" },
  { id: "following", label: "Mengikuti" },
];

const DEFAULT_PIN_COORDS: { x: number; y: number }[] = [
  { x: 32, y: 62 },
  { x: 68, y: 56 },
  { x: 50, y: 36 },
];

interface DraftTaggedProduct {
  product: CatalogProductSummary;
  x: number;
  y: number;
}

function withoutComment(list: CommentItem[], commentId: string): CommentItem[] {
  return list
    .filter((comment) => comment.id !== commentId)
    .map((comment) => ({
      ...comment,
      replies: (comment.replies ?? []).filter((reply) => reply.id !== commentId),
    }));
}

function roleLabel(roles: string[]): { text: string; tone: "merchant" | "creator" | "member" } {
  if (roles.includes("MERCHANT")) return { text: "Merchant", tone: "merchant" };
  if (roles.includes("CONTENT_CREATOR")) return { text: "Creator", tone: "creator" };
  return { text: "Member", tone: "member" };
}

function isValidMediaSource(value: string): boolean {
  const trimmed = value.trim();
  return (
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("/")
  );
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
  const resolved = !failed && src && !src.includes("storage.socmark.id") ? src : FALLBACK_IMAGE;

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
      {tokens.map((token, index) => {
        if (/^#[\p{L}\p{N}_]+$/u.test(token)) {
          const query = token.slice(1);
          return (
            <Link
              key={`${token}-${index}`}
              href={`/discover?q=${encodeURIComponent(query)}`}
              className="ig-hashtag-link"
            >
              {token}
            </Link>
          );
        }
        return <span key={index}>{token}</span>;
      })}
    </>
  );
}

function InlineCommentRow({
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
    <div className="ig-comment-row">
      <Avatar
        className="ig-comment-avatar"
        avatarUrl={comment.author.avatarUrl}
        label={authorName(comment.author)}
      />
      <div className="ig-comment-body">
        <div className="ig-comment-head">
          <Link
            href={`/profile?username=${encodeURIComponent(comment.author.username)}`}
            className="ig-comment-author"
          >
            {authorName(comment.author)}
          </Link>
          <span className="ig-comment-ago">{formatTimeAgo(comment.createdAt)}</span>
        </div>
        <p className="ig-comment-content">{comment.content}</p>
        {comment.isAuthor && (
          <button
            type="button"
            className="ig-comment-delete"
            onClick={() => onDelete(comment)}
            disabled={deleting}
          >
            {deleting ? "Menghapus..." : "Hapus"}
          </button>
        )}
        {replies.length > 0 && (
          <div className="ig-comment-replies">
            {replies.map((reply) => (
              <InlineCommentRow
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

function PostComposerCard({
  expanded,
  onExpandedChange,
  onPublished,
  openPickerOnExpand,
  onConsumeOpenPicker,
}: {
  expanded: boolean;
  onExpandedChange: (open: boolean) => void;
  onPublished: () => void;
  openPickerOnExpand: boolean;
  onConsumeOpenPicker: () => void;
}) {
  const { status, user, activeRole } = useAuth();
  const canTagProducts = activeRole === "merchant" || activeRole === "creator";
  const [caption, setCaption] = useState("");
  const [mediaUrl, setMediaUrl] = useState("");
  const [showProductPicker, setShowProductPicker] = useState(false);
  const [productQuery, setProductQuery] = useState("");
  const [catalogResults, setCatalogResults] = useState<CatalogProductSummary[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [selectedTags, setSelectedTags] = useState<DraftTaggedProduct[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [submitSuccess, setSubmitSuccess] = useState("");

  useEffect(() => {
    if (!canTagProducts || status !== "authenticated") return;
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const promoteId = params.get("promoteProduct")?.trim();
    if (!promoteId) return;

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"}/api/v1/products/${encodeURIComponent(promoteId)}`,
        );
        if (!res.ok || cancelled) return;
        const prod = (await res.json()) as {
          id: string;
          title?: string;
          name?: string;
          basePrice?: number | string;
          thumbnail?: string | null;
          images?: Array<{ imageUrl?: string }>;
          shop?: { shopName?: string } | null;
        };
        if (cancelled || !prod?.id) return;
        onExpandedChange(true);
        setShowProductPicker(true);
        setSelectedTags((prev) =>
          prev.some((t) => t.product.id === prod.id)
            ? prev
            : [
                ...prev,
                {
                  product: {
                    id: prod.id,
                    title: prod.title || prod.name || "Produk SocMark",
                    basePrice: Number(prod.basePrice) || 0,
                    storeName: prod.shop?.shopName || "SocMark Shop",
                    thumbnail:
                      prod.images?.[0]?.imageUrl ||
                      prod.thumbnail ||
                      FALLBACK_IMAGE,
                  },
                  x: 50,
                  y: 50,
                },
              ],
        );
      } catch {
        void 0;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [canTagProducts, status, onExpandedChange]);

  useEffect(() => {
    if (!expanded || !openPickerOnExpand || !canTagProducts) return;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      setShowProductPicker(true);
      onConsumeOpenPicker();
    });
    return () => {
      cancelled = true;
    };
  }, [expanded, openPickerOnExpand, canTagProducts, onConsumeOpenPicker]);

  useEffect(() => {
    if (!expanded || !showProductPicker || !canTagProducts) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setCatalogLoading(true);
      try {
        const items = await searchCatalogProducts(productQuery, 8);
        if (!cancelled) setCatalogResults(items);
      } catch {
        if (!cancelled) setCatalogResults([]);
      } finally {
        if (!cancelled) setCatalogLoading(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [expanded, showProductPicker, canTagProducts, productQuery]);

  if (status === "loading") return null;

  if (status !== "authenticated" || !user) {
    return (
      <section className="ig-composer-card" aria-label="Mulai berbagi di SocMark">
        <div className="ig-composer-guest">
          <div className="ig-composer-guest-text">
            <span className="ig-composer-guest-title">Bagikan momen dan postingan media</span>
            <span className="ig-composer-guest-sub">
              Pengguna bisa posting media dan komentar; Merchant dapat menautkan produk langsung di postingan.
            </span>
          </div>
          <div className="ig-composer-guest-actions">
            <Link href="/login?next=/feed" className="ig-composer-login-btn">
              Masuk
            </Link>
            <Link href="/register" className="ig-composer-register-btn">
              Daftar
            </Link>
          </div>
        </div>
      </section>
    );
  }

  const ownName = user.displayName || user.username || "Kamu";
  const activeTags = canTagProducts ? selectedTags : [];
  const resolvedPreview = isValidMediaSource(mediaUrl)
    ? mediaUrl.trim()
    : activeTags[0]?.product.thumbnail || "";

  const toggleProductTag = (product: CatalogProductSummary) => {
    if (!canTagProducts) return;
    setSelectedTags((prev) => {
      const exists = prev.some((item) => item.product.id === product.id);
      if (exists) {
        return prev.filter((item) => item.product.id !== product.id);
      }
      if (prev.length >= 3) return prev;
      const coord = DEFAULT_PIN_COORDS[prev.length] ?? { x: 50, y: 50 };
      return [...prev, { product, x: coord.x, y: coord.y }];
    });
  };

  const handlePreviewClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!canTagProducts || activeTags.length === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.round(((event.clientX - rect.left) / rect.width) * 100);
    const y = Math.round(((event.clientY - rect.top) / rect.height) * 100);
    const clampedX = Math.max(8, Math.min(92, x));
    const clampedY = Math.max(8, Math.min(92, y));
    setSelectedTags((prev) => {
      if (prev.length === 0) return prev;
      const next = [...prev];
      const lastIndex = next.length - 1;
      next[lastIndex] = { ...next[lastIndex], x: clampedX, y: clampedY };
      return next;
    });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    const trimmedCaption = caption.trim();
    const trimmedUrl = mediaUrl.trim();

    if (!trimmedCaption && !trimmedUrl && activeTags.length === 0) {
      setSubmitError(
        canTagProducts
          ? "Tulis caption, pilih foto, atau tautkan minimal satu produk."
          : "Tulis caption atau pilih foto terlebih dahulu.",
      );
      return;
    }

    if (trimmedUrl && !isValidMediaSource(trimmedUrl)) {
      setSubmitError("URL gambar harus diawali https://, http://, atau /.");
      return;
    }

    const finalMedia = trimmedUrl || activeTags[0]?.product.thumbnail || "";

    setSubmitting(true);
    setSubmitError("");
    setSubmitSuccess("");
    try {
      await createPost({
        caption: trimmedCaption,
        mediaType: finalMedia ? "IMAGE" : "TEXT",
        mediaUrl: finalMedia,
        thumbnailUrl: finalMedia,
        productTags:
          canTagProducts && activeTags.length > 0
            ? activeTags.map((tag) => ({
                productId: tag.product.id,
                coordinateX: tag.x,
                coordinateY: tag.y,
              }))
            : undefined,
      });
      setCaption("");
      setMediaUrl("");
      setSelectedTags([]);
      setShowProductPicker(false);
      setSubmitSuccess("Postingan berhasil diterbitkan ke feed.");
      onExpandedChange(false);
      onPublished();
    } catch (caught) {
      setSubmitError(errorMessage(caught, "Gagal menerbitkan postingan."));
    } finally {
      setSubmitting(false);
    }
  };

  const roleText =
    activeRole === "merchant"
      ? "Merchant Store"
      : activeRole === "creator"
        ? "Creator Studio"
        : "Akun Pengguna";

  return (
    <section className="ig-composer-card" aria-label="Buat postingan baru">
      {submitSuccess && !expanded && (
        <div
          className="ig-composer-status success"
          role="status"
          style={{ marginBottom: "0.65rem" }}
        >
          {submitSuccess}
        </div>
      )}

      {!expanded ? (
        <div className="ig-composer-collapsed">
          <Avatar
            className="ig-avatar-img"
            avatarUrl={user.avatarUrl}
            label={ownName}
          />
          <button
            type="button"
            className="ig-composer-trigger"
            onClick={() => {
              setSubmitSuccess("");
              setSubmitError("");
              onExpandedChange(true);
            }}
          >
            {canTagProducts
              ? activeRole === "creator"
                ? "Buat review produk affiliate atau bagikan konten hari ini..."
                : "Bagikan konten toko atau tautkan produk hari ini..."
              : "Bagikan foto atau cerita hari ini..."}
          </button>
          {canTagProducts && (
            <button
              type="button"
              className="ig-composer-quick-tag"
              onClick={() => {
                setSubmitSuccess("");
                setSubmitError("");
                setShowProductPicker(true);
                onExpandedChange(true);
              }}
              aria-label="Buat postingan dengan produk"
            >
              <svg
                width="16"
                height="16"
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
              <span>Produk</span>
            </button>
          )}
        </div>
      ) : (
        <form className="ig-composer-form" onSubmit={handleSubmit}>
          <div className="ig-composer-head">
            <div className="ig-composer-user">
              <Avatar
                className="ig-avatar-img"
                avatarUrl={user.avatarUrl}
                label={ownName}
              />
              <div>
                <div className="ig-composer-name">{ownName}</div>
                <div className="ig-composer-role-note">
                  @{user.username} ({roleText})
                </div>
              </div>
            </div>
            <button
              type="button"
              className="ig-icon-close-btn"
              onClick={() => onExpandedChange(false)}
              aria-label="Tutup form postingan"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>

          {submitError && (
            <div className="ig-composer-status error" role="alert">
              {submitError}
            </div>
          )}

          <textarea
            className="ig-composer-textarea"
            placeholder={
              canTagProducts
                ? "Tulis caption, promo produk, atau tambahkan #hashtag..."
                : "Tulis caption atau cerita fotomu, tambahkan #hashtag..."
            }
            value={caption}
            maxLength={500}
            onChange={(event) => setCaption(event.target.value)}
            aria-label="Caption postingan"
          />

          <div className="ig-composer-media-row">
            <label className="ig-composer-label" htmlFor="ig-post-media-url">
              URL Gambar (opsional)
            </label>
            <input
              id="ig-post-media-url"
              type="text"
              className="ig-composer-input"
              placeholder="https://images.unsplash.com/... (opsional)"
              value={mediaUrl}
              onChange={(event) => setMediaUrl(event.target.value)}
            />
          </div>

          {resolvedPreview && (
            <div
              className="ig-preview-box"
              onClick={canTagProducts ? handlePreviewClick : undefined}
              role="presentation"
              style={{ cursor: canTagProducts && activeTags.length > 0 ? "crosshair" : "default" }}
            >
              <SafeMediaImage
                key={resolvedPreview}
                className="ig-preview-img"
                src={resolvedPreview}
                alt="Pratinjau postingan"
                loading="eager"
              />
              {activeTags.map((tag, idx) => (
                <span
                  key={tag.product.id}
                  className="ig-preview-pin"
                  style={{ left: `${tag.x}%`, top: `${tag.y}%` }}
                >
                  {idx + 1}
                </span>
              ))}
              {canTagProducts && activeTags.length > 0 && (
                <span className="ig-preview-hint">
                  Klik foto untuk mengatur posisi pin produk terakhir
                </span>
              )}
            </div>
          )}

          {canTagProducts && activeTags.length > 0 && (
            <div className="ig-selected-tags">
              {activeTags.map((tag, idx) => (
                <span key={tag.product.id} className="ig-selected-chip">
                  <span>{idx + 1}</span>
                  <span className="ig-selected-chip-text">{tag.product.title}</span>
                  <button
                    type="button"
                    className="ig-chip-remove"
                    onClick={() => toggleProductTag(tag.product)}
                    aria-label={`Hapus produk ${tag.product.title}`}
                  >
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      aria-hidden="true"
                    >
                      <path d="M18 6 6 18M6 6l12 12" />
                    </svg>
                  </button>
                </span>
              ))}
            </div>
          )}

          {canTagProducts && showProductPicker && (
            <div className="ig-tag-picker">
              <label className="ig-composer-label" htmlFor="ig-product-search">
                Tautkan Produk Marketplace (maksimal 3 produk)
              </label>
              <input
                id="ig-product-search"
                type="text"
                className="ig-composer-input"
                placeholder="Cari nama produk..."
                value={productQuery}
                onChange={(event) => setProductQuery(event.target.value)}
              />
              <div className="ig-picker-results">
                {catalogLoading && (
                  <p className="ig-comment-note">Mencari produk aktif...</p>
                )}
                {!catalogLoading && catalogResults.length === 0 && (
                  <p className="ig-comment-note">Produk tidak ditemukan.</p>
                )}
                {!catalogLoading &&
                  catalogResults.map((item) => {
                    const picked = activeTags.some((tag) => tag.product.id === item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`ig-picker-row ${picked ? "picked" : ""}`}
                        onClick={() => toggleProductTag(item)}
                        aria-pressed={picked}
                      >
                        <ProductThumb
                          src={item.thumbnail}
                          alt={item.title}
                          className="ig-picker-thumb"
                        />
                        <span className="ig-picker-meta">
                          <span className="ig-picker-title">{item.title}</span>
                          <span className="ig-picker-sub">
                            {item.storeName} - {formatPrice(item.basePrice)}
                          </span>
                        </span>
                        <span className="ig-picker-badge">
                          {picked ? "Terpilih" : "Tautkan"}
                        </span>
                      </button>
                    );
                  })}
              </div>
            </div>
          )}

          <div className="ig-composer-footer">
            <div className="ig-composer-meta">
              {canTagProducts ? (
                <button
                  type="button"
                  className={`ig-tag-toggle-btn ${showProductPicker ? "active" : ""}`}
                  onClick={() => setShowProductPicker((prev) => !prev)}
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
                    <line x1="7" y1="7" x2="7.01" y2="7" />
                  </svg>
                  <span>
                    {activeTags.length > 0
                      ? `${activeTags.length} Produk Ditautkan`
                      : "Tautkan Produk"}
                  </span>
                </button>
              ) : (
                <span className="ig-comment-note">
                  Postingan media (tautan produk untuk Creator Affiliate &amp; Merchant)
                </span>
              )}
            </div>
            <div className="ig-composer-actions">
              <button
                type="button"
                className="ig-btn-secondary"
                onClick={() => onExpandedChange(false)}
                disabled={submitting}
              >
                Batal
              </button>
              <button
                type="submit"
                className="ig-btn-primary"
                disabled={submitting}
              >
                {submitting ? "Menerbitkan..." : "Posting"}
              </button>
            </div>
          </div>
        </form>
      )}
    </section>
  );
}

function FeedPostCard({
  post,
  index,
  isSaved,
  liking,
  followingBusy,
  isOwnPost,
  ownAvatarUrl,
  ownName,
  authStatus,
  onToggleLike,
  onToggleSave,
  onToggleFollow,
  onCommentCountChange,
  onRequireLogin,
  onNotify,
}: {
  post: FeedPost;
  index: number;
  isSaved: boolean;
  liking: boolean;
  followingBusy: boolean;
  isOwnPost: boolean;
  ownAvatarUrl: string | null | undefined;
  ownName: string;
  authStatus: string;
  onToggleLike: (post: FeedPost) => void;
  onToggleSave: (postId: string) => void;
  onToggleFollow: (authorId: string, currentlyFollowing: boolean) => void;
  onCommentCountChange: (postId: string, nextCount: number) => void;
  onRequireLogin: (message: string) => void;
  onNotify: (message: string) => void;
}) {
  const [pinsVisible, setPinsVisible] = useState(post.taggedProducts.length > 0);
  const [activeProductId, setActiveProductId] = useState<string | null>(null);
  const [heartBurst, setHeartBurst] = useState(false);
  const [justShared, setJustShared] = useState(false);

  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentsLoaded, setCommentsLoaded] = useState(false);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsError, setCommentsError] = useState("");
  const [commentsCursor, setCommentsCursor] = useState<string | null>(null);
  const [commentsHasMore, setCommentsHasMore] = useState(false);
  const [loadingMoreComments, setLoadingMoreComments] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [postingComment, setPostingComment] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);
  const commentInputRef = useRef<HTMLInputElement>(null);

  const name = authorName(post.author);
  const badge = roleLabel(post.author.roles);
  const isLiked = post.userContext.isLiked;
  const isFollowing = post.userContext.isFollowing;
  const timeAgo = post.createdAt ? formatTimeAgo(post.createdAt) : "";

  const loadComments = useCallback(async () => {
    setCommentsLoading(true);
    setCommentsError("");
    try {
      const page = await fetchComments(post.id, { limit: 8 });
      setComments(page.data);
      setCommentsCursor(page.nextCursor);
      setCommentsHasMore(page.hasMore);
      setCommentsLoaded(true);
    } catch (caught) {
      setCommentsError(errorMessage(caught, "Gagal memuat komentar."));
    } finally {
      setCommentsLoading(false);
    }
  }, [post.id]);

  const handleToggleComments = () => {
    const nextOpen = !commentsOpen;
    setCommentsOpen(nextOpen);
    if (nextOpen && !commentsLoaded && !commentsLoading) {
      void loadComments();
    }
  };

  const handleFocusComment = () => {
    if (!commentsOpen) {
      setCommentsOpen(true);
      if (!commentsLoaded && !commentsLoading) {
        void loadComments();
      }
    }
    window.setTimeout(() => commentInputRef.current?.focus(), 60);
  };

  const handleLoadMoreComments = async () => {
    if (!commentsCursor || loadingMoreComments) return;
    setLoadingMoreComments(true);
    try {
      const page = await fetchComments(post.id, { cursor: commentsCursor, limit: 8 });
      setComments((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        return [...prev, ...page.data.filter((item) => !seen.has(item.id))];
      });
      setCommentsCursor(page.nextCursor);
      setCommentsHasMore(page.hasMore);
    } catch (caught) {
      onNotify(errorMessage(caught, "Gagal memuat komentar lainnya."));
    } finally {
      setLoadingMoreComments(false);
    }
  };

  const handleSubmitComment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const content = commentText.trim();
    if (!content || postingComment) return;
    if (authStatus !== "authenticated") {
      onRequireLogin("Masuk untuk menulis komentar.");
      return;
    }
    setPostingComment(true);
    try {
      const result = await createComment(post.id, content);
      setComments((prev) => [result.comment, ...prev]);
      setCommentsLoaded(true);
      setCommentsOpen(true);
      setCommentText("");
      onCommentCountChange(post.id, result.commentsCount);
    } catch (caught) {
      if (isAuthError(caught)) {
        onRequireLogin("Sesi Anda berakhir. Masuk lagi untuk menulis komentar.");
      } else {
        onNotify(errorMessage(caught, "Gagal mengirim komentar."));
      }
    } finally {
      setPostingComment(false);
    }
  };

  const handleDeleteComment = async (comment: CommentItem) => {
    if (deletingCommentId) return;
    setDeletingCommentId(comment.id);
    try {
      const result = await deleteComment(post.id, comment.id);
      setComments((prev) => withoutComment(prev, comment.id));
      onCommentCountChange(post.id, result.commentsCount);
    } catch (caught) {
      if (isAuthError(caught)) {
        onRequireLogin("Sesi Anda berakhir. Masuk lagi untuk menghapus komentar.");
      } else {
        onNotify(errorMessage(caught, "Gagal menghapus komentar."));
      }
    } finally {
      setDeletingCommentId(null);
    }
  };

  const handleMediaDoubleClick = () => {
    setHeartBurst(true);
    window.setTimeout(() => setHeartBurst(false), 680);
    if (!isLiked) {
      onToggleLike(post);
    }
  };

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}/posts/${encodeURIComponent(post.id)}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      }
      setJustShared(true);
      window.setTimeout(() => setJustShared(false), 2000);
    } catch {
      onNotify("Salin tautan postingan gagal.");
    }
  };

  return (
    <article className="ig-post-card" data-post-id={post.id}>
      <header className="ig-post-header">
        <Link
          href={`/profile?username=${encodeURIComponent(post.author.username)}`}
          className="ig-author-link"
        >
          <span
            className={`ig-avatar-ring ${badge.tone !== "member" ? "creator" : ""}`}
          >
            <Avatar
              className="ig-avatar-img"
              avatarUrl={post.author.avatarUrl}
              label={name}
            />
          </span>
          <span className="ig-author-meta">
            <span className="ig-author-top">
              <span className="ig-author-name">{name}</span>
              <span className={`ig-role-pill ${badge.tone}`}>{badge.text}</span>
            </span>
            <span className="ig-author-sub">
              <span className="ig-author-handle">@{post.author.username}</span>
              {timeAgo && <span className="ig-time-label">{timeAgo}</span>}
            </span>
          </span>
        </Link>

        {!isOwnPost && (
          <button
            type="button"
            className={`ig-follow-btn ${isFollowing ? "following" : ""}`}
            onClick={() => onToggleFollow(post.author.userId, isFollowing)}
            disabled={followingBusy}
          >
            {followingBusy ? "..." : isFollowing ? "Mengikuti" : "Ikuti"}
          </button>
        )}
      </header>

      {(post.mediaUrl?.trim() ||
        post.thumbnailUrl?.trim() ||
        post.taggedProducts.length > 0) && (
        <div
          className="ig-media-stage"
          onDoubleClick={handleMediaDoubleClick}
        >
          <SafeMediaImage
            className="ig-media-img"
            src={postImage(post)}
            fallbackSrc={post.taggedProducts[0]?.product.thumbnail || undefined}
            alt={post.caption || `Postingan ${name}`}
            fallbackLabel={post.taggedProducts[0]?.product.name || post.caption || name}
            loading={index < 2 ? "eager" : "lazy"}
          />

          {heartBurst && (
            <span className="ig-heart-burst" aria-hidden="true">
              <svg width="78" height="78" viewBox="0 0 24 24" fill="#ffffff">
                <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
              </svg>
            </span>
          )}

          {pinsVisible && post.taggedProducts.length > 0 && (
            <ProductPins
              products={post.taggedProducts}
              activeProductId={activeProductId}
              onSelect={(productId) =>
                setActiveProductId((prev) => (prev === productId ? null : productId))
              }
            />
          )}

          {post.taggedProducts.length > 0 && (
            <button
              type="button"
              className={`ig-media-bag-btn ${pinsVisible ? "active" : ""}`}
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

      <div className="ig-action-bar">
        <div className="ig-action-left">
          <button
            type="button"
            className={`ig-action-btn ${isLiked ? "liked" : ""}`}
            onClick={() => onToggleLike(post)}
            disabled={liking}
            aria-label={isLiked ? "Batalkan suka" : "Sukai postingan"}
            aria-pressed={isLiked}
          >
            <svg
              viewBox="0 0 24 24"
              width="22"
              height="22"
              fill={isLiked ? "currentColor" : "none"}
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
            className="ig-action-btn"
            onClick={handleFocusComment}
            aria-label="Komentari postingan"
          >
            <svg
              viewBox="0 0 24 24"
              width="22"
              height="22"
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
            className="ig-action-btn"
            onClick={handleShare}
            aria-label="Bagikan tautan postingan"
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
              <line x1="22" y1="2" x2="11" y2="13" />
              <polygon points="22 2 15 22 11 13 2 9 22 2" />
            </svg>
            {justShared && <span className="ig-share-feedback">Disalin</span>}
          </button>
        </div>

        <button
          type="button"
          className={`ig-action-btn ${isSaved ? "saved" : ""}`}
          onClick={() => onToggleSave(post.id)}
          aria-label={isSaved ? "Hapus dari simpanan" : "Simpan postingan"}
          aria-pressed={isSaved}
        >
          <svg
            viewBox="0 0 24 24"
            width="22"
            height="22"
            fill={isSaved ? "currentColor" : "none"}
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

      {post.taggedProducts.length > 0 && (
        <section className="ig-shop-shelf" aria-label="Produk tertaut">
          <div className="ig-shop-shelf-head">
            <span className="ig-shop-shelf-label">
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
              <span>Belanja Produk di Postingan</span>
            </span>
            <span>{post.taggedProducts.length} item</span>
          </div>

          <div className="ig-shop-track">
            {post.taggedProducts.map((tag) => {
              const selected = tag.product.id === activeProductId;
              return (
                <div
                  key={tag.tagId}
                  className={`ig-shop-item ${selected ? "active" : ""}`}
                >
                  <ProductThumb
                    src={tag.product.thumbnail}
                    alt={tag.product.name}
                    className="ig-shop-thumb"
                  />
                  <div className="ig-shop-info">
                    <span className="ig-shop-title">{tag.product.name}</span>
                    <span className="ig-shop-store">{tag.product.storeName}</span>
                    <span className="ig-shop-price">
                      {formatPrice(tag.product.basePrice)}
                    </span>
                  </div>
                  <div className="ig-shop-btns">
                    <button
                      type="button"
                      className="ig-shop-buy-btn"
                      onClick={() =>
                        setActiveProductId((prev) =>
                          prev === tag.product.id ? null : tag.product.id,
                        )
                      }
                      aria-expanded={selected}
                    >
                      {selected ? "Tutup" : "Beli Cepat"}
                    </button>
                    <Link
                      href={`/products/${encodeURIComponent(tag.product.id)}`}
                      className="ig-shop-detail-link"
                    >
                      Detail
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>

          {activeProductId && (
            <div className="ig-inline-qv-wrap">
              <div className="ig-inline-qv-head">
                <span>Pilih Varian dan Tambah ke Keranjang</span>
                <button
                  type="button"
                  className="ig-inline-qv-close"
                  onClick={() => setActiveProductId(null)}
                >
                  Tutup
                </button>
              </div>
              <ProductQuickView
                key={`${post.id}-${activeProductId}`}
                postId={post.id}
                products={post.taggedProducts}
                activeProductId={activeProductId}
                onSelect={setActiveProductId}
                onRequireLogin={() =>
                  onRequireLogin("Masuk untuk menambahkan produk ke keranjang.")
                }
                showHeading={false}
                showProductList={false}
              />
            </div>
          )}
        </section>
      )}

      <div className="ig-caption-block">
        <span className="ig-likes-line">{post.metrics.likesCount} suka</span>
        {post.caption && (
          <p className="ig-caption-text">
            <Link
              href={`/profile?username=${encodeURIComponent(post.author.username)}`}
              className="ig-caption-user"
            >
              @{post.author.username}
            </Link>
            <CaptionWithHashtags caption={post.caption} />
          </p>
        )}
      </div>

      <div className="ig-comments-section">
        {(post.metrics.commentsCount > 0 || commentsOpen) && (
          <button
            type="button"
            className="ig-comments-toggle"
            onClick={handleToggleComments}
            aria-expanded={commentsOpen}
          >
            {commentsOpen
              ? "Sembunyikan komentar"
              : `Lihat semua ${post.metrics.commentsCount} komentar`}
          </button>
        )}

        {commentsOpen && (
          <div className="ig-comments-list">
            {commentsLoading && (
              <p className="ig-comment-note">Memuat komentar...</p>
            )}
            {!commentsLoading && commentsError && (
              <p className="ig-comment-note error" role="alert">
                {commentsError}
              </p>
            )}
            {!commentsLoading && !commentsError && comments.length === 0 && (
              <p className="ig-comment-note">
                Belum ada komentar. Jadilah yang pertama berkomentar!
              </p>
            )}
            {!commentsLoading &&
              comments.map((comment) => (
                <InlineCommentRow
                  key={comment.id}
                  comment={comment}
                  deletingId={deletingCommentId}
                  onDelete={handleDeleteComment}
                />
              ))}
            {!commentsLoading && commentsHasMore && (
              <button
                type="button"
                className="ig-comments-toggle"
                onClick={handleLoadMoreComments}
                disabled={loadingMoreComments}
              >
                {loadingMoreComments ? "Memuat..." : "Muat komentar lainnya"}
              </button>
            )}
          </div>
        )}

        <form className="ig-comment-form" onSubmit={handleSubmitComment}>
          <Avatar
            className="ig-comment-avatar"
            avatarUrl={ownAvatarUrl}
            label={ownName}
          />
          <input
            ref={commentInputRef}
            type="text"
            className="ig-comment-input"
            placeholder={
              authStatus === "authenticated"
                ? "Tulis komentar..."
                : "Masuk untuk menulis komentar..."
            }
            maxLength={280}
            value={commentText}
            onChange={(event) => setCommentText(event.target.value)}
            aria-label={`Tulis komentar untuk postingan ${name}`}
          />
          <button
            type="submit"
            className="ig-comment-submit"
            disabled={postingComment || commentText.trim().length === 0}
          >
            {postingComment ? "..." : "Kirim"}
          </button>
        </form>
      </div>
    </article>
  );
}

export default function FeedView() {
  const { status, user, activeRole } = useAuth();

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
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<Notice | null>(null);

  const [composerOpen, setComposerOpen] = useState(false);
  const [openPickerOnExpand, setOpenPickerOnExpand] = useState(false);

  const sentinelRef = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef<() => void>(() => {});

  const followingNeedsLogin = feedType === "following" && status === "guest";
  const ownName = user?.displayName || user?.username || "Kamu";

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      try {
        const storedSaved = localStorage.getItem(SAVED_STORAGE_KEY);
        if (storedSaved) {
          setSavedIds(
            new Set((JSON.parse(storedSaved) as unknown[]).map(String)),
          );
        }
        localStorage.removeItem("socmark_liked");
        localStorage.removeItem("socmark_comments");
      } catch {
        setSavedIds(new Set());
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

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

  const loadMorePosts = useCallback(async () => {
    if (!nextCursor || loadingMore || loading || error) return;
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
  }, [nextCursor, loadingMore, loading, error, feedType]);

  useEffect(() => {
    loadMoreRef.current = () => {
      void loadMorePosts();
    };
  }, [loadMorePosts]);

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore || loading) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          loadMoreRef.current();
        }
      },
      { rootMargin: "420px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loading, posts.length]);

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

  const handlePublished = () => {
    if (feedType !== "for_you") {
      setLoading(true);
      setFeedType("for_you");
    } else {
      setReloadKey((key) => key + 1);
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
        return next;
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
      if (isAuthError(caught)) {
        promptLogin("Sesi Anda berakhir. Masuk lagi untuk menyukai postingan.");
      } else {
        setNotice({ message: errorMessage(caught), needsLogin: false });
      }
    } finally {
      setLikingIds((previous) => {
        const next = new Set(previous);
        next.delete(post.id);
        return next;
      });
    }
  };

  const handleToggleFollow = async (
    authorId: string,
    currentlyFollowing: boolean,
  ) => {
    if (status !== "authenticated") {
      promptLogin("Masuk untuk mengikuti pengguna.");
      return;
    }
    if (followingIds.has(authorId)) return;
    setFollowingIds((previous) => new Set(previous).add(authorId));
    try {
      const result = currentlyFollowing
        ? await unfollowUser(authorId)
        : await followUser(authorId);
      setPosts((previous) =>
        previous.map((item) =>
          item.author.userId === authorId
            ? {
                ...item,
                userContext: {
                  ...item.userContext,
                  isFollowing: result.isFollowing,
                },
              }
            : item,
        ),
      );
    } catch (caught) {
      if (isAuthError(caught)) {
        promptLogin("Sesi Anda berakhir. Masuk lagi untuk mengikuti pengguna.");
      } else {
        setNotice({ message: errorMessage(caught), needsLogin: false });
      }
    } finally {
      setFollowingIds((previous) => {
        const next = new Set(previous);
        next.delete(authorId);
        return next;
      });
    }
  };

  const handleCommentCountChange = (postId: string, nextCount: number) => {
    patchPost(postId, (current) => ({
      ...current,
      metrics: { ...current.metrics, commentsCount: nextCount },
    }));
  };

  const handleOpenComposerFromBar = () => {
    if (status !== "authenticated") {
      promptLogin("Masuk untuk mulai membuat postingan.");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    setComposerOpen(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const railRoleLabel =
    activeRole === "merchant"
      ? "Merchant Store"
      : activeRole === "creator"
        ? "Creator Studio"
        : "Buyer Mode";

  return (
    <div className="ig-feed-shell">
      <div className="ig-sticky-bar">
        <div className="ig-sticky-inner">
          <div className="ig-tabs" role="tablist" aria-label="Pilihan feed">
            {FEED_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={feedType === tab.id}
                className={`ig-tab-btn ${feedType === tab.id ? "active" : ""}`}
                onClick={() => selectFeedType(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="ig-sticky-actions">
            <Link href="/products" className="ig-top-catalog-link">
              Katalog
            </Link>
            <button
              type="button"
              className="ig-top-create-btn"
              onClick={handleOpenComposerFromBar}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M12 5v14M5 12h14" />
              </svg>
              <span>Posting</span>
            </button>
          </div>
        </div>
      </div>

      <main className="ig-main-layout">
        <section className="ig-stream" aria-label="Linimasa sosial belanja">
          {notice && (
            <NoticeBar
              notice={notice}
              onClose={() => setNotice(null)}
              floating
              loginHref="/login?next=/feed"
            />
          )}

          <PostComposerCard
            expanded={composerOpen}
            onExpandedChange={setComposerOpen}
            onPublished={handlePublished}
            openPickerOnExpand={openPickerOnExpand}
            onConsumeOpenPicker={() => setOpenPickerOnExpand(false)}
          />

          {loading && (
            <>
              {[0, 1].map((idx) => (
                <div key={idx} className="ig-skeleton-card" aria-hidden="true">
                  <div className="ig-skeleton-head">
                    <div className="ig-skel-circle" />
                    <div className="ig-skel-lines">
                      <div className="ig-skel-line" style={{ width: "42%" }} />
                      <div className="ig-skel-line" style={{ width: "26%" }} />
                    </div>
                  </div>
                  <div className="ig-skel-media" />
                </div>
              ))}
            </>
          )}

          {!loading && error && (
            <div className="ig-state-card" role="alert">
              <p>{error}</p>
              <button
                type="button"
                className="ig-btn-primary"
                onClick={retryLoad}
              >
                Coba lagi
              </button>
            </div>
          )}

          {!loading && !error && followingNeedsLogin && (
            <div className="ig-state-card">
              <p>Masuk untuk melihat postingan dari akun yang kamu ikuti.</p>
              <Link href="/login?next=/feed" className="ig-composer-login-btn">
                Masuk Sekarang
              </Link>
            </div>
          )}

          {!loading && !error && !followingNeedsLogin && posts.length === 0 && (
            <div className="ig-state-card">
              <p>
                {feedType === "following"
                  ? "Belum ada postingan dari akun yang kamu ikuti."
                  : "Belum ada postingan di feed."}
              </p>
              {feedType === "following" && (
                <button
                  type="button"
                  className="ig-btn-primary"
                  onClick={() => selectFeedType("for_you")}
                >
                  Lihat Feed Untuk Kamu
                </button>
              )}
            </div>
          )}

          {!loading &&
            !error &&
            !followingNeedsLogin &&
            posts.map((post, index) => (
              <FeedPostCard
                key={post.id}
                post={post}
                index={index}
                isSaved={savedIds.has(post.id)}
                liking={likingIds.has(post.id)}
                followingBusy={followingIds.has(post.author.userId)}
                isOwnPost={Boolean(user?.id && user.id === post.author.userId)}
                ownAvatarUrl={user?.avatarUrl}
                ownName={ownName}
                authStatus={status}
                onToggleLike={handleToggleLike}
                onToggleSave={toggleSave}
                onToggleFollow={handleToggleFollow}
                onCommentCountChange={handleCommentCountChange}
                onRequireLogin={promptLogin}
                onNotify={(message) =>
                  setNotice({ message, needsLogin: false })
                }
              />
            ))}

          {!loading && !error && !followingNeedsLogin && posts.length > 0 && (
            <div ref={sentinelRef} className="ig-sentinel">
              {hasMore ? (
                <>
                  <button
                    type="button"
                    className="ig-btn-secondary"
                    onClick={() => void loadMorePosts()}
                    disabled={loadingMore}
                  >
                    {loadingMore
                      ? "Memuat postingan berikutnya..."
                      : "Muat postingan lainnya"}
                  </button>
                </>
              ) : (
                <div className="ig-end-card">
                  <span className="ig-end-title">
                    Kamu sudah melihat semua postingan
                  </span>
                  <span className="ig-end-sub">
                    Lanjutkan eksplorasi ribuan produk pilihan di katalog lengkap SocMark.
                  </span>
                  <Link href="/products" className="ig-composer-login-btn">
                    Jelajahi Katalog Produk
                  </Link>
                </div>
              )}
            </div>
          )}
        </section>

        <aside className="ig-rail" aria-label="Ringkasan akun dan pintasan">
          <div className="ig-rail-card">
            {status === "authenticated" && user ? (
              <>
                <div className="ig-rail-user">
                  <Avatar
                    className="ig-avatar-img"
                    avatarUrl={user.avatarUrl}
                    label={ownName}
                  />
                  <div className="ig-rail-user-meta">
                    <span className="ig-rail-name">{ownName}</span>
                    <span className="ig-rail-handle">
                      @{user.username} ({railRoleLabel})
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className="ig-btn-primary"
                  onClick={handleOpenComposerFromBar}
                >
                  Buat Postingan Baru
                </button>
                {(activeRole === "merchant" || activeRole === "creator") && (
                  <button
                    type="button"
                    className="ig-btn-secondary"
                    onClick={() => {
                      setOpenPickerOnExpand(true);
                      setComposerOpen(true);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                  >
                    {activeRole === "creator"
                      ? "Post Produk Affiliate"
                      : "Post dengan Tautan Produk"}
                  </button>
                )}
                {activeRole === "creator" && (
                  <Link href="/creator" className="ig-btn-secondary" style={{ textDecoration: "none", textAlign: "center" }}>
                    Buka Creator Studio
                  </Link>
                )}
                {activeRole === "merchant" && (
                  <Link href="/merchant" className="ig-btn-secondary" style={{ textDecoration: "none", textAlign: "center" }}>
                    Buka Merchant Panel
                  </Link>
                )}
              </>
            ) : (
              <>
                <span className="ig-rail-heading">Gabung Komunitas SocMark</span>
                <p className="ig-rail-copy">
                  Scroll inspirasi produk, ikut posting ulasan, berkomentar, dan belanja langsung dengan escrow.
                </p>
                <Link href="/login?next=/feed" className="ig-composer-login-btn">
                  Masuk ke Akun
                </Link>
              </>
            )}
          </div>

          <div className="ig-rail-card">
            <span className="ig-rail-heading">Belanja Langsung dari Feed</span>
            <p className="ig-rail-copy">
              Ketuk pin di foto atau kartu produk di bawah postingan untuk pilih varian dan tambah ke keranjang tanpa keluar feed.
            </p>
            <div className="ig-rail-links">
              <Link href="/products" className="ig-rail-link">
                <span>Katalog Produk</span>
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
                  <path d="M9 18l6-6-6-6" />
                </svg>
              </Link>
              <Link href="/discover" className="ig-rail-link">
                <span>Discover dan Hashtag</span>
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
                  <path d="M9 18l6-6-6-6" />
                </svg>
              </Link>
              <Link href="/cart" className="ig-rail-link">
                <span>Keranjang Belanja</span>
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
                  <path d="M9 18l6-6-6-6" />
                </svg>
              </Link>
            </div>
          </div>
        </aside>
      </main>

      <Footer />
    </div>
  );
}
