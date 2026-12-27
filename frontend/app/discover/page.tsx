"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Footer from "../components/Footer";
import {
  Avatar,
  NoticeBar,
  SafeMediaImage,
  type Notice,
} from "../components/FeedShared";
import { useAuth } from "../context/AuthContext";
import {
  authorName,
  errorMessage,
  extractHashtags,
  fetchFeed,
  postImage,
  type FeedPost,
} from "../lib/feedApi";
import "./discover-explore.css";

const DISCOVER_PAGE_SIZE = 18;

type SortKey = "latest" | "likes-desc" | "comments-desc";

interface ExplorePost extends FeedPost {
  tags: string[];
}

function toExplorePost(post: FeedPost): ExplorePost {
  return {
    ...post,
    tags: extractHashtags(post.caption),
  };
}

function hasVisualMedia(post: FeedPost): boolean {
  return Boolean(
    post.mediaUrl?.trim() ||
      post.thumbnailUrl?.trim() ||
      post.taggedProducts.length > 0,
  );
}

function DiscoverPageContent({
  initialQuery,
  initialPostId,
}: {
  initialQuery: string;
  initialPostId: string | null;
}) {
  const router = useRouter();
  const { status } = useAuth();
  const [posts, setPosts] = useState<ExplorePost[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [activeTag, setActiveTag] = useState("all");
  const [shoppableOnly, setShoppableOnly] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>("latest");
  const [notice, setNotice] = useState<Notice | null>(null);

  const sentinelRef = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!initialPostId) return;
    router.replace(`/posts/${encodeURIComponent(initialPostId)}`);
  }, [initialPostId, router]);

  useEffect(() => {
    if (status === "loading" || initialPostId) return;
    let cancelled = false;
    (async () => {
      try {
        const page = await fetchFeed({
          feedType: "for_you",
          limit: DISCOVER_PAGE_SIZE,
        });
        if (cancelled) return;
        setPosts(page.data.map(toExplorePost));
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
            "Gagal memuat halaman Discover. Periksa koneksi lalu coba lagi.",
          ),
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [status, reloadKey, initialPostId]);

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore || loading || error) return;
    setLoadingMore(true);
    try {
      const page = await fetchFeed({
        feedType: "for_you",
        cursor: nextCursor,
        limit: DISCOVER_PAGE_SIZE,
      });
      setPosts((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        return [
          ...prev,
          ...page.data.filter((item) => !seen.has(item.id)).map(toExplorePost),
        ];
      });
      setNextCursor(page.nextCursor);
      setHasMore(page.hasMore);
    } catch (caught) {
      setNotice({
        message: errorMessage(caught, "Gagal memuat postingan lainnya."),
        needsLogin: false,
      });
    } finally {
      setLoadingMore(false);
    }
  }, [nextCursor, loadingMore, loading, error]);

  useEffect(() => {
    loadMoreRef.current = () => {
      void loadMore();
    };
  }, [loadMore]);

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore || loading) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          loadMoreRef.current();
        }
      },
      { rootMargin: "380px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loading, posts.length]);

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    posts.forEach((post) => {
      post.tags.forEach((tag) => {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      });
    });
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([tag]) => tag);
  }, [posts]);

  const filteredPosts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const matched = posts.filter((post) => {
      if (shoppableOnly && post.taggedProducts.length === 0) return false;
      if (activeTag !== "all" && !post.tags.includes(activeTag)) return false;
      if (!query) return true;
      return (
        (post.caption ?? "").toLowerCase().includes(query) ||
        post.author.username.toLowerCase().includes(query) ||
        (post.author.displayName ?? "").toLowerCase().includes(query) ||
        post.tags.some((tag) => tag.includes(query)) ||
        post.taggedProducts.some((tp) =>
          tp.product.name.toLowerCase().includes(query),
        )
      );
    });

    if (sortBy === "likes-desc") {
      return [...matched].sort(
        (a, b) => b.metrics.likesCount - a.metrics.likesCount,
      );
    }
    if (sortBy === "comments-desc") {
      return [...matched].sort(
        (a, b) => b.metrics.commentsCount - a.metrics.commentsCount,
      );
    }
    return matched;
  }, [posts, activeTag, searchQuery, shoppableOnly, sortBy]);

  const hasActiveFilter =
    searchQuery.trim() !== "" || activeTag !== "all" || shoppableOnly;

  const resetFilters = () => {
    setSearchQuery("");
    setActiveTag("all");
    setShoppableOnly(false);
  };

  const retryLoad = () => {
    setLoading(true);
    setError("");
    setReloadKey((key) => key + 1);
  };

  return (
    <div className="dx-shell">
      <div className="dx-sticky-bar">
        <div className="dx-sticky-inner">
          <div className="dx-top-row">
            <h1 className="dx-title">Explore</h1>

            <div className="dx-search-wrap">
              <span className="dx-search-icon" aria-hidden="true">
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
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
                className="dx-search-input"
                placeholder="Cari caption, #hashtag, produk, atau @kreator..."
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                autoComplete="off"
                aria-label="Cari postingan di Explore"
              />
              {searchQuery && (
                <button
                  type="button"
                  className="dx-clear-btn"
                  onClick={() => setSearchQuery("")}
                  aria-label="Hapus pencarian"
                >
                  <svg
                    width="14"
                    height="14"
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
              )}
            </div>

            <div className="dx-controls-right">
              <button
                type="button"
                className={`dx-shop-filter-btn ${shoppableOnly ? "active" : ""}`}
                onClick={() => setShoppableOnly((prev) => !prev)}
                aria-pressed={shoppableOnly}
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
                <span>Ada Produk</span>
              </button>

              <div className="dx-sort-select-wrap">
                <select
                  id="discover-sort-select"
                  className="dx-sort-select"
                  value={sortBy}
                  onChange={(event) => setSortBy(event.target.value as SortKey)}
                  aria-label="Urutkan postingan"
                >
                  <option value="latest">Terbaru</option>
                  <option value="likes-desc">Terpopuler</option>
                  <option value="comments-desc">Paling Ramai</option>
                </select>
                <span className="dx-sort-chevron" aria-hidden="true">
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </span>
              </div>
            </div>
          </div>

          <div
            className="dx-tags-strip"
            role="tablist"
            aria-label="Filter hashtag"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTag === "all"}
              className={`dx-tag-pill ${activeTag === "all" ? "active" : ""}`}
              onClick={() => setActiveTag("all")}
            >
              Semua
            </button>
            {allTags.map((tag) => (
              <button
                key={tag}
                type="button"
                role="tab"
                aria-selected={activeTag === tag}
                className={`dx-tag-pill ${activeTag === tag ? "active" : ""}`}
                onClick={() => setActiveTag(tag)}
              >
                #{tag}
              </button>
            ))}
          </div>
        </div>
      </div>

      <main className="dx-main">
        {notice && (
          <NoticeBar notice={notice} onClose={() => setNotice(null)} floating />
        )}

        {!loading && !error && (
          <div className="dx-meta-row">
            <span>
              Menampilkan {filteredPosts.length} postingan
              {activeTag !== "all" ? ` untuk #${activeTag}` : ""}
              {shoppableOnly ? " dengan produk" : ""}
            </span>
            {hasActiveFilter && (
              <button
                type="button"
                className="dx-reset-inline"
                onClick={resetFilters}
              >
                Reset Filter
              </button>
            )}
          </div>
        )}

        {loading && (
          <div className="dx-grid" aria-hidden="true">
            {[0, 1, 2, 3, 4, 5].map((idx) => (
              <div key={idx} className="dx-skel-tile" />
            ))}
          </div>
        )}

        {!loading && error && (
          <div className="dx-state-card" role="alert">
            <h2>Gagal memuat Discover</h2>
            <p>{error}</p>
            <button
              type="button"
              className="dx-btn-primary"
              onClick={retryLoad}
            >
              Coba Lagi
            </button>
          </div>
        )}

        {!loading && !error && filteredPosts.length === 0 && (
          <div className="dx-state-card">
            <h2>
              {posts.length === 0
                ? "Belum ada postingan"
                : "Postingan tidak ditemukan"}
            </h2>
            <p>
              {posts.length === 0
                ? "Postingan terbaru dari komunitas dan merchant akan tampil di sini."
                : "Coba ubah kata kunci pencarian atau matikan filter aktif."}
            </p>
            {hasActiveFilter && (
              <button
                type="button"
                className="dx-btn-primary"
                onClick={resetFilters}
              >
                Tampilkan Semua
              </button>
            )}
          </div>
        )}

        {!loading && !error && filteredPosts.length > 0 && (
          <section className="dx-grid" aria-label="Galeri postingan Explore">
            {filteredPosts.map((post, idx) => {
              const name = authorName(post.author);
              return (
                <article key={post.id} className="dx-tile">
                  <Link
                    href={`/posts/${encodeURIComponent(post.id)}`}
                    className="dx-tile-link"
                    aria-label={`Buka postingan ${name}`}
                  >
                    {hasVisualMedia(post) ? (
                      <SafeMediaImage
                        className="dx-tile-img"
                        src={postImage(post)}
                        fallbackSrc={
                          post.taggedProducts[0]?.product.thumbnail || undefined
                        }
                        alt={post.caption || `Postingan ${name}`}
                        fallbackLabel={
                          post.taggedProducts[0]?.product.name ||
                          post.caption ||
                          name
                        }
                        loading={idx < 6 ? "eager" : "lazy"}
                      />
                    ) : (
                      <span className="dx-tile-quote">{post.caption}</span>
                    )}
                  </Link>

                  {post.taggedProducts.length > 0 && (
                    <div className="dx-tile-top">
                      <span className="dx-tile-bag-pill">
                        <svg
                          width="12"
                          height="12"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                          <line x1="3" y1="6" x2="21" y2="6" />
                          <path d="M16 10a4 4 0 0 1-8 0" />
                        </svg>
                        <span>{post.taggedProducts.length} produk</span>
                      </span>
                    </div>
                  )}

                  <div className="dx-tile-scrim">
                    {post.caption && (
                      <p className="dx-tile-caption">{post.caption}</p>
                    )}
                    <div className="dx-tile-foot">
                      <span className="dx-tile-author">
                        <Avatar
                          className="dx-tile-avatar"
                          avatarUrl={post.author.avatarUrl}
                          label={name}
                        />
                        <span className="dx-tile-handle">
                          @{post.author.username}
                        </span>
                      </span>
                      <span className="dx-tile-stats">
                        <span className="dx-tile-stat">
                          <svg
                            width="13"
                            height="13"
                            viewBox="0 0 24 24"
                            fill={
                              post.userContext.isLiked ? "#fb7185" : "none"
                            }
                            stroke={
                              post.userContext.isLiked
                                ? "#fb7185"
                                : "currentColor"
                            }
                            strokeWidth="2.2"
                            aria-hidden="true"
                          >
                            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                          </svg>
                          <span>{post.metrics.likesCount}</span>
                        </span>
                        <span className="dx-tile-stat">
                          <svg
                            width="13"
                            height="13"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            aria-hidden="true"
                          >
                            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                          </svg>
                          <span>{post.metrics.commentsCount}</span>
                        </span>
                      </span>
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        )}

        {!loading && !error && hasMore && (
          <div ref={sentinelRef} className="dx-sentinel">
            <button
              type="button"
              className="dx-btn-secondary"
              onClick={() => void loadMore()}
              disabled={loadingMore}
            >
              {loadingMore
                ? "Memuat postingan lainnya..."
                : "Muat Lebih Banyak"}
            </button>
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
}

function DiscoverRoute() {
  const searchParams = useSearchParams();
  const initialQuery = searchParams.get("q") ?? "";
  const initialPostId = searchParams.get("post");
  return (
    <DiscoverPageContent
      key={`${initialQuery}:${initialPostId ?? ""}`}
      initialQuery={initialQuery}
      initialPostId={initialPostId}
    />
  );
}

export default function DiscoverPage() {
  return (
    <Suspense fallback={<div className="dx-shell" />}>
      <DiscoverRoute />
    </Suspense>
  );
}
