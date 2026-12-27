"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import Footer from "../components/Footer";
import {
  NoticeBar,
  ProductPins,
  ProductQuickView,
  type Notice,
} from "../components/FeedShared";
import { useAuth } from "../context/AuthContext";
import {
  authorInitial,
  authorName,
  errorMessage,
  extractHashtags,
  fetchFeed,
  isAuthError,
  postImage,
  toggleLike,
  type FeedAuthor,
  type FeedPost,
} from "../lib/feedApi";

const DISCOVER_PAGE_SIZE = 30;

const AVATAR_COLORS = [
  "#111827",
  "#1e3a8a",
  "#047857",
  "#c2410c",
  "#4338ca",
  "#6d28d9",
  "#0f766e",
  "#be123c",
];

/** A live feed post plus the story-style fields Discover renders. */
interface DiscoverPost extends FeedPost {
  title: string;
  body: string;
  tags: string[];
}

function toDiscoverPost(post: FeedPost): DiscoverPost {
  const caption = (post.caption ?? "").trim();
  const firstSentence = caption.split(/(?<=[.!?])\s|\n/)[0] ?? "";
  const title =
    firstSentence.length > 80
      ? `${firstSentence.slice(0, 77).trimEnd()}…`
      : firstSentence;
  return {
    ...post,
    title: title || `Postingan @${post.author.username}`,
    body: caption,
    tags: extractHashtags(post.caption),
  };
}

function colorFor(key: string) {
  let hash = 0;
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

function AuthorBadge({ author, size }: { author: FeedAuthor; size: number }) {
  const shared = {
    width: `${size}px`,
    height: `${size}px`,
    borderRadius: "50%",
    flexShrink: 0,
  } as const;

  if (author.avatarUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return (
      <img
        src={author.avatarUrl}
        alt={authorName(author)}
        style={{ ...shared, objectFit: "cover" }}
      />
    );
  }
  return (
    <div
      className="author-avatar-badge"
      style={{
        ...shared,
        backgroundColor: colorFor(author.userId),
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: "#fff",
        fontSize: size > 30 ? "14px" : "12px",
        fontWeight: "bold",
      }}
    >
      {authorInitial(author)}
    </div>
  );
}

export default function DiscoverPage() {
  const { status } = useAuth();
  const [posts, setPosts] = useState<DiscoverPost[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTag, setActiveTag] = useState("all");
  const [sortBy, setSortBy] = useState("likes-desc");
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [activeProductId, setActiveProductId] = useState<string | null>(null);

  // User actions
  const [likingIds, setLikingIds] = useState<Set<string>>(new Set());
  const [userBookmarks, setUserBookmarks] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<Notice | null>(null);
  const [toasts, setToasts] = useState<
    { id: number; message: string; type: "info" | "success" }[]
  >([]);
  const toastSeq = useRef(0);

  const selectedPost = posts.find((post) => post.id === selectedPostId) ?? null;

  const showToast = (message: string, type: "info" | "success" = "info") => {
    toastSeq.current += 1;
    const id = toastSeq.current;
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  };

  // Load the first page from the live feed (re-runs when the auth state settles or on retry).
  useEffect(() => {
    if (status === "loading") return;
    let cancelled = false;
    (async () => {
      try {
        const page = await fetchFeed({
          feedType: "for_you",
          limit: DISCOVER_PAGE_SIZE,
        });
        if (cancelled) return;
        setPosts(page.data.map(toDiscoverPost));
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
            "Gagal memuat cerita. Periksa koneksi lalu coba lagi.",
          ),
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [status, reloadKey]);

  const retryLoad = () => {
    setLoading(true);
    setError("");
    setReloadKey((key) => key + 1);
  };

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await fetchFeed({
        feedType: "for_you",
        cursor: nextCursor,
        limit: DISCOVER_PAGE_SIZE,
      });
      setPosts((previous) => {
        const seen = new Set(previous.map((post) => post.id));
        return [
          ...previous,
          ...page.data.filter((post) => !seen.has(post.id)).map(toDiscoverPost),
        ];
      });
      setNextCursor(page.nextCursor);
      setHasMore(page.hasMore);
    } catch (caught) {
      setNotice({
        message: errorMessage(caught, "Gagal memuat cerita lainnya."),
        needsLogin: false,
      });
    } finally {
      setLoadingMore(false);
    }
  };

  const allTags = useMemo(() => {
    const set = new Set<string>();
    posts.forEach((p) => p.tags.forEach((t) => set.add(t)));
    return Array.from(set).sort();
  }, [posts]);

  const filteredPosts = useMemo(() => {
    const query = searchQuery.toLowerCase();
    let result = posts.filter((post) => {
      const matchesTag = activeTag === "all" || post.tags.includes(activeTag);
      const matchesSearch =
        query === "" ||
        post.title.toLowerCase().includes(query) ||
        post.body.toLowerCase().includes(query) ||
        post.author.username.toLowerCase().includes(query) ||
        post.tags.some((t) => t.toLowerCase().includes(query));
      return matchesTag && matchesSearch;
    });

    // "latest" keeps the backend order (newest first).
    result = [...result].sort((a, b) => {
      switch (sortBy) {
        case "likes-desc":
          return b.metrics.likesCount - a.metrics.likesCount;
        case "comments-desc":
          return b.metrics.commentsCount - a.metrics.commentsCount;
        case "title-asc":
          return a.title.localeCompare(b.title);
        default:
          return 0;
      }
    });

    return result;
  }, [posts, activeTag, searchQuery, sortBy]);

  const handleLike = async (e: React.MouseEvent, post: DiscoverPost) => {
    e.stopPropagation();
    if (status !== "authenticated") {
      setNotice({
        message: "Masuk untuk menyukai postingan.",
        needsLogin: true,
      });
      return;
    }
    if (likingIds.has(post.id)) return;
    setLikingIds((previous) => new Set(previous).add(post.id));
    try {
      const result = await toggleLike(post.id);
      setPosts((previous) =>
        previous.map((item) =>
          item.id === post.id
            ? {
                ...item,
                metrics: { ...item.metrics, likesCount: result.likesCount },
                userContext: { ...item.userContext, isLiked: result.isLiked },
              }
            : item,
        ),
      );
      if (result.isLiked)
        showToast("Post added to your liked stories", "success");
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
      setLikingIds((previous) => {
        const next = new Set(previous);
        next.delete(post.id);
        return next;
      });
    }
  };

  const handleBookmark = (e: React.MouseEvent, postId: string) => {
    e.stopPropagation();
    setUserBookmarks((prev) => {
      const next = new Set(prev);
      if (next.has(postId)) {
        next.delete(postId);
        showToast("Post removed from saved collection", "info");
      } else {
        next.add(postId);
        showToast("Saved to your personal collection", "success");
      }
      return next;
    });
  };

  const openPost = (post: DiscoverPost) => {
    setSelectedPostId(post.id);
    setActiveProductId(null);
    setNotice(null);
  };

  const closePost = () => {
    setSelectedPostId(null);
    setActiveProductId(null);
    setNotice(null);
  };

  const estimateReadTime = (text: string) => {
    const words = (text || "").trim().split(/\s+/).length;
    const minutes = Math.max(1, Math.ceil(words / 45));
    return `${minutes} min read`;
  };

  return (
    <div className="profile-page-body discover-page-body flex-1 flex flex-col">
      <main className="discover-container flex-1">
        {/* Hero Section */}
        <section className="discover-hero-section">
          <div className="discover-hero-badge">
            <span className="hero-flame-icon" aria-hidden="true">
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="#f97316"
                stroke="#ea580c"
                strokeWidth="1.2"
              >
                <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 3z" />
              </svg>
            </span>
            <span>Curated Collections &amp; Lookbooks</span>
          </div>
          <h1 className="discover-hero-title">
            Curated Collections &amp; Style Trends
          </h1>
          <p className="discover-hero-subtitle">
            Explore visual trend stories, creative lookbooks, and editorial
            styling. Shop the exact presets, assets, and apparel linked directly
            from our creator feed.
          </p>

          {/* Search Box */}
          <div className="discover-search-box">
            <span className="search-icon" aria-hidden="true">
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
            </span>
            <input
              type="text"
              id="discover-search-input"
              placeholder="Search by story title, content, or tag..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              autoComplete="off"
              aria-label="Search stories"
            />
            {searchQuery && (
              <button
                type="button"
                id="clear-search-btn"
                className="clear-search-btn"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search input"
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
                >
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            )}
          </div>

          {/* Metrics Ribbon */}
          <div className="discover-metrics-ribbon">
            <div className="metric-pill">
              <span className="pill-label">Posts Loaded:</span>
              <strong className="pill-val">{posts.length}</strong>
            </div>
            <div className="metric-pill">
              <span className="pill-label">Matching:</span>
              <strong className="pill-val">{filteredPosts.length}</strong>
            </div>
            <div className="metric-pill">
              <span className="pill-label">Active Filter:</span>
              <strong className="pill-val">
                {activeTag === "all" ? "All Topics" : `#${activeTag}`}
              </strong>
            </div>
          </div>
        </section>

        {/* Filter & Sort Controls */}
        <section className="discover-controls-bar">
          <div className="discover-tags-wrapper">
            <span className="tags-prefix-label">Topics:</span>
            <div className="discover-tags-list" role="tablist">
              <button
                type="button"
                className={`tag-pill ${activeTag === "all" ? "active" : ""}`}
                onClick={() => setActiveTag("all")}
              >
                All Topics
              </button>
              {allTags.map((tag) => (
                <button
                  type="button"
                  key={tag}
                  className={`tag-pill ${activeTag === tag ? "active" : ""}`}
                  onClick={() => setActiveTag(tag)}
                >
                  #{tag}
                </button>
              ))}
            </div>
          </div>

          <div className="discover-sort-row">
            <div className="discover-counter">
              <span>Showing {filteredPosts.length} stories</span>
            </div>

            <div className="discover-sort-group">
              <label htmlFor="discover-sort-select" className="sort-label">
                Sort by:
              </label>
              <div className="sort-select-wrapper">
                <select
                  id="discover-sort-select"
                  className="sort-select"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  aria-label="Sort discover posts"
                >
                  <option value="likes-desc">Most Popular (Likes)</option>
                  <option value="comments-desc">Most Commented</option>
                  <option value="latest">Latest</option>
                  <option value="title-asc">Title (A - Z)</option>
                </select>
                <span className="sort-dropdown-chevron" aria-hidden="true">
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Feed Posts Grid */}
        <section
          className="discover-feed-wrapper"
          aria-label="Discovered posts feed"
        >
          {!selectedPost && notice && (
            <NoticeBar notice={notice} onClose={() => setNotice(null)} />
          )}

          {loading && (
            <div className="feed-grid-section skeleton-grid">
              {[1, 2, 3, 4].map((i) => (
                <div className="feed-card skeleton-card" key={i}>
                  <div className="skeleton-header" />
                  <div className="skeleton-title" />
                  <div className="skeleton-line line-long" />
                  <div className="skeleton-line line-med" />
                  <div className="skeleton-line line-short" />
                  <div className="skeleton-tags" />
                  <div className="skeleton-footer" />
                </div>
              ))}
            </div>
          )}

          {!loading && error && (
            <div className="discover-status-state">
              <h3>Gagal memuat cerita</h3>
              <p>{error}</p>
              <button
                type="button"
                className="btn-continue btn-narrow"
                onClick={retryLoad}
              >
                Coba lagi
              </button>
            </div>
          )}

          {!loading && !error && filteredPosts.length === 0 && (
            <div className="discover-status-state">
              <div className="status-icon-box">
                <svg
                  width="36"
                  height="36"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.3-4.3" />
                  <path d="M8 11h6" />
                </svg>
              </div>
              {posts.length === 0 ? (
                <>
                  <h3>Belum ada cerita</h3>
                  <p>Postingan dari kreator akan muncul di sini.</p>
                </>
              ) : (
                <>
                  <h3>No matching stories found</h3>
                  <p>
                    Try searching for different keywords or select &quot;All
                    Topics&quot;.
                  </p>
                  <button
                    type="button"
                    className="btn-continue btn-narrow"
                    onClick={() => {
                      setSearchQuery("");
                      setActiveTag("all");
                    }}
                  >
                    Reset All Filters
                  </button>
                </>
              )}
            </div>
          )}

          {!loading && !error && filteredPosts.length > 0 && (
            <div className="feed-grid-section">
              {filteredPosts.map((post) => {
                const isLiked = post.userContext.isLiked;
                const isBookmarked = userBookmarks.has(post.id);

                return (
                  <article
                    className="feed-card post-card-hover"
                    key={post.id}
                    onClick={() => openPost(post)}
                    style={{ cursor: "pointer" }}
                  >
                    <div className="card-media-wrapper">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={postImage(post)}
                        alt={post.title}
                        className="card-image"
                        loading="lazy"
                      />
                      <span className="badge-premium">Lookbook</span>
                    </div>

                    <div className="card-content">
                      <div
                        className="card-header-row"
                        style={{ alignItems: "center", gap: "8px" }}
                      >
                        <AuthorBadge author={post.author} size={28} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <span
                            style={{
                              fontSize: "13px",
                              fontWeight: "600",
                              color: "#111827",
                              display: "block",
                            }}
                          >
                            {authorName(post.author)}
                          </span>
                          <span style={{ fontSize: "11px", color: "#6b7280" }}>
                            @{post.author.username} ·{" "}
                            {estimateReadTime(post.body)}
                          </span>
                        </div>
                        <button
                          type="button"
                          className={`card-metric-btn save-btn ${isBookmarked ? "active" : ""}`}
                          onClick={(e) => handleBookmark(e, post.id)}
                          aria-label="Save post"
                          style={{ padding: "4px 8px" }}
                        >
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill={isBookmarked ? "currentColor" : "none"}
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z" />
                          </svg>
                        </button>
                      </div>

                      <h2 className="card-title" style={{ marginTop: "10px" }}>
                        {post.title}
                      </h2>
                      {post.body !== post.title && (
                        <p className="card-excerpt" style={{ lineClamp: 3 }}>
                          {post.body}
                        </p>
                      )}

                      <div
                        className="card-tags-row"
                        style={{
                          display: "flex",
                          gap: "6px",
                          flexWrap: "wrap",
                          margin: "10px 0",
                        }}
                      >
                        {post.tags.map((t) => (
                          <span
                            key={t}
                            style={{
                              fontSize: "11px",
                              padding: "2px 8px",
                              backgroundColor: "#f3f4f6",
                              borderRadius: "12px",
                              color: "#4b5563",
                            }}
                          >
                            #{t}
                          </span>
                        ))}
                      </div>

                      <div className="card-footer-metrics">
                        <button
                          type="button"
                          className={`card-metric-btn like-btn ${isLiked ? "active" : ""}`}
                          onClick={(e) => handleLike(e, post)}
                          disabled={likingIds.has(post.id)}
                          aria-pressed={isLiked}
                          aria-label="Like post"
                        >
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill={isLiked ? "currentColor" : "none"}
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3" />
                          </svg>
                          <span className="count">
                            {post.metrics.likesCount}
                          </span>
                        </button>

                        <span
                          className="card-metric-btn"
                          style={{ cursor: "default" }}
                          aria-label={`${post.metrics.commentsCount} comments`}
                        >
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                          </svg>
                          <span className="count">
                            {post.metrics.commentsCount}
                          </span>
                        </span>

                        {post.taggedProducts.length > 0 && (
                          <span
                            style={{
                              fontSize: "12px",
                              color: "#6b7280",
                              marginLeft: "auto",
                            }}
                          >
                            {post.taggedProducts.length} produk
                          </span>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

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
                className="btn-continue btn-narrow"
                onClick={loadMore}
                disabled={loadingMore}
              >
                {loadingMore ? "Loading…" : "Load more stories"}
              </button>
            </div>
          )}
        </section>
      </main>

      {/* Story Detail Modal */}
      {selectedPost && (
        <div
          className="discover-modal show"
          role="dialog"
          aria-modal="true"
          style={{ display: "flex" }}
        >
          <div className="modal-backdrop" onClick={closePost} />
          <div className="modal-dialog">
            <div className="modal-header">
              <div className="modal-author-info">
                <AuthorBadge author={selectedPost.author} size={36} />
                <div>
                  <div className="modal-author-name">
                    {authorName(selectedPost.author)}
                  </div>
                  <div className="modal-author-meta">
                    @{selectedPost.author.username} •{" "}
                    {estimateReadTime(selectedPost.body)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                aria-label="Close modal"
                onClick={closePost}
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <div className="modal-body">
              {notice && (
                <NoticeBar notice={notice} onClose={() => setNotice(null)} />
              )}

              <div
                className="modal-lookbook-banner-wrap"
                style={{ position: "relative" }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={postImage(selectedPost)}
                  alt={selectedPost.title}
                  className="modal-cover-img"
                />
                <span className="badge-premium">Curated Trend Lookbook</span>
                <ProductPins
                  products={selectedPost.taggedProducts}
                  activeProductId={activeProductId}
                  onSelect={setActiveProductId}
                />
              </div>

              <div
                className="modal-tags-row"
                style={{
                  display: "flex",
                  gap: "6px",
                  flexWrap: "wrap",
                  margin: "14px 0",
                }}
              >
                {selectedPost.tags.map((t) => (
                  <span
                    key={t}
                    style={{
                      fontSize: "12px",
                      padding: "3px 10px",
                      backgroundColor: "#f3f4f6",
                      borderRadius: "14px",
                      color: "#374151",
                    }}
                  >
                    #{t}
                  </span>
                ))}
              </div>

              <h2 className="modal-title">{selectedPost.title}</h2>
              <div className="modal-story-subtitle">
                Curated Style Narrative &amp; Creative Direction
              </div>
              {selectedPost.body !== selectedPost.title && (
                <div className="modal-content-text">{selectedPost.body}</div>
              )}

              {/* Shoppable Items tagged in this post: quick-view + zero-click add-to-cart */}
              {selectedPost.taggedProducts.length > 0 && (
                <section
                  className="modal-products-section"
                  aria-label="Shoppable items in this collection"
                >
                  <div className="modal-section-header">
                    <div className="modal-section-title-wrap">
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="#ea580c"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
                        <path d="M3 6h18" />
                        <path d="M16 10a4 4 0 0 1-8 0" />
                      </svg>
                      <h3>Shop Featured Items from Feed</h3>
                    </div>
                    <span className="modal-products-hint">
                      Linked directly to creator posts
                    </span>
                  </div>
                  <ProductQuickView
                    key={selectedPost.id}
                    postId={selectedPost.id}
                    products={selectedPost.taggedProducts}
                    activeProductId={activeProductId}
                    onSelect={setActiveProductId}
                    onRequireLogin={() =>
                      setNotice({
                        message: "Masuk untuk menambahkan produk ke keranjang.",
                        needsLogin: true,
                      })
                    }
                    showHeading={false}
                  />
                </section>
              )}

              {/* Metrics Card */}
              <div className="modal-metrics-card">
                <div className="modal-metric-item">
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3" />
                  </svg>
                  <span>{selectedPost.metrics.likesCount}</span>
                  <span className="subtext">Likes</span>
                </div>
                <div className="modal-metric-divider" />
                <div className="modal-metric-item">
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                  </svg>
                  <span>{selectedPost.metrics.commentsCount}</span>
                  <span className="subtext">Comments</span>
                </div>
                <div className="modal-metric-divider" />
                <div className="modal-metric-item">
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
                    <path d="M3 6h18" />
                    <path d="M16 10a4 4 0 0 1-8 0" />
                  </svg>
                  <span>{selectedPost.taggedProducts.length}</span>
                  <span className="subtext">Products</span>
                </div>
              </div>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="modal-action-btn"
                onClick={() => {
                  navigator.clipboard?.writeText(window.location.href);
                  showToast("Story link copied to clipboard!", "success");
                }}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="18" cy="5" r="3" />
                  <circle cx="6" cy="12" r="3" />
                  <circle cx="18" cy="19" r="3" />
                  <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                  <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                </svg>
                <span>Share Story</span>
              </button>
              <button
                type="button"
                className="btn-continue btn-modal-done"
                onClick={closePost}
              >
                Done Reading
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Alert Floating Container */}
      <div id="toast-container" className="toast-container" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast-item toast-${toast.type} show`}>
            <span className="toast-icon">
              {toast.type === "success" ? (
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                >
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              ) : (
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="16" x2="12" y2="12" />
                  <line x1="12" y1="8" x2="12.01" y2="8" />
                </svg>
              )}
            </span>
            <span className="toast-text">{toast.message}</span>
          </div>
        ))}
      </div>

      <Footer />
    </div>
  );
}
