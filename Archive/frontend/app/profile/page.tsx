"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Suspense,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import Footer from "../components/Footer";
import { useAuth } from "../context/AuthContext";
import {
  ApiError,
  fetchMyProfile,
  fetchUserProfile,
  followUser,
  unfollowUser,
  updateMyProfile,
  type UserProfileDto,
} from "../lib/api";

const FALLBACK_AVATAR = "/images/avatar.jpg";
const FALLBACK_COVER = "/images/cover.jpg";

function formatPostDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function ProfilePageInner() {
  const { status: authStatus, user } = useAuth();
  const searchParams = useSearchParams();
  const usernameParam = searchParams.get("username")?.trim() || null;

  const [profile, setProfile] = useState<UserProfileDto | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [activeTab, setActiveTab] = useState<"posts" | "shop" | "about">(
    "posts",
  );
  const [sortBy, setSortBy] = useState<"popular" | "recent" | "liked">(
    "popular",
  );
  const [isTogglingFollow, setIsTogglingFollow] = useState(false);

  const [editOpen, setEditOpen] = useState(false);
  const [editDisplayName, setEditDisplayName] = useState("");
  const [editBio, setEditBio] = useState("");
  const [editAvatarUrl, setEditAvatarUrl] = useState("");
  const [editCoverUrl, setEditCoverUrl] = useState("");
  const [editError, setEditError] = useState("");
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 3200);
    return () => clearTimeout(t);
  }, [feedback]);

  const currentUsername = user?.username ?? null;

  useEffect(() => {
    if (authStatus === "loading") return;

    let cancelled = false;

    const run = async () => {
      if (!usernameParam && authStatus === "guest") {
        if (cancelled) return;
        setProfile(null);
        setError(null);
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      setError(null);
      try {
        let data: UserProfileDto;
        if (usernameParam) {
          data = await fetchUserProfile(usernameParam);
        } else if (currentUsername) {
          try {
            data = await fetchUserProfile(currentUsername);
          } catch {
            data = await fetchMyProfile();
          }
        } else {
          data = await fetchMyProfile();
        }
        if (cancelled) return;
        setProfile(data);
      } catch (err) {
        if (cancelled) return;
        const msg =
          err instanceof ApiError
            ? err.message
            : "Gagal memuat profil pengguna.";
        setError(msg);
        setProfile(null);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [authStatus, usernameParam, currentUsername, reloadTick]);

  const openEditModal = () => {
    if (!profile) return;
    setEditDisplayName(profile.displayName || "");
    setEditBio(profile.bio || "");
    setEditAvatarUrl(profile.avatarUrl || "");
    setEditCoverUrl(profile.coverPhotoUrl || "");
    setEditError("");
    setEditOpen(true);
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (isSavingProfile) return;

    const trimmedName = editDisplayName.trim();
    if (trimmedName.length < 2) {
      setEditError("Display name minimal 2 karakter.");
      return;
    }

    setIsSavingProfile(true);
    setEditError("");
    try {
      const updated = await updateMyProfile({
        displayName: trimmedName,
        bio: editBio.trim() ? editBio.trim() : null,
        avatarUrl: editAvatarUrl.trim() ? editAvatarUrl.trim() : null,
        coverPhotoUrl: editCoverUrl.trim() ? editCoverUrl.trim() : null,
      });
      setProfile(updated);
      setEditOpen(false);
      setFeedback("Profil berhasil diperbarui!");
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "Gagal menyimpan perubahan profil.";
      setEditError(msg);
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleToggleFollow = async () => {
    if (!profile || profile.isOwnProfile || isTogglingFollow) return;
    if (authStatus !== "authenticated") {
      setFeedback("Silakan login terlebih dahulu untuk mengikuti pengguna ini.");
      return;
    }

    const previousFollowing = profile.isFollowing;
    const previousCount = profile.followersCount;
    const nextFollowing = !previousFollowing;
    const optimisticCount = Math.max(
      0,
      previousCount + (nextFollowing ? 1 : -1),
    );

    // Optimistic update
    setProfile((prev) =>
      prev
        ? {
            ...prev,
            isFollowing: nextFollowing,
            followersCount: optimisticCount,
          }
        : prev,
    );
    setIsTogglingFollow(true);

    try {
      const res = nextFollowing
        ? await followUser(profile.id)
        : await unfollowUser(profile.id);
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              isFollowing: res.isFollowing,
              followersCount: res.followersCount,
            }
          : prev,
      );
      setFeedback(
        res.isFollowing
          ? `Anda sekarang mengikuti ${profile.displayName}.`
          : `Berhenti mengikuti ${profile.displayName}.`,
      );
    } catch (err) {
      // Roll back optimistic state on failure
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              isFollowing: previousFollowing,
              followersCount: previousCount,
            }
          : prev,
      );
      const msg =
        err instanceof ApiError
          ? err.message
          : "Gagal memperbarui status follow.";
      setFeedback(msg);
    } finally {
      setIsTogglingFollow(false);
    }
  };

  const sortedPosts = useMemo(() => {
    if (!profile) return [];
    return [...profile.posts].sort((a, b) => {
      if (sortBy === "popular" || sortBy === "liked") {
        return b.likesCount - a.likesCount;
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [profile, sortBy]);

  if (authStatus === "loading" || isLoading) {
    return (
      <div className="profile-page-body flex-1 flex flex-col">
        <main className="creator-profile-container flex-1">
          <div className="animate-pulse space-y-6 py-6">
            <div className="h-56 w-full rounded-2xl bg-slate-200" />
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-2">
                <div className="h-7 w-48 rounded-lg bg-slate-200" />
                <div className="h-4 w-64 rounded-lg bg-slate-200" />
              </div>
              <div className="h-16 w-full rounded-xl bg-slate-200 sm:w-80" />
            </div>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <div className="h-64 rounded-2xl bg-slate-200" />
              <div className="h-64 rounded-2xl bg-slate-200" />
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  if (!usernameParam && authStatus === "guest") {
    return (
      <div className="profile-page-body flex-1 flex flex-col">
        <main className="creator-profile-container flex-1 flex items-center justify-center py-16">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
            <h1 className="text-xl font-bold text-slate-900">
              Sign in to view your profile
            </h1>
            <p className="mt-2 text-sm text-slate-500">
              Masuk ke akun SocMark Anda untuk melihat dan mengedit profil,
              postingan, serta daftar pengikut.
            </p>
            <div className="mt-6 flex items-center justify-center gap-3">
              <Link
                href="/login"
                className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700"
              >
                Sign In
              </Link>
              <Link
                href="/register"
                className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                Create Account
              </Link>
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="profile-page-body flex-1 flex flex-col">
        <main className="creator-profile-container flex-1 flex items-center justify-center py-16">
          <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
            <h1 className="text-lg font-bold text-slate-900">
              Profil tidak dapat dimuat
            </h1>
            <p className="mt-2 text-sm text-rose-600">
              {error ?? "Pengguna tidak ditemukan."}
            </p>
            <div className="mt-5 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setReloadTick((n) => n + 1)}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
              >
                Coba Lagi
              </button>
              <Link
                href="/"
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Kembali ke Beranda
              </Link>
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  const isOwnProfile =
    profile.isOwnProfile || (Boolean(user) && user?.id === profile.id);

  return (
    <div className="profile-page-body flex-1 flex flex-col">
      {feedback && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-20 right-4 z-50 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-900 shadow-md"
        >
          {feedback}
        </div>
      )}

      <main className="creator-profile-container flex-1">
        {/* Profile Banner & Header Card */}
        <section
          className="creator-header-section"
          aria-label="Creator Profile Information"
        >
          {/* Cover Banner */}
          <div className="cover-wrapper">
            <img
              src={profile.coverPhotoUrl || FALLBACK_COVER}
              alt={`${profile.displayName} cover banner`}
              className="creator-cover-image"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = FALLBACK_COVER;
              }}
            />
            <div className="creator-avatar-container">
              <img
                src={profile.avatarUrl || FALLBACK_AVATAR}
                alt={`Avatar of ${profile.displayName}`}
                className="creator-avatar-img"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = FALLBACK_AVATAR;
                }}
              />
            </div>
          </div>

          {/* Creator Details and Metrics Row */}
          <div className="creator-details-row">
            {/* Identity info */}
            <div className="creator-identity">
              <div className="creator-name-row flex flex-wrap items-center gap-2">
                <h1 className="creator-name">{profile.displayName}</h1>
                {profile.isVerified && (
                  <span
                    className="inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700 border border-indigo-200"
                    title="Verified account"
                  >
                    Verified
                  </span>
                )}
              </div>

              <div className="creator-meta-info flex flex-wrap items-center gap-2">
                <span className="creator-role">@{profile.username}</span>
                {profile.creatorProfile &&
                  profile.creatorProfile.contentNiche.length > 0 && (
                    <span className="text-xs text-slate-500">
                      • {profile.creatorProfile.contentNiche.join(", ")}
                    </span>
                  )}
                {profile.shop && (
                  <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-200">
                    Shop: {profile.shop.shopName}
                  </span>
                )}
              </div>

              {profile.bio && (
                <p className="mt-2 max-w-xl text-sm text-slate-600 leading-relaxed">
                  {profile.bio}
                </p>
              )}

              {/* Action Buttons */}
              <div className="mt-4 flex flex-wrap items-center gap-2.5">
                {isOwnProfile ? (
                  <button
                    type="button"
                    onClick={openEditModal}
                    className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-indigo-700"
                  >
                    Edit Profile
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={isTogglingFollow}
                      onClick={() => void handleToggleFollow()}
                      className={`rounded-xl px-4 py-2 text-xs font-bold transition disabled:opacity-50 ${
                        profile.isFollowing
                          ? "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                          : "bg-indigo-600 text-white hover:bg-indigo-700"
                      }`}
                    >
                      {profile.isFollowing ? "Following" : "Follow"}
                    </button>
                    <Link
                      href={`/chat?recipientId=${encodeURIComponent(profile.id)}`}
                      className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 transition hover:bg-slate-50"
                    >
                      Message
                    </Link>
                  </>
                )}
              </div>
            </div>

            {/* Stats Card */}
            <aside
              className="creator-stats-card"
              aria-label="Creator Statistics"
            >
              <div className="stat-box">
                <div className="stat-content">
                  <span className="stat-number">{profile.followersCount}</span>
                  <span className="stat-label">followers</span>
                </div>
              </div>

              <div className="stat-divider" aria-hidden="true" />

              <div className="stat-box">
                <div className="stat-content">
                  <span className="stat-number">{profile.followingCount}</span>
                  <span className="stat-label">following</span>
                </div>
              </div>

              <div className="stat-divider" aria-hidden="true" />

              <div className="stat-box">
                <div className="stat-content">
                  <span className="stat-number">{profile.postsCount}</span>
                  <span className="stat-label">posts</span>
                </div>
              </div>

              <div className="stat-divider" aria-hidden="true" />

              <div className="stat-box">
                <div className="stat-content">
                  <span className="stat-number">{profile.totalLikes}</span>
                  <span className="stat-label">likes</span>
                </div>
              </div>
            </aside>
          </div>
        </section>

        {/* Navigation Tabs & Sort Filter Bar */}
        <nav
          className="feed-control-bar"
          aria-label="Profile navigation and filters"
        >
          <div className="tab-pill-group" role="tablist">
            <button
              type="button"
              className={`tab-item ${activeTab === "posts" ? "active" : ""}`}
              role="tab"
              aria-selected={activeTab === "posts"}
              onClick={() => setActiveTab("posts")}
            >
              Posts ({profile.postsCount})
            </button>
            <div className="tab-vertical-divider" aria-hidden="true" />
            <button
              type="button"
              className={`tab-item ${activeTab === "shop" ? "active" : ""}`}
              role="tab"
              aria-selected={activeTab === "shop"}
              onClick={() => setActiveTab("shop")}
            >
              Shop
            </button>
            <div className="tab-vertical-divider" aria-hidden="true" />
            <button
              type="button"
              className={`tab-item ${activeTab === "about" ? "active" : ""}`}
              role="tab"
              aria-selected={activeTab === "about"}
              onClick={() => setActiveTab("about")}
            >
              About
            </button>
          </div>

          {activeTab === "posts" && (
            <div className="sort-dropdown-container">
              <label htmlFor="sort-select" className="sort-label">
                Sort by:
              </label>
              <div className="sort-select-wrapper">
                <select
                  id="sort-select"
                  className="sort-select"
                  value={sortBy}
                  onChange={(e) =>
                    setSortBy(
                      e.target.value as "popular" | "recent" | "liked",
                    )
                  }
                  aria-label="Sort posts by"
                >
                  <option value="popular">Most popular</option>
                  <option value="recent">Most recent</option>
                  <option value="liked">Most liked</option>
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
          )}
        </nav>

        {/* Tab Content */}
        {activeTab === "posts" && (
          <section className="feed-grid-section" aria-label="Creator posts">
            {sortedPosts.length === 0 ? (
              <div className="col-span-full rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
                Belum ada postingan dari {profile.displayName}.
              </div>
            ) : (
              sortedPosts.map((post) => (
                <article
                  className="feed-card"
                  id={`post-card-${post.id}`}
                  key={post.id}
                >
                  <div className="card-media-wrapper">
                    <img
                      src={post.thumbnailUrl || post.mediaUrl}
                      alt={post.caption || "Creator post"}
                      className="card-image"
                    />
                    {post.mediaType === "VIDEO" && (
                      <span className="badge-premium">Video</span>
                    )}
                  </div>

                  <div className="card-content">
                    <div className="card-header-row">
                      <h2 className="card-title">
                        {post.caption
                          ? post.caption.slice(0, 60)
                          : "Shoppable Post"}
                      </h2>
                      <time className="card-timestamp">
                        {formatPostDate(post.createdAt)}
                      </time>
                    </div>
                    {post.caption && (
                      <p className="card-excerpt">{post.caption}</p>
                    )}
                    <div className="card-footer-metrics">
                      <span className="card-metric-btn">
                        <span className="count">{post.likesCount}</span>
                        <span className="metric-text">likes</span>
                      </span>
                      <span className="card-metric-btn">
                        <span className="count">{post.commentsCount}</span>
                        <span className="metric-text">comments</span>
                      </span>
                      <span className="card-metric-btn">
                        <span className="count">{post.sharesCount}</span>
                        <span className="metric-text">shares</span>
                      </span>
                    </div>
                  </div>
                </article>
              ))
            )}
          </section>
        )}

        {activeTab === "shop" && (
          <section className="py-6" aria-label="Merchant Shop Information">
            {profile.shop ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">
                      {profile.shop.shopName}
                    </h2>
                    <p className="text-xs text-slate-500">
                      @{profile.shop.slug}
                    </p>
                    {profile.shop.description && (
                      <p className="mt-2 text-sm text-slate-600">
                        {profile.shop.description}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-4 text-sm">
                    <div className="rounded-xl bg-amber-50 px-3.5 py-2 text-center border border-amber-200">
                      <span className="block font-bold text-amber-900">
                        {profile.shop.ratingAvg?.toFixed(2) ?? "5.00"} ★
                      </span>
                      <span className="text-[11px] text-amber-700">
                        {profile.shop.reviewCount ?? 0} reviews
                      </span>
                    </div>
                    <Link
                      href="/discover"
                      className="rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-indigo-700"
                    >
                      Explore Catalog
                    </Link>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
                Pengguna ini belum memiliki toko aktif.
              </div>
            )}
          </section>
        )}

        {activeTab === "about" && (
          <section className="py-6" aria-label="About User">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-xs">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Bio</h2>
                <p className="mt-1 text-sm text-slate-600">
                  {profile.bio || "Belum ada bio."}
                </p>
              </div>
              {profile.creatorProfile && (
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Creator Details
                  </h3>
                  <p className="mt-1 text-xs text-slate-600">
                    Niche:{" "}
                    {profile.creatorProfile.contentNiche.join(", ") || "-"}
                  </p>
                  {profile.creatorProfile.portfolioUrl &&
                    /^https?:\/\//i.test(
                      profile.creatorProfile.portfolioUrl,
                    ) && (
                      <a
                        href={profile.creatorProfile.portfolioUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1 inline-block text-xs font-semibold text-indigo-600 hover:underline"
                      >
                        {profile.creatorProfile.portfolioUrl}
                      </a>
                    )}
                </div>
              )}
              <div className="text-xs text-slate-400">
                Bergabung sejak {formatPostDate(profile.createdAt)}
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Edit Profile Modal */}
      {editOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-base font-bold text-slate-900">
                Edit Profile
              </h2>
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100"
              >
                Close
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSaveProfile(e)}
              className="mt-4 space-y-3.5"
            >
              <div>
                <label
                  htmlFor="edit-display-name"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Display Name
                </label>
                <input
                  id="edit-display-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={64}
                  value={editDisplayName}
                  onChange={(e) => setEditDisplayName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-600"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-bio"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Bio
                </label>
                <textarea
                  id="edit-bio"
                  rows={3}
                  maxLength={500}
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  placeholder="Ceritakan singkat tentang Anda..."
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-600"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-avatar-url"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Avatar URL
                </label>
                <input
                  id="edit-avatar-url"
                  type="text"
                  value={editAvatarUrl}
                  onChange={(e) => setEditAvatarUrl(e.target.value)}
                  placeholder="https://... atau /images/avatar.jpg"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-600"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-cover-url"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Cover Photo URL
                </label>
                <input
                  id="edit-cover-url"
                  type="text"
                  value={editCoverUrl}
                  onChange={(e) => setEditCoverUrl(e.target.value)}
                  placeholder="https://... atau /images/cover.jpg"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-600"
                />
              </div>

              {editError && (
                <p className="text-xs font-medium text-rose-600">{editError}</p>
              )}

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setEditOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingProfile}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {isSavingProfile ? "Menyimpan..." : "Simpan Profil"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <Footer />
    </div>
  );
}

export default function ProfilePage() {
  return (
    <Suspense
      fallback={
        <div className="profile-page-body flex-1 flex items-center justify-center p-10 text-xs text-slate-500">
          Loading profile...
        </div>
      }
    >
      <ProfilePageInner />
    </Suspense>
  );
}
