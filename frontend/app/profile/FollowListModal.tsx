"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ApiError,
  fetchFollowers,
  fetchFollowing,
  followUser,
  unfollowUser,
  type FollowListResponse,
  type FollowUserSummaryDto,
} from "../lib/api";
import "./follow-modal.css";

const FALLBACK_AVATAR = "/images/avatar.jpg";
const PAGE_LIMIT = 20;
const SKELETON_ROWS = [0, 1, 2, 3, 4];

function safeAvatarSrc(url: string | null | undefined): string {
  if (!url) return FALLBACK_AVATAR;
  const trimmed = url.trim();
  if (/^(https?:\/\/|\/)/i.test(trimmed)) return trimmed;
  return FALLBACK_AVATAR;
}

export type FollowModalTab = "followers" | "following";

interface FollowListModalProps {
  userId: string;
  username: string;
  displayName: string;
  initialTab: FollowModalTab;
  followersCount: number;
  followingCount: number;
  isOwnProfile: boolean;
  isAuthenticated: boolean;
  currentUserId: string | null;
  onClose: () => void;
  onFollowingDelta?: (delta: 1 | -1) => void;
  onFeedback?: (message: string) => void;
}

export default function FollowListModal({
  userId,
  username,
  displayName,
  initialTab,
  followersCount,
  followingCount,
  isOwnProfile,
  isAuthenticated,
  currentUserId,
  onClose,
  onFollowingDelta,
  onFeedback,
}: FollowListModalProps) {
  const [activeTab, setActiveTab] = useState<FollowModalTab>(initialTab);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [items, setItems] = useState<FollowUserSummaryDto[]>([]);
  const [pagination, setPagination] = useState<
    FollowListResponse["pagination"] | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [pendingFollowIds, setPendingFollowIds] = useState<
    Record<string, boolean>
  >({});
  const [retryTick, setRetryTick] = useState(0);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
      previouslyFocused?.focus();
    };
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    const seq = ++requestSeqRef.current;

    const loadFirstPage = async () => {
      try {
        const res =
          activeTab === "followers"
            ? await fetchFollowers(userId, 1, PAGE_LIMIT)
            : await fetchFollowing(userId, 1, PAGE_LIMIT);
        if (cancelled || requestSeqRef.current !== seq) return;
        setItems(res.items);
        setPagination(res.pagination);
        setError(null);
        setLoadMoreError(null);
        setStatus("ready");
      } catch (err) {
        if (cancelled || requestSeqRef.current !== seq) return;
        const msg =
          err instanceof ApiError
            ? err.message
            : activeTab === "followers"
              ? "Gagal memuat daftar pengikut."
              : "Gagal memuat daftar diikuti.";
        setError(msg);
        setStatus("error");
      }
    };

    void loadFirstPage();
    return () => {
      cancelled = true;
    };
  }, [userId, activeTab, retryTick]);

  const handleTabChange = (nextTab: FollowModalTab) => {
    if (nextTab === activeTab) return;
    requestSeqRef.current += 1;
    setActiveTab(nextTab);
    setStatus("loading");
    setItems([]);
    setPagination(null);
    setError(null);
    setLoadMoreError(null);
    setIsLoadingMore(false);
  };

  const handleRetry = () => {
    setStatus("loading");
    setError(null);
    setLoadMoreError(null);
    setRetryTick((n) => n + 1);
  };

  const handleLoadMore = async () => {
    if (
      isLoadingMore ||
      !pagination ||
      pagination.page >= pagination.totalPages
    ) {
      return;
    }

    const nextPage = pagination.page + 1;
    const seq = requestSeqRef.current;
    setIsLoadingMore(true);
    setLoadMoreError(null);

    try {
      const res =
        activeTab === "followers"
          ? await fetchFollowers(userId, nextPage, PAGE_LIMIT)
          : await fetchFollowing(userId, nextPage, PAGE_LIMIT);
      if (requestSeqRef.current !== seq) return;

      setItems((prev) => {
        const seen = new Set(prev.map((u) => u.id));
        const merged = [...prev];
        for (const item of res.items) {
          if (!seen.has(item.id)) {
            seen.add(item.id);
            merged.push(item);
          }
        }
        return merged;
      });
      setPagination(res.pagination);
    } catch (err) {
      if (requestSeqRef.current !== seq) return;
      const msg =
        err instanceof ApiError
          ? err.message
          : "Gagal memuat halaman berikutnya.";
      setLoadMoreError(msg);
    } finally {
      if (requestSeqRef.current === seq) {
        setIsLoadingMore(false);
      }
    }
  };

  const handleToggleRowFollow = async (target: FollowUserSummaryDto) => {
    if (
      !isAuthenticated ||
      target.id === currentUserId ||
      pendingFollowIds[target.id]
    ) {
      return;
    }

    const previousFollowing = target.isFollowing;
    const nextFollowing = !previousFollowing;

    setPendingFollowIds((prev) => ({ ...prev, [target.id]: true }));
    setItems((prev) =>
      prev.map((item) =>
        item.id === target.id ? { ...item, isFollowing: nextFollowing } : item,
      ),
    );

    try {
      const res = nextFollowing
        ? await followUser(target.id)
        : await unfollowUser(target.id);

      setItems((prev) =>
        prev.map((item) =>
          item.id === target.id
            ? { ...item, isFollowing: res.isFollowing }
            : item,
        ),
      );

      if (isOwnProfile && res.isFollowing !== previousFollowing) {
        onFollowingDelta?.(res.isFollowing ? 1 : -1);
      }

      onFeedback?.(
        res.isFollowing
          ? `Anda sekarang mengikuti ${target.displayName}.`
          : `Berhenti mengikuti ${target.displayName}.`,
      );
    } catch (err) {
      setItems((prev) =>
        prev.map((item) =>
          item.id === target.id
            ? { ...item, isFollowing: previousFollowing }
            : item,
        ),
      );
      const msg =
        err instanceof ApiError
          ? err.message
          : "Gagal memperbarui status follow.";
      onFeedback?.(msg);
    } finally {
      setPendingFollowIds((prev) => {
        const next = { ...prev };
        delete next[target.id];
        return next;
      });
    }
  };

  const hasMore =
    pagination !== null && pagination.page < pagination.totalPages;
  const totalLabel =
    pagination !== null
      ? pagination.total
      : activeTab === "followers"
        ? followersCount
        : followingCount;

  return (
    <div
      className="fm-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        className="fm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="follow-modal-title"
        tabIndex={-1}
      >
        <div className="fm-header">
          <div className="fm-header-copy">
            <h2 id="follow-modal-title" className="fm-title">
              {displayName}
            </h2>
            <span className="fm-subtitle">@{username}</span>
          </div>
          <button
            type="button"
            className="fm-close-btn"
            onClick={onClose}
            aria-label="Tutup modal"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div
          className="fm-tabs"
          role="tablist"
          aria-label="Pilih daftar followers atau following"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "followers"}
            className={`fm-tab ${activeTab === "followers" ? "active" : ""}`}
            onClick={() => handleTabChange("followers")}
          >
            <span>Followers</span>
            <span className="fm-tab-count">{followersCount}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "following"}
            className={`fm-tab ${activeTab === "following" ? "active" : ""}`}
            onClick={() => handleTabChange("following")}
          >
            <span>Following</span>
            <span className="fm-tab-count">{followingCount}</span>
          </button>
        </div>

        <div className="fm-body">
          {status === "loading" ? (
            <div
              className="fm-skeleton-list"
              aria-busy="true"
              aria-label="Memuat daftar pengguna"
            >
              {SKELETON_ROWS.map((idx) => (
                <div className="fm-skeleton-row" key={idx}>
                  <div className="fm-skeleton-avatar" />
                  <div className="fm-skeleton-lines">
                    <div className="fm-skeleton-line fm-skeleton-line-lg" />
                    <div className="fm-skeleton-line fm-skeleton-line-sm" />
                  </div>
                </div>
              ))}
            </div>
          ) : status === "error" ? (
            <div className="fm-state-box fm-state-error" role="alert">
              <p className="fm-state-title">Gagal memuat data</p>
              <p className="fm-state-desc">
                {error ?? "Terjadi kesalahan saat menghubungi server."}
              </p>
              <button
                type="button"
                className="fm-retry-btn"
                onClick={handleRetry}
              >
                Coba Lagi
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="fm-state-box">
              <div className="fm-empty-icon" aria-hidden="true">
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                  <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
              </div>
              <p className="fm-state-title">
                {activeTab === "followers"
                  ? "Belum ada pengikut"
                  : "Belum mengikuti siapa pun"}
              </p>
              <p className="fm-state-desc">
                {activeTab === "followers"
                  ? `@${username} belum memiliki pengikut saat ini.`
                  : `@${username} belum mengikuti akun lain saat ini.`}
              </p>
            </div>
          ) : (
            <>
              <ul className="fm-list">
                {items.map((person) => {
                  const isSelf = currentUserId === person.id;
                  const isPending = Boolean(pendingFollowIds[person.id]);
                  const profileHref = `/profile?username=${encodeURIComponent(person.username)}`;

                  return (
                    <li className="fm-row" key={person.id}>
                      <Link
                        href={profileHref}
                        onClick={onClose}
                        className="fm-user-link"
                      >
                        <img
                          src={safeAvatarSrc(person.avatarUrl)}
                          alt={`Avatar ${person.displayName}`}
                          className="fm-avatar"
                          onError={(event) => {
                            const img = event.currentTarget;
                            if (img.dataset.fallbackApplied) return;
                            img.dataset.fallbackApplied = "1";
                            img.src = FALLBACK_AVATAR;
                          }}
                        />
                        <div className="fm-user-meta">
                          <div className="fm-name-row">
                            <span className="fm-display-name">
                              {person.displayName}
                            </span>
                            {person.isVerified ? (
                              <span
                                className="fm-verified-badge"
                                title="Verified account"
                              >
                                Verified
                              </span>
                            ) : null}
                          </div>
                          <span className="fm-username">
                            @{person.username}
                          </span>
                          {person.bio ? (
                            <span className="fm-bio">{person.bio}</span>
                          ) : null}
                        </div>
                      </Link>

                      {isAuthenticated && !isSelf ? (
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => void handleToggleRowFollow(person)}
                          className={`fm-follow-btn ${
                            person.isFollowing ? "following" : ""
                          }`}
                        >
                          {isPending
                            ? "..."
                            : person.isFollowing
                              ? "Following"
                              : "Follow"}
                        </button>
                      ) : (
                        <Link
                          href={profileHref}
                          onClick={onClose}
                          className="fm-view-link"
                          aria-label={`Lihat profil ${person.displayName}`}
                        >
                          Profil
                        </Link>
                      )}
                    </li>
                  );
                })}
              </ul>

              {loadMoreError ? (
                <div className="fm-inline-error" role="alert">
                  <span>{loadMoreError}</span>
                  <button
                    type="button"
                    className="fm-inline-retry"
                    onClick={() => void handleLoadMore()}
                  >
                    Coba lagi
                  </button>
                </div>
              ) : null}

              <div className="fm-footer">
                <span className="fm-footer-meta">
                  Menampilkan {items.length} dari {totalLabel}{" "}
                  {activeTab === "followers" ? "pengikut" : "diikuti"}
                </span>

                {hasMore ? (
                  <button
                    type="button"
                    disabled={isLoadingMore}
                    onClick={() => void handleLoadMore()}
                    className="fm-load-more-btn"
                  >
                    {isLoadingMore ? "Memuat..." : "Muat lebih banyak"}
                  </button>
                ) : null}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
