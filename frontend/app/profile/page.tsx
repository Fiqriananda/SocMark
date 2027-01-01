"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import Footer from "../components/Footer";
import { SafeMediaImage } from "../components/FeedShared";
import { useAuth } from "../context/AuthContext";
import { ROLE_META, ROLE_ORDER, type ActiveRole } from "../lib/roles";
import {
  decodeJwt,
  readStorage,
  STORAGE_KEYS,
  writeStorage,
} from "../lib/session";
import {
  ApiError,
  fetchMyProfile,
  fetchUserProfile,
  followUser,
  unfollowUser,
  updateMyProfile,
  type UserProfileDto,
} from "../lib/api";
import { fetchPostById, type FeedPost } from "../lib/feedApi";
import FollowListModal, { type FollowModalTab } from "./FollowListModal";
import "./profile-settings.css";

const FALLBACK_AVATAR = "/images/avatar.jpg";
const FALLBACK_COVER = "/images/cover.jpg";
const SAVED_STORAGE_KEY = "socmark_saved";
const WISHLIST_STORAGE_KEY = "socmark_wishlist_products";

interface StoredWishlistProduct {
  id: string;
  slug: string;
  name: string;
  price: number;
  image: string;
  sellerName: string;
}

type ProfileTab = "posts" | "shop" | "saved" | "about" | "settings";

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
  const router = useRouter();
  const {
    status: authStatus,
    user,
    activeRole,
    isSwitchingRole,
    switchRole,
    logout,
  } = useAuth();
  const searchParams = useSearchParams();
  const usernameParam = searchParams.get("username")?.trim() || null;
  const tabParam = searchParams.get("tab");
  const wantsSettings = searchParams.get("edit") === "1" || tabParam === "settings";
  const wantsSaved = tabParam === "saved";

  const [profile, setProfile] = useState<UserProfileDto | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [activeTab, setActiveTab] = useState<ProfileTab>(
    wantsSettings ? "settings" : wantsSaved ? "saved" : "posts",
  );
  const [sortBy, setSortBy] = useState<"popular" | "recent" | "liked">(
    "popular",
  );
  const [isTogglingFollow, setIsTogglingFollow] = useState(false);

  const [editDisplayName, setEditDisplayName] = useState("");
  const [editBio, setEditBio] = useState("");
  const [editAvatarUrl, setEditAvatarUrl] = useState("");
  const [editCoverUrl, setEditCoverUrl] = useState("");
  const [editError, setEditError] = useState("");
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [savedPostIds, setSavedPostIds] = useState<string[]>([]);
  const [savedPosts, setSavedPosts] = useState<FeedPost[]>([]);
  const [loadingSavedPosts, setLoadingSavedPosts] = useState(false);
  const [wishlistItems, setWishlistItems] = useState<StoredWishlistProduct[]>([]);
  const savedPostsCount = savedPostIds.length;
  const [followModalTab, setFollowModalTab] = useState<FollowModalTab | null>(
    null,
  );

  const [feedback, setFeedback] = useState<string | null>(null);

  const closeFollowModal = useCallback(() => {
    setFollowModalTab(null);
  }, []);

  const handleFollowingDelta = useCallback((delta: 1 | -1) => {
    setProfile((prev) =>
      prev
        ? {
            ...prev,
            followingCount: Math.max(0, prev.followingCount + delta),
          }
        : prev,
    );
  }, []);

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 3200);
    return () => clearTimeout(t);
  }, [feedback]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      try {
        const rawPosts = localStorage.getItem(SAVED_STORAGE_KEY);
        if (rawPosts) {
          const parsed = JSON.parse(rawPosts) as unknown[];
          setSavedPostIds(Array.isArray(parsed) ? parsed.map(String) : []);
        } else {
          setSavedPostIds([]);
        }
      } catch {
        setSavedPostIds([]);
      }
      try {
        const rawWishlist = localStorage.getItem(WISHLIST_STORAGE_KEY);
        if (rawWishlist) {
          const parsed = JSON.parse(rawWishlist) as unknown[];
          setWishlistItems(
            Array.isArray(parsed)
              ? parsed.filter(
                  (entry): entry is StoredWishlistProduct =>
                    Boolean(entry) &&
                    typeof entry === "object" &&
                    typeof (entry as StoredWishlistProduct).id === "string",
                )
              : [],
          );
        } else {
          setWishlistItems([]);
        }
      } catch {
        setWishlistItems([]);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== "saved" || savedPostIds.length === 0) {
      Promise.resolve().then(() => setSavedPosts([]));
      return;
    }
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) setLoadingSavedPosts(true);
    });
    void Promise.allSettled(savedPostIds.map((id) => fetchPostById(id))).then(
      (results) => {
        if (cancelled) return;
        const resolved = results
          .filter(
            (res): res is PromiseFulfilledResult<FeedPost> =>
              res.status === "fulfilled",
          )
          .map((res) => res.value);
        setSavedPosts(resolved);
        setLoadingSavedPosts(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [activeTab, savedPostIds]);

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
        setFollowModalTab(null);
        setEditDisplayName(data.displayName || "");
        setEditBio(data.bio || "");
        setEditAvatarUrl(data.avatarUrl || "");
        setEditCoverUrl(data.coverPhotoUrl || "");
        const own =
          data.isOwnProfile || (Boolean(user) && user?.id === data.id);
        if (wantsSettings && own) {
          setActiveTab("settings");
        } else if (wantsSaved && own) {
          setActiveTab("saved");
        }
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
  }, [authStatus, usernameParam, currentUsername, reloadTick, wantsSettings, wantsSaved, user]);

  const openSettingsTab = () => {
    if (!profile) return;
    setEditDisplayName(profile.displayName || "");
    setEditBio(profile.bio || "");
    setEditAvatarUrl(profile.avatarUrl || "");
    setEditCoverUrl(profile.coverPhotoUrl || "");
    setEditError("");
    setActiveTab("settings");
    window.setTimeout(() => {
      document
        .getElementById("profile-settings-section")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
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
      try {
        const stored = readStorage(STORAGE_KEYS.user);
        if (stored) {
          const parsed = JSON.parse(stored) as Record<string, unknown>;
          writeStorage(
            STORAGE_KEYS.user,
            JSON.stringify({
              ...parsed,
              displayName: updated.displayName,
              avatarUrl: updated.avatarUrl,
            }),
          );
        }
      } catch {
        void 0;
      }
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

  const handleSwitchMode = async (role: ActiveRole) => {
    if (role === activeRole || isSwitchingRole) return;
    try {
      await switchRole(role);
      setFeedback(`Mode aktif diubah ke ${ROLE_META[role].pillLabel}.`);
    } catch (caught) {
      setFeedback(
        caught instanceof Error ? caught.message : "Gagal mengganti mode akun.",
      );
    }
  };

  const handleClearSaved = () => {
    try {
      localStorage.removeItem(SAVED_STORAGE_KEY);
      localStorage.removeItem(WISHLIST_STORAGE_KEY);
      setSavedPostIds([]);
      setSavedPosts([]);
      setWishlistItems([]);
      setFeedback("Semua postingan & wishlist tersimpan telah dibersihkan.");
    } catch {
      setFeedback("Gagal membersihkan daftar simpanan.");
    }
  };

  const handleRemoveWishlistItem = (productId: string) => {
    setWishlistItems((prev) => {
      const next = prev.filter((item) => item.id !== productId);
      try {
        localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(next));
      } catch {
        void 0;
      }
      return next;
    });
    setFeedback("Produk dihapus dari wishlist.");
  };

  const handleRemoveSavedPost = (postId: string) => {
    setSavedPostIds((prev) => {
      const next = prev.filter((id) => id !== postId);
      try {
        localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify(next));
      } catch {
        void 0;
      }
      return next;
    });
    setSavedPosts((prev) => prev.filter((post) => post.id !== postId));
    setFeedback("Postingan dihapus dari daftar tersimpan.");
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
              pengaturan akun, postingan, serta daftar pengikut.
            </p>
            <div className="mt-6 flex items-center justify-center gap-3">
              <Link
                href="/login?next=/profile"
                className="rounded-xl bg-[#ea580c] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#c2410c]"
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
                className="rounded-xl bg-[#0f172a] px-4 py-2 text-xs font-bold text-white hover:bg-[#ea580c]"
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
  const token = readStorage(STORAGE_KEYS.token);
  const claims = token
    ? decodeJwt<{ role?: string; roles?: string[] }>(token)
    : null;
  const isAdmin =
    claims?.role === "admin" ||
    (Array.isArray(claims?.roles) && claims.roles.includes("ADMIN"));
  const availableRoles = user?.roles ?? ["buyer"];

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
        <section
          className="creator-header-section"
          aria-label="Creator Profile Information"
        >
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

          <div className="creator-details-row">
            <div className="creator-identity">
              <div className="creator-name-row flex flex-wrap items-center gap-2">
                <h1 className="creator-name">{profile.displayName}</h1>
                {profile.isVerified && (
                  <span
                    className="inline-flex items-center rounded-full bg-orange-50 px-2.5 py-0.5 text-[11px] font-bold text-orange-700 border border-orange-200"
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
                      {profile.creatorProfile.contentNiche.join(", ")}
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

              <div className="mt-4 flex flex-wrap items-center gap-2.5">
                {isOwnProfile ? (
                  <>
                    <button
                      type="button"
                      onClick={openSettingsTab}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0f172a] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#ea580c]"
                    >
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.1"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <circle cx="12" cy="12" r="3" />
                        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                      </svg>
                      <span>Edit Profile &amp; Settings</span>
                    </button>
                    {availableRoles.includes("creator") && (
                      <Link
                        href="/creator"
                        className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 transition hover:border-[#ea580c] hover:text-[#ea580c]"
                      >
                        Creator Studio
                      </Link>
                    )}
                    {availableRoles.includes("merchant") && (
                      <Link
                        href="/merchant"
                        className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 transition hover:border-[#ea580c] hover:text-[#ea580c]"
                      >
                        Merchant Panel
                      </Link>
                    )}
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={isTogglingFollow}
                      onClick={() => void handleToggleFollow()}
                      className={`min-h-[44px] rounded-xl px-4 py-2 text-xs font-bold transition disabled:opacity-50 ${
                        profile.isFollowing
                          ? "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                          : "bg-[#ea580c] text-white hover:bg-[#c2410c]"
                      }`}
                    >
                      {profile.isFollowing ? "Following" : "Follow"}
                    </button>
                    <Link
                      href={`/chat?recipientId=${encodeURIComponent(profile.id)}`}
                      className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 transition hover:bg-slate-50"
                    >
                      Message
                    </Link>
                  </>
                )}
              </div>
            </div>

            <aside
              className="creator-stats-card"
              aria-label="Creator Statistics"
            >
              <button
                type="button"
                className="stat-box stat-box-btn"
                onClick={() => setFollowModalTab("followers")}
                aria-haspopup="dialog"
                aria-label={`Lihat ${profile.followersCount} followers`}
              >
                <div className="stat-content">
                  <span className="stat-number">{profile.followersCount}</span>
                  <span className="stat-label">followers</span>
                </div>
              </button>

              <div className="stat-divider" aria-hidden="true" />

              <button
                type="button"
                className="stat-box stat-box-btn"
                onClick={() => setFollowModalTab("following")}
                aria-haspopup="dialog"
                aria-label={`Lihat ${profile.followingCount} following`}
              >
                <div className="stat-content">
                  <span className="stat-number">{profile.followingCount}</span>
                  <span className="stat-label">following</span>
                </div>
              </button>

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
            {isOwnProfile && (
              <>
                <div className="tab-vertical-divider" aria-hidden="true" />
                <button
                  type="button"
                  className={`tab-item ${activeTab === "saved" ? "active" : ""}`}
                  role="tab"
                  aria-selected={activeTab === "saved"}
                  onClick={() => setActiveTab("saved")}
                >
                  Tersimpan ({savedPostsCount + wishlistItems.length})
                </button>
                <div className="tab-vertical-divider" aria-hidden="true" />
                <button
                  type="button"
                  className={`tab-item ${activeTab === "settings" ? "active" : ""}`}
                  role="tab"
                  aria-selected={activeTab === "settings"}
                  onClick={() => setActiveTab("settings")}
                >
                  Settings
                </button>
              </>
            )}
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
                  <Link
                    href={`/posts/${encodeURIComponent(post.id)}`}
                    className="card-media-wrapper"
                    style={{ display: "block", textDecoration: "none" }}
                  >
                    <SafeMediaImage
                      src={post.thumbnailUrl || post.mediaUrl}
                      alt={post.caption || "Creator post"}
                      className="card-image"
                      fallbackLabel={post.caption || "Shoppable Post"}
                    />
                    {post.mediaType === "VIDEO" && (
                      <span className="badge-premium">Video</span>
                    )}
                  </Link>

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
                      <span className="inline-flex items-center justify-center gap-1 font-bold text-amber-900">
                        {profile.shop.ratingAvg?.toFixed(2) ?? "5.00"}
                        <svg
                          width="13"
                          height="13"
                          viewBox="0 0 24 24"
                          fill="currentColor"
                          aria-hidden="true"
                        >
                          <path d="M12 2.5 15 8.5l6.6.9-4.8 4.7 1.1 6.6L12 17.5 6.1 20.7l1.1-6.6-4.8-4.7 6.6-.9Z" />
                        </svg>
                      </span>
                      <span className="block text-[11px] text-amber-700">
                        {profile.shop.reviewCount ?? 0} reviews
                      </span>
                    </div>
                    <Link
                      href={isOwnProfile ? "/merchant" : "/products"}
                      className="inline-flex min-h-[44px] items-center rounded-xl bg-[#ea580c] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#c2410c]"
                    >
                      {isOwnProfile ? "Merchant Panel" : "Explore Catalog"}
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
                        className="mt-1 inline-block text-xs font-semibold text-[#ea580c] hover:underline"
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

        {activeTab === "saved" && isOwnProfile && (
          <section className="py-6 space-y-8" aria-label="Koleksi Tersimpan">
            <div>
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="text-base font-bold text-slate-900">
                  Produk Wishlist ({wishlistItems.length})
                </h2>
                <Link
                  href="/products"
                  className="text-xs font-semibold text-[#ea580c] hover:underline"
                >
                  Jelajahi Katalog
                </Link>
              </div>
              {wishlistItems.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                  Belum ada produk di wishlist. Ketuk ikon hati pada halaman detail produk untuk menyimpannya di sini.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {wishlistItems.map((item) => (
                    <article
                      key={item.id}
                      className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs flex flex-col"
                    >
                      <Link
                        href={`/products/${encodeURIComponent(item.slug || item.id)}`}
                        className="block aspect-[4/3] w-full overflow-hidden bg-slate-100"
                      >
                        <SafeMediaImage
                          src={item.image}
                          alt={item.name}
                          className="h-full w-full object-cover"
                          fallbackLabel={item.name}
                        />
                      </Link>
                      <div className="p-4 flex flex-1 flex-col justify-between gap-3">
                        <div>
                          <p className="text-xs text-slate-500">{item.sellerName}</p>
                          <Link
                            href={`/products/${encodeURIComponent(item.slug || item.id)}`}
                            className="mt-0.5 block text-sm font-bold text-slate-900 hover:text-[#ea580c]"
                          >
                            {item.name}
                          </Link>
                          <p className="mt-1 text-sm font-extrabold text-slate-900">
                            ${item.price.toFixed(2)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Link
                            href={`/products/${encodeURIComponent(item.slug || item.id)}`}
                            className="inline-flex min-h-[40px] flex-1 items-center justify-center rounded-xl bg-[#ea580c] px-3 text-xs font-bold text-white hover:bg-[#c2410c]"
                          >
                            Lihat Produk
                          </Link>
                          <button
                            type="button"
                            onClick={() => handleRemoveWishlistItem(item.id)}
                            className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                          >
                            Hapus
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>

            <div>
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="text-base font-bold text-slate-900">
                  Postingan Tersimpan ({savedPostsCount})
                </h2>
                <Link
                  href="/feed"
                  className="text-xs font-semibold text-[#ea580c] hover:underline"
                >
                  Buka Feed
                </Link>
              </div>
              {loadingSavedPosts ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                  Memuat postingan tersimpan...
                </div>
              ) : savedPosts.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                  Belum ada postingan tersimpan. Ketuk ikon bookmark di Feed untuk menyimpan inspirasi.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {savedPosts.map((post) => (
                    <article
                      key={post.id}
                      className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs flex flex-col"
                    >
                      <Link
                        href={`/posts/${encodeURIComponent(post.id)}`}
                        className="block aspect-[4/3] w-full overflow-hidden bg-slate-100"
                      >
                        <SafeMediaImage
                          src={post.thumbnailUrl || post.mediaUrl}
                          alt={post.caption || "Saved post"}
                          className="h-full w-full object-cover"
                          fallbackLabel={post.caption || "Post"}
                        />
                      </Link>
                      <div className="p-4 flex flex-1 flex-col justify-between gap-3">
                        <div>
                          <p className="text-xs font-semibold text-slate-500">
                            @{post.author.username}
                          </p>
                          <p className="mt-1 line-clamp-2 text-sm text-slate-800">
                            {post.caption || "Postingan tersimpan"}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Link
                            href={`/posts/${encodeURIComponent(post.id)}`}
                            className="inline-flex min-h-[40px] flex-1 items-center justify-center rounded-xl bg-slate-900 px-3 text-xs font-bold text-white hover:bg-slate-800"
                          >
                            Buka Post
                          </Link>
                          <button
                            type="button"
                            onClick={() => handleRemoveSavedPost(post.id)}
                            className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                          >
                            Hapus
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {activeTab === "settings" && isOwnProfile && (
          <section
            id="profile-settings-section"
            className="ps-grid"
            aria-label="Edit Profil dan Pengaturan Akun"
          >
            <div className="ps-card">
              <div className="ps-card-head">
                <h2 className="ps-card-title">Edit Profil</h2>
                <p className="ps-card-sub">
                  Perbarui nama tampilan, bio, foto avatar, dan banner profil Anda tanpa popup modal.
                </p>
              </div>

              <div className="ps-media-preview">
                <img
                  src={editCoverUrl.trim() || FALLBACK_COVER}
                  alt="Pratinjau banner profil"
                  className="ps-preview-cover"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = FALLBACK_COVER;
                  }}
                />
                <div className="ps-preview-avatar-wrap">
                  <img
                    src={editAvatarUrl.trim() || FALLBACK_AVATAR}
                    alt="Pratinjau avatar profil"
                    className="ps-preview-avatar"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = FALLBACK_AVATAR;
                    }}
                  />
                </div>
              </div>

              <form
                onSubmit={(e) => void handleSaveProfile(e)}
                className="ps-form"
              >
                <div className="ps-field">
                  <label htmlFor="edit-display-name" className="ps-label">
                    Nama Tampilan
                  </label>
                  <input
                    id="edit-display-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={64}
                    value={editDisplayName}
                    onChange={(e) => setEditDisplayName(e.target.value)}
                  />
                </div>

                <div className="ps-field">
                  <label htmlFor="edit-bio" className="ps-label">
                    Bio
                  </label>
                  <textarea
                    id="edit-bio"
                    rows={3}
                    maxLength={500}
                    value={editBio}
                    onChange={(e) => setEditBio(e.target.value)}
                    placeholder="Ceritakan singkat tentang dirimu atau tokomu..."
                  />
                </div>

                <div className="ps-field">
                  <label htmlFor="edit-avatar-url" className="ps-label">
                    URL Foto Avatar (opsional)
                  </label>
                  <input
                    id="edit-avatar-url"
                    type="text"
                    value={editAvatarUrl}
                    onChange={(e) => setEditAvatarUrl(e.target.value)}
                    placeholder="https://..."
                  />
                </div>

                <div className="ps-field">
                  <label htmlFor="edit-cover-url" className="ps-label">
                    URL Banner Cover (opsional)
                  </label>
                  <input
                    id="edit-cover-url"
                    type="text"
                    value={editCoverUrl}
                    onChange={(e) => setEditCoverUrl(e.target.value)}
                    placeholder="https://..."
                  />
                </div>

                {editError && (
                  <p className="ps-error" role="alert">
                    {editError}
                  </p>
                )}

                <div className="ps-actions">
                  <button
                    type="button"
                    className="ps-btn-outline"
                    onClick={() => {
                      setEditDisplayName(profile.displayName || "");
                      setEditBio(profile.bio || "");
                      setEditAvatarUrl(profile.avatarUrl || "");
                      setEditCoverUrl(profile.coverPhotoUrl || "");
                      setEditError("");
                    }}
                  >
                    Reset Form
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingProfile}
                    className="ps-btn-primary"
                  >
                    {isSavingProfile ? "Menyimpan..." : "Simpan Perubahan"}
                  </button>
                </div>
              </form>
            </div>

            <div className="ps-stack">
              <div className="ps-card">
                <div className="ps-card-head">
                  <h2 className="ps-card-title">Pengaturan Mode &amp; Peran</h2>
                  <p className="ps-card-sub">
                    Kelola mode aktif akun @{profile.username} dan akses panel workspace Anda.
                  </p>
                </div>

                <div className="ps-role-list">
                  {ROLE_ORDER.filter((role) => availableRoles.includes(role)).map(
                    (role) => {
                      const meta = ROLE_META[role];
                      const active = role === activeRole;
                      return (
                        <div
                          key={role}
                          className={`ps-role-row ${active ? "active" : ""}`}
                        >
                          <div className="ps-role-info">
                            <span
                              className="ps-role-dot"
                              style={{ backgroundColor: meta.dotColor }}
                              aria-hidden="true"
                            />
                            <div>
                              <span className="ps-role-name">
                                {meta.pillLabel}
                              </span>
                              <span className="ps-role-desc">
                                {meta.description}
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            className={
                              active ? "ps-btn-outline" : "ps-btn-primary"
                            }
                            disabled={active || isSwitchingRole}
                            onClick={() => void handleSwitchMode(role)}
                          >
                            {active ? "Aktif" : "Gunakan"}
                          </button>
                        </div>
                      );
                    },
                  )}
                </div>

                {(availableRoles.includes("creator") ||
                  availableRoles.includes("merchant") ||
                  isAdmin) && (
                  <div className="ps-actions" style={{ justifyContent: "flex-start" }}>
                    {availableRoles.includes("creator") && (
                      <Link href="/creator" className="ps-btn-outline">
                        Buka Creator Studio
                      </Link>
                    )}
                    {availableRoles.includes("merchant") && (
                      <Link href="/merchant" className="ps-btn-outline">
                        Buka Merchant Panel
                      </Link>
                    )}
                    {isAdmin && (
                      <Link href="/admin" className="ps-btn-outline">
                        Buka Admin Panel
                      </Link>
                    )}
                  </div>
                )}
              </div>

              <div className="ps-card">
                <div className="ps-card-head">
                  <h2 className="ps-card-title">Preferensi &amp; Keamanan Akun</h2>
                  <p className="ps-card-sub">
                    Pengaturan koleksi tersimpan, kata sandi, dan sesi login perangkat ini.
                  </p>
                </div>

                <div>
                  <div className="ps-setting-row">
                    <div>
                      <span className="ps-setting-label">Koleksi Tersimpan &amp; Wishlist</span>
                      <span className="ps-setting-desc">
                        {savedPostsCount} postingan tersimpan · {wishlistItems.length} produk wishlist di browser ini.
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        className="ps-btn-outline"
                        onClick={() => setActiveTab("saved")}
                      >
                        Lihat
                      </button>
                      <button
                        type="button"
                        className="ps-btn-outline"
                        disabled={savedPostsCount === 0 && wishlistItems.length === 0}
                        onClick={handleClearSaved}
                      >
                        Bersihkan
                      </button>
                    </div>
                  </div>

                  <div className="ps-setting-row">
                    <div>
                      <span className="ps-setting-label">Kata Sandi Akun</span>
                      <span className="ps-setting-desc">
                        Kirim tautan reset untuk memperbarui kata sandi Anda.
                      </span>
                    </div>
                    <Link href="/forgot-password" className="ps-btn-outline">
                      Reset Password
                    </Link>
                  </div>

                  <div className="ps-setting-row">
                    <div>
                      <span className="ps-setting-label">Sesi Login</span>
                      <span className="ps-setting-desc">
                        Keluar dari akun @{profile.username} di perangkat ini.
                      </span>
                    </div>
                    <button
                      type="button"
                      className="ps-btn-danger"
                      onClick={() => {
                        logout();
                        router.push("/login");
                      }}
                    >
                      Keluar
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}
      </main>

      {followModalTab !== null ? (
        <FollowListModal
          key={profile.id}
          userId={profile.id}
          username={profile.username}
          displayName={profile.displayName}
          initialTab={followModalTab}
          followersCount={profile.followersCount}
          followingCount={profile.followingCount}
          isOwnProfile={isOwnProfile}
          isAuthenticated={authStatus === "authenticated"}
          currentUserId={user?.id ?? null}
          onClose={closeFollowModal}
          onFollowingDelta={handleFollowingDelta}
          onFeedback={setFeedback}
        />
      ) : null}

      <Footer />
    </div>
  );
}

export default function ProfilePage() {
  return (
    <Suspense
      fallback={
        <div className="profile-page-body flex-1 flex flex-col">
          <main className="creator-profile-container flex-1 py-16 text-center text-sm text-slate-500">
            Loading profile...
          </main>
          <Footer />
        </div>
      }
    >
      <ProfilePageInner />
    </Suspense>
  );
}
