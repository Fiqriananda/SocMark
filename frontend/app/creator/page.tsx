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
import { Avatar } from "../components/FeedShared";
import { useAuth } from "../context/AuthContext";
import {
  fetchCreatorDashboard,
  submitCreatorOnboarding,
  type CreatorDailyActivityPoint,
  type CreatorDashboardDto,
} from "../lib/api";
import { FALLBACK_IMAGE, formatTimeAgo } from "../lib/feedApi";
import { decodeJwt, readStorage, STORAGE_KEYS } from "../lib/session";
import "./creator-studio.css";

type CreatorTab = "overview" | "catalog" | "posts" | "mediakit";
type CatalogFilter = "all" | "unpromoted" | "promoted";
type PostFilter = "all" | "shoppable" | "regular";

const NICHE_PRESETS = [
  "Fashion & Streetwear",
  "Tech & Gadgets",
  "Beauty & Skincare",
  "Home & Living",
  "Sneakers & Footwear",
  "Coffee & Lifestyle",
  "Minimalist EDC",
  "Fitness & Wellness",
];

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

function formatMoney(value: number): string {
  return usd.format(Number.isFinite(value) ? value : 0);
}

type SocialPlatform = "instagram" | "tiktok" | "youtube" | "portfolio";

function normalizeSocialHref(raw: string, platform: SocialPlatform): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let candidate = trimmed;
  if (trimmed.startsWith("@")) {
    const handle = trimmed.slice(1).trim();
    if (!handle || /\s/.test(handle)) return null;
    if (platform === "instagram") candidate = `https://instagram.com/${handle}`;
    else if (platform === "tiktok") candidate = `https://tiktok.com/@${handle}`;
    else if (platform === "youtube") candidate = `https://youtube.com/@${handle}`;
    else return null;
  } else if (!/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed)) {
    if (!trimmed.includes(".") || /\s/.test(trimmed)) return null;
    candidate = `https://${trimmed}`;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function optimizeImageUrl(src: string | null | undefined): string {
  if (!src || !src.trim()) return FALLBACK_IMAGE;
  const trimmed = src.trim();
  if (trimmed.includes("images.unsplash.com/") && !trimmed.includes("?")) {
    return `${trimmed}?auto=format&fit=crop&w=640&q=80`;
  }
  return trimmed;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "CR";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function tabLabel(tab: CreatorTab): string {
  switch (tab) {
    case "overview":
      return "Ringkasan Studio";
    case "catalog":
      return "Katalog Affiliate";
    case "posts":
      return "Konten & Performa";
    case "mediakit":
      return "Media Kit & Profil";
  }
}

function SafeThumb({
  src,
  alt,
  className,
}: {
  src: string | null | undefined;
  alt: string;
  className: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const optimized = optimizeImageUrl(src);
  const resolved = src && failedSrc !== src ? optimized : FALLBACK_IMAGE;
  return (
    <img
      src={resolved}
      alt={alt}
      className={className}
      onError={() => {
        if (src) setFailedSrc(src);
      }}
    />
  );
}

function CreatorActivityChart({
  series,
}: {
  series: CreatorDailyActivityPoint[];
}) {
  const points = series.length > 0 ? series : [];
  const rawMax = Math.max(
    0,
    ...points.map((point) => Math.max(point.clicks, point.cartAdds)),
  );
  const yMax = rawMax > 0 ? Math.ceil(rawMax / 5) * 5 : 10;
  const yTicks = [yMax, Math.round(yMax / 2), 0];

  const width = 560;
  const height = 186;
  const padLeft = 38;
  const padRight = 14;
  const padTop = 16;
  const padBottom = 10;
  const usableW = width - padLeft - padRight;
  const usableH = height - padTop - padBottom;
  const groupW = points.length > 0 ? usableW / points.length : usableW;
  const barW = Math.min(16, Math.max(8, groupW * 0.24));
  const baseY = padTop + usableH;

  return (
    <div className="cs-chart-wrap">
      <div className="cs-chart-legend">
        <span className="cs-legend-item">
          <span
            className="cs-legend-dot"
            style={{ backgroundColor: "#007a87" }}
            aria-hidden="true"
          />
          Klik Pin Produk
        </span>
        <span className="cs-legend-item">
          <span
            className="cs-legend-dot"
            style={{ backgroundColor: "#76e8cd" }}
            aria-hidden="true"
          />
          Tambah Keranjang
        </span>
      </div>

      <svg
        className="cs-chart-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Grafik aktivitas klik pin dan tambah keranjang affiliate 7 hari terakhir"
      >
        {yTicks.map((tick) => {
          const y = padTop + usableH - (tick / yMax) * usableH;
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="#eaecf0"
                strokeDasharray={tick === 0 ? undefined : "3 3"}
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                fill="#98a2b3"
                fontSize="11"
                fontFamily="inherit"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {points.map((point, index) => {
          const centerX = padLeft + index * groupW + groupW / 2;
          const clickH =
            point.clicks > 0
              ? Math.max(5, (point.clicks / yMax) * usableH)
              : 2;
          const cartH =
            point.cartAdds > 0
              ? Math.max(5, (point.cartAdds / yMax) * usableH)
              : 2;

          return (
            <g key={point.date}>
              <rect
                x={centerX - barW - 2}
                y={baseY - clickH}
                width={barW}
                height={clickH}
                rx={3}
                fill={point.clicks > 0 ? "#007a87" : "#e2ecec"}
              >
                <title>
                  {point.label}: {point.clicks} klik pin produk
                </title>
              </rect>
              <rect
                x={centerX + 2}
                y={baseY - cartH}
                width={barW}
                height={cartH}
                rx={3}
                fill={point.cartAdds > 0 ? "#38cfa9" : "#e2ecec"}
              >
                <title>
                  {point.label}: {point.cartAdds} tambah keranjang
                </title>
              </rect>
            </g>
          );
        })}
      </svg>

      <div className="cs-chart-axis">
        {points.map((point) => (
          <span key={point.date} className="cs-chart-day">
            {point.label}
          </span>
        ))}
      </div>
    </div>
  );
}

function CreatorStudioInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { status, user, activeRole, isSwitchingRole, switchRole } = useAuth();
  const authLoading = status === "loading";

  const rawTab = searchParams.get("tab") ?? "overview";
  const activeTab: CreatorTab =
    rawTab === "catalog" || rawTab === "posts" || rawTab === "mediakit"
      ? rawTab
      : "overview";

  const hasCreatorRole = Boolean(user?.roles.includes("creator"));
  const hasMerchantRole = Boolean(user?.roles.includes("merchant"));
  const token = readStorage(STORAGE_KEYS.token);
  const claims = token
    ? decodeJwt<{ role?: string; roles?: string[] }>(token)
    : null;
  const hasAdminRole =
    claims?.role === "admin" ||
    (Array.isArray(claims?.roles) && claims.roles.includes("ADMIN"));
  const canLoadStudio = Boolean(
    status === "authenticated" &&
      user &&
      hasCreatorRole &&
      activeRole === "creator",
  );

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [data, setData] = useState<CreatorDashboardDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [statusBanner, setStatusBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [catalogSearch, setCatalogSearch] = useState("");
  const [catalogFilter, setCatalogFilter] = useState<CatalogFilter>("all");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");

  const [postSearch, setPostSearch] = useState("");
  const [postFilter, setPostFilter] = useState<PostFilter>("all");

  const [nicheList, setNicheList] = useState<string[]>([]);
  const [customNicheInput, setCustomNicheInput] = useState("");
  const [instagramInput, setInstagramInput] = useState("");
  const [tiktokInput, setTiktokInput] = useState("");
  const [youtubeInput, setYoutubeInput] = useState("");
  const [portfolioInput, setPortfolioInput] = useState("");
  const [mediaKitSaving, setMediaKitSaving] = useState(false);
  const [mediaKitError, setMediaKitError] = useState("");

  function hydrateMediaKitForm(studio: CreatorDashboardDto) {
    setNicheList(studio.profile.contentNiche ?? []);
    const links = studio.profile.socialLinks ?? {};
    setInstagramInput(
      typeof links.instagram === "string" ? links.instagram : "",
    );
    setTiktokInput(typeof links.tiktok === "string" ? links.tiktok : "");
    setYoutubeInput(typeof links.youtube === "string" ? links.youtube : "");
    setPortfolioInput(studio.profile.portfolioUrl ?? "");
    setMediaKitError("");
  }

  async function refreshDashboardNow() {
    setLoading(true);
    setLoadError("");
    try {
      const studio = await fetchCreatorDashboard();
      setData(studio);
      hydrateMediaKitForm(studio);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Gagal memuat Creator Studio.",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!canLoadStudio) return;
    let cancelled = false;
    (async () => {
      try {
        const studio = await fetchCreatorDashboard();
        if (cancelled) return;
        setData(studio);
        setLoadError("");
        setNicheList(studio.profile.contentNiche ?? []);
        const links = studio.profile.socialLinks ?? {};
        setInstagramInput(
          typeof links.instagram === "string" ? links.instagram : "",
        );
        setTiktokInput(typeof links.tiktok === "string" ? links.tiktok : "");
        setYoutubeInput(typeof links.youtube === "string" ? links.youtube : "");
        setPortfolioInput(studio.profile.portfolioUrl ?? "");
        setMediaKitError("");
      } catch (err) {
        if (cancelled) return;
        setLoadError(
          err instanceof Error ? err.message : "Gagal memuat Creator Studio.",
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [canLoadStudio]);

  const navigateTab = useCallback(
    (tab: CreatorTab) => {
      setDrawerOpen(false);
      const params = new URLSearchParams(searchParams.toString());
      if (tab === "overview") {
        params.delete("tab");
      } else {
        params.set("tab", tab);
      }
      const query = params.toString();
      router.replace(query ? `/creator?${query}` : "/creator", {
        scroll: false,
      });
    },
    [router, searchParams],
  );

  const catalogCategories = useMemo(() => {
    if (!data) return [];
    const unique = new Set<string>();
    for (const item of data.affiliateCatalog) {
      if (item.categoryName) unique.add(item.categoryName);
    }
    return Array.from(unique).sort((a, b) => a.localeCompare(b));
  }, [data]);

  const filteredCatalog = useMemo(() => {
    if (!data) return [];
    const q = catalogSearch.trim().toLowerCase();
    return data.affiliateCatalog.filter((item) => {
      if (catalogFilter === "promoted" && !item.alreadyPromoted) return false;
      if (catalogFilter === "unpromoted" && item.alreadyPromoted) return false;
      if (selectedCategory !== "all" && item.categoryName !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.shopName.toLowerCase().includes(q) ||
        item.categoryName.toLowerCase().includes(q)
      );
    });
  }, [data, catalogSearch, catalogFilter, selectedCategory]);

  const filteredPosts = useMemo(() => {
    if (!data) return [];
    const q = postSearch.trim().toLowerCase();
    return data.recentPosts.filter((post) => {
      if (postFilter === "shoppable" && post.taggedProductsCount === 0) {
        return false;
      }
      if (postFilter === "regular" && post.taggedProductsCount > 0) {
        return false;
      }
      if (!q) return true;
      return post.caption.toLowerCase().includes(q);
    });
  }, [data, postSearch, postFilter]);

  function toggleNiche(tag: string) {
    setMediaKitError("");
    setNicheList((prev) => {
      if (prev.includes(tag)) {
        return prev.filter((item) => item !== tag);
      }
      if (prev.length >= 10) {
        setMediaKitError("Maksimal 10 niche konten yang dapat dipilih.");
        return prev;
      }
      return [...prev, tag];
    });
  }

  function handleAddCustomNiche() {
    const clean = customNicheInput.trim();
    if (!clean) return;
    if (nicheList.some((item) => item.toLowerCase() === clean.toLowerCase())) {
      setCustomNicheInput("");
      return;
    }
    if (nicheList.length >= 10) {
      setMediaKitError("Maksimal 10 niche konten yang dapat dipilih.");
      return;
    }
    setNicheList((prev) => [...prev, clean]);
    setCustomNicheInput("");
    setMediaKitError("");
  }

  async function handleSaveMediaKit(e: FormEvent) {
    e.preventDefault();
    setMediaKitError("");
    if (nicheList.length === 0) {
      setMediaKitError("Pilih minimal 1 niche konten untuk Media Kit Anda.");
      return;
    }
    const socialLinks: Record<string, string> = {};
    if (instagramInput.trim()) socialLinks.instagram = instagramInput.trim();
    if (tiktokInput.trim()) socialLinks.tiktok = tiktokInput.trim();
    if (youtubeInput.trim()) socialLinks.youtube = youtubeInput.trim();

    setMediaKitSaving(true);
    try {
      await submitCreatorOnboarding({
        contentNiche: nicheList,
        socialLinks,
        portfolioUrl: portfolioInput.trim() || undefined,
      });
      await refreshDashboardNow();
      setStatusBanner({
        type: "success",
        text: "Media Kit & profil Affiliate Creator berhasil diperbarui.",
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Gagal menyimpan Media Kit.";
      setMediaKitError(msg);
      setStatusBanner({ type: "error", text: msg });
    } finally {
      setMediaKitSaving(false);
    }
  }

  if (authLoading) {
    return (
      <div className="cs-gate-shell">
        <div className="cs-gate-card">
          <h1>Memuat Creator Studio...</h1>
          <p>Menyiapkan data performa affiliate dan katalog produk Anda.</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="cs-gate-shell">
        <div className="cs-gate-card">
          <h1>Masuk ke Creator Studio</h1>
          <p>
            Akses dasbor affiliate, pantau estimasi komisi 5%, dan promosikan
            produk marketplace langsung di feed sosial SocMark.
          </p>
          <div className="cs-gate-actions">
            <Link href="/login?next=/creator" className="cs-btn-primary">
              Masuk ke Akun
            </Link>
            <Link href="/feed" className="cs-btn-outline">
              Kembali ke SocMark
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!hasCreatorRole) {
    return (
      <div className="cs-gate-shell">
        <div className="cs-gate-card">
          <h1>Gabung Program Affiliate Creator</h1>
          <p>
            Aktifkan peran Creator untuk menautkan produk dari katalog
            marketplace ke postingan feed Anda dan raih estimasi komisi 5% dari
            setiap konversi ter-atribusi.
          </p>
          <div className="cs-gate-actions">
            <Link href="/onboarding?tab=creator" className="cs-btn-indigo">
              Daftar Jadi Creator
            </Link>
            <Link href="/feed" className="cs-btn-outline">
              Kembali ke SocMark
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (activeRole !== "creator") {
    return (
      <div className="cs-gate-shell">
        <div className="cs-gate-card">
          <h1>Beralih ke Mode Creator Studio</h1>
          <p>
            Akun Anda memiliki akses Affiliate Creator. Beralih ke peran Creator
            sekarang untuk membuka analitik komisi dan katalog produk affiliate.
          </p>
          <div className="cs-gate-actions">
            <button
              type="button"
              className="cs-btn-primary"
              disabled={isSwitchingRole}
              onClick={() => void switchRole("creator")}
            >
              {isSwitchingRole
                ? "Mengaktifkan..."
                : "Aktifkan Mode Creator Studio"}
            </button>
            <Link href="/feed" className="cs-btn-outline">
              Kembali ke SocMark
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!data && loading) {
    return (
      <div className="cs-gate-shell">
        <div className="cs-gate-card">
          <h1>Menyiapkan Analitik Affiliate...</h1>
          <p>Mengambil metrik klik pin, konversi keranjang, dan katalog.</p>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="cs-gate-shell">
        <div className="cs-gate-card">
          <h1>Gagal Memuat Creator Studio</h1>
          <p>{loadError || "Terjadi kendala saat mengambil data studio."}</p>
          <div className="cs-gate-actions">
            <button
              type="button"
              className="cs-btn-primary"
              onClick={() => void refreshDashboardNow()}
            >
              Coba Lagi
            </button>
            <Link href="/feed" className="cs-btn-outline">
              Kembali ke SocMark
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const { profile, stats, dailyActivity, topTaggedProducts, recentChats } =
    data;
  const commissionPct = Math.round(stats.commissionRate * 100);
  const shoppableRatio =
    stats.totalPosts > 0
      ? Math.round((stats.shoppablePosts / stats.totalPosts) * 100)
      : 0;
  const totalEngagement = stats.totalLikes + stats.totalComments;
  const funnelMax = Math.max(
    1,
    totalEngagement,
    stats.tagClicks,
    stats.quickCartAdds,
  );
  const sevenDayClicks = dailyActivity.reduce((sum, p) => sum + p.clicks, 0);
  const sevenDayCartAdds = dailyActivity.reduce(
    (sum, p) => sum + p.cartAdds,
    0,
  );
  const promotedCatalogCount = data.affiliateCatalog.filter(
    (item) => item.alreadyPromoted,
  ).length;
  const unpromotedCatalogCount =
    data.affiliateCatalog.length - promotedCatalogCount;
  const shoppablePostsCount = data.recentPosts.filter(
    (post) => post.taggedProductsCount > 0,
  ).length;
  const regularPostsCount = data.recentPosts.length - shoppablePostsCount;

  const renderNavContent = (isDrawer = false) => (
    <>
      <div className="cs-brand-bar">
        <Link href="/feed" className="cs-brand-link">
          <span className="cs-brand-mark" aria-hidden="true">
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="3" width="18" height="18" rx="5" />
              <circle cx="8.5" cy="9.5" r="1.2" fill="currentColor" />
              <circle cx="15.5" cy="9.5" r="1.2" fill="currentColor" />
              <path d="M8.5 14.5c1 1.4 2.3 1.9 3.5 1.9s2.5-.5 3.5-1.9" />
            </svg>
          </span>
          <span>SocMark</span>
        </Link>
        {isDrawer ? (
          <button
            type="button"
            className="cs-drawer-close"
            aria-label="Tutup menu navigasi"
            onClick={() => setDrawerOpen(false)}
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
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        ) : (
          <span className="cs-brand-tag">Creator</span>
        )}
      </div>

      <div className="cs-profile-chip">
        <div className="cs-profile-top">
          {profile.avatarUrl ? (
            <img
              src={optimizeImageUrl(profile.avatarUrl)}
              alt={profile.displayName}
              className="cs-creator-avatar"
            />
          ) : (
            <span className="cs-creator-avatar" aria-hidden="true">
              {getInitials(profile.displayName)}
            </span>
          )}
          <div className="cs-profile-meta">
            <span className="cs-name-row">
              <span className="cs-creator-name">{profile.displayName}</span>
              {profile.isVerified && (
                <svg
                  className="cs-verified-icon"
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  aria-label="Terverifikasi"
                >
                  <path d="M12 2 14.9 4.2 18.5 3.9 19.6 7.4 22.5 9.6 21.6 13.1 22.5 16.6 19.6 18.8 18.5 22.3 14.9 22 12 24.2 9.1 22 5.5 22.3 4.4 18.8 1.5 16.6 2.4 13.1 1.5 9.6 4.4 7.4 5.5 3.9 9.1 4.2 12 2Zm-1.2 13.8 5.2-5.2-1.4-1.4-3.8 3.8-1.8-1.8-1.4 1.4 3.2 3.2Z" />
                </svg>
              )}
            </span>
            <span className="cs-creator-handle">
              <span className="cs-live-dot" aria-hidden="true" />
              <span>
                @{profile.username} · {commissionPct}%
              </span>
            </span>
          </div>
        </div>
        <Link href="/feed" className="cs-visit-btn">
          <span>Buka Feed Affiliate</span>
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
            <polyline points="15 3 21 3 21 9" />
            <line x1="10" y1="14" x2="21" y2="3" />
          </svg>
        </Link>
      </div>

      <nav className="cs-nav-sections" aria-label="Menu Creator Studio">
        <div className="cs-nav-group">
          <span className="cs-nav-label">Utama</span>
          <button
            type="button"
            className={`cs-nav-item ${activeTab === "overview" ? "active" : ""}`}
            onClick={() => navigateTab("overview")}
          >
            <span className="cs-nav-left">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="3" y="3" width="7" height="9" rx="1.5" />
                <rect x="14" y="3" width="7" height="5" rx="1.5" />
                <rect x="14" y="12" width="7" height="9" rx="1.5" />
                <rect x="3" y="16" width="7" height="5" rx="1.5" />
              </svg>
              <span>Ringkasan Studio</span>
            </span>
          </button>
        </div>

        <div className="cs-nav-group">
          <span className="cs-nav-label">Affiliate &amp; Konten</span>
          <button
            type="button"
            className={`cs-nav-item ${activeTab === "catalog" ? "active" : ""}`}
            onClick={() => navigateTab("catalog")}
          >
            <span className="cs-nav-left">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
                <line x1="3" y1="6" x2="21" y2="6" />
                <path d="M16 10a4 4 0 0 1-8 0" />
              </svg>
              <span>Katalog Affiliate</span>
            </span>
            <span className="cs-nav-count accent">
              {data.affiliateCatalog.length}
            </span>
          </button>

          <button
            type="button"
            className={`cs-nav-item ${activeTab === "posts" ? "active" : ""}`}
            onClick={() => navigateTab("posts")}
          >
            <span className="cs-nav-left">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="3" y="3" width="18" height="18" rx="3" />
                <circle cx="8.5" cy="8.5" r="1.5" />
                <path d="m21 15-5-5L5 21" />
              </svg>
              <span>Konten &amp; Performa</span>
            </span>
            <span className="cs-nav-count">{data.recentPosts.length}</span>
          </button>
        </div>

        <div className="cs-nav-group">
          <span className="cs-nav-label">Branding</span>
          <button
            type="button"
            className={`cs-nav-item ${activeTab === "mediakit" ? "active" : ""}`}
            onClick={() => navigateTab("mediakit")}
          >
            <span className="cs-nav-left">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
              <span>Media Kit &amp; Profil</span>
            </span>
          </button>
        </div>
      </nav>

      <div className="cs-rail-footer">
        {hasAdminRole && (
          <Link href="/admin" className="cs-rail-link">
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
            </svg>
            <span>Master Admin</span>
          </Link>
        )}
        {hasMerchantRole && (
          <Link href="/merchant" className="cs-rail-link">
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
              <polyline points="9 22 9 12 15 12 15 22" />
            </svg>
            <span>Seller Center</span>
          </Link>
        )}
        <Link href="/chat" className="cs-rail-link">
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
          <span>Pesan &amp; Brand Chat</span>
        </Link>
        <Link href="/feed" className="cs-rail-link">
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <polyline points="15 18 9 12 15 6" />
          </svg>
          <span>Kembali ke SocMark</span>
        </Link>
      </div>
    </>
  );

  return (
    <div className="cs-app">
      <aside className="cs-rail" aria-label="Navigasi Creator Studio">
        {renderNavContent()}
      </aside>

      {drawerOpen && (
        <>
          <div
            className="cs-drawer-backdrop"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="cs-drawer" aria-label="Menu Mobile Creator Studio">
            {renderNavContent(true)}
          </aside>
        </>
      )}

      <div className="cs-main-col">
        <header className="cs-topbar">
          <div className="cs-topbar-left">
            <button
              type="button"
              className="cs-menu-btn"
              aria-label="Buka menu navigasi"
              onClick={() => setDrawerOpen(true)}
            >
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
                <line x1="4" y1="7" x2="20" y2="7" />
                <line x1="4" y1="12" x2="20" y2="12" />
                <line x1="4" y1="17" x2="20" y2="17" />
              </svg>
            </button>
            <div className="cs-crumb">
              <span>Creator Studio</span>
              <span>/</span>
              <strong>{tabLabel(activeTab)}</strong>
            </div>
          </div>

          <div className="cs-topbar-right">
            <button
              type="button"
              className="cs-btn-ghost"
              disabled={loading}
              onClick={() => void refreshDashboardNow()}
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polyline points="23 4 23 10 17 10" />
                <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
              </svg>
              <span>Refresh</span>
            </button>
            <Link href="/feed" className="cs-btn-primary cs-topbar-cta">
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 5v14M5 12h14" />
              </svg>
              <span className="cs-cta-full">Buat Post Affiliate</span>
              <span className="cs-cta-short">Post</span>
            </Link>
          </div>
        </header>

        <nav className="cs-mobile-tabs" aria-label="Tab cepat mobile">
          <button
            type="button"
            className={`cs-mobile-tab ${activeTab === "overview" ? "active" : ""}`}
            onClick={() => navigateTab("overview")}
          >
            Ringkasan
          </button>
          <button
            type="button"
            className={`cs-mobile-tab ${activeTab === "catalog" ? "active" : ""}`}
            onClick={() => navigateTab("catalog")}
          >
            Katalog
          </button>
          <button
            type="button"
            className={`cs-mobile-tab ${activeTab === "posts" ? "active" : ""}`}
            onClick={() => navigateTab("posts")}
          >
            Konten
          </button>
          <button
            type="button"
            className={`cs-mobile-tab ${activeTab === "mediakit" ? "active" : ""}`}
            onClick={() => navigateTab("mediakit")}
          >
            Media Kit
          </button>
        </nav>

        <main className="cs-canvas">
          {statusBanner && (
            <div
              className={`cs-status-banner ${statusBanner.type}`}
              role="status"
            >
              <span>{statusBanner.text}</span>
              <button
                type="button"
                className="cs-banner-close"
                aria-label="Tutup notifikasi"
                onClick={() => setStatusBanner(null)}
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                >
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </div>
          )}

          {activeTab === "overview" && (
            <>
              <div className="cs-page-head">
                <div className="cs-page-copy">
                  <h1 className="cs-page-title">Halo, {profile.displayName}</h1>
                  <p className="cs-page-sub">
                    Program Affiliate {commissionPct}% · {stats.shoppablePosts}{" "}
                    konten shoppable aktif
                    {profile.contentNiche.length > 0
                      ? ` · ${profile.contentNiche.slice(0, 3).join(", ")}`
                      : ""}
                  </p>
                </div>

                <div className="cs-actions-row">
                  <button
                    type="button"
                    className="cs-btn-outline"
                    onClick={() => navigateTab("catalog")}
                  >
                    Pilih Produk Affiliate
                  </button>
                </div>
              </div>

              <section
                className="cs-kpi-grid"
                aria-label="Ringkasan KPI Affiliate Creator"
              >
                <article className="cs-kpi-card">
                  <div className="cs-kpi-body">
                    <span className="cs-kpi-label">
                      Estimasi Komisi ({commissionPct}%)
                    </span>
                    <strong className="cs-kpi-value">
                      {formatMoney(stats.estimatedCommission)}
                    </strong>
                    <div className="cs-kpi-meta">
                      <span className="cs-kpi-delta positive">
                        Rate {commissionPct}%
                      </span>
                      <span className="cs-kpi-sub">
                        GMV {formatMoney(stats.attributedGmv)} (
                        {stats.attributedCartItems})
                      </span>
                    </div>
                  </div>
                  <span className="cs-kpi-medallion" aria-hidden="true">
                    <svg
                      width="19"
                      height="19"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <line x1="12" y1="2" x2="12" y2="22" />
                      <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
                    </svg>
                  </span>
                </article>

                <article className="cs-kpi-card">
                  <div className="cs-kpi-body">
                    <span className="cs-kpi-label">Klik Pin Produk</span>
                    <strong className="cs-kpi-value">{stats.tagClicks}</strong>
                    <div className="cs-kpi-meta">
                      <span className="cs-kpi-delta indigo">
                        CTR {stats.clickToCartRate.toFixed(1)}%
                      </span>
                      <span className="cs-kpi-sub">
                        {stats.quickCartAdds} keranjang
                      </span>
                    </div>
                  </div>
                  <span className="cs-kpi-medallion" aria-hidden="true">
                    <svg
                      width="19"
                      height="19"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M15 3h6v6" />
                      <path d="M10 14 21 3" />
                      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                    </svg>
                  </span>
                </article>

                <article className="cs-kpi-card">
                  <div className="cs-kpi-body">
                    <span className="cs-kpi-label">Produk Dipromosikan</span>
                    <strong className="cs-kpi-value">
                      {stats.activeTaggedProducts}
                    </strong>
                    <div className="cs-kpi-meta">
                      <span className="cs-kpi-delta">
                        {stats.shoppablePosts} shoppable
                      </span>
                      <span className="cs-kpi-sub">
                        {shoppableRatio}% dari {stats.totalPosts} post
                      </span>
                    </div>
                  </div>
                  <span className="cs-kpi-medallion" aria-hidden="true">
                    <svg
                      width="19"
                      height="19"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82Z" />
                      <line x1="7" y1="7" x2="7.01" y2="7" />
                    </svg>
                  </span>
                </article>

                <article className="cs-kpi-card">
                  <div className="cs-kpi-body">
                    <span className="cs-kpi-label">
                      Engagement &amp; Audiens
                    </span>
                    <strong className="cs-kpi-value">{totalEngagement}</strong>
                    <div className="cs-kpi-meta">
                      <span className="cs-kpi-delta">
                        {stats.followersCount} pengikut
                      </span>
                      <span className="cs-kpi-sub">
                        {stats.totalLikes} suka · {stats.totalComments} komen
                      </span>
                    </div>
                  </div>
                  <span className="cs-kpi-medallion" aria-hidden="true">
                    <svg
                      width="19"
                      height="19"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                      <circle cx="9" cy="7" r="4" />
                      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                    </svg>
                  </span>
                </article>
              </section>

              <section
                className="cs-analytics-grid"
                aria-label="Analitik affiliate 7 hari dan funnel konversi"
              >
                <article className="cs-card">
                  <div className="cs-card-head">
                    <div>
                      <h2 className="cs-card-title">Aktivitas Affiliate</h2>
                      <p className="cs-card-caption">
                        {sevenDayClicks} klik pin · {sevenDayCartAdds} tambah
                        keranjang
                      </p>
                    </div>
                    <span className="cs-period-tag">7 hari terakhir</span>
                  </div>
                  <CreatorActivityChart series={dailyActivity} />
                </article>

                <article className="cs-card">
                  <div className="cs-card-head">
                    <div>
                      <h2 className="cs-card-title">Funnel Konversi</h2>
                      <p className="cs-card-caption">
                        Alur interaksi audiens menuju keranjang
                      </p>
                    </div>
                    <button
                      type="button"
                      className="cs-card-link"
                      onClick={() => navigateTab("posts")}
                    >
                      Lihat konten
                    </button>
                  </div>

                  <div className="cs-funnel-list">
                    <div className="cs-funnel-step">
                      <div className="cs-funnel-top">
                        <span className="cs-funnel-label">
                          1. Engagement Konten
                        </span>
                        <span className="cs-funnel-val">{totalEngagement}</span>
                      </div>
                      <div className="cs-funnel-bar-bg">
                        <div
                          className="cs-funnel-bar-fill"
                          style={{
                            width: `${Math.max(4, Math.round((totalEngagement / funnelMax) * 100))}%`,
                            backgroundColor: "#64748b",
                          }}
                        />
                      </div>
                    </div>

                    <div className="cs-funnel-step">
                      <div className="cs-funnel-top">
                        <span className="cs-funnel-label">
                          2. Klik Pin Produk
                        </span>
                        <span className="cs-funnel-val">{stats.tagClicks}</span>
                      </div>
                      <div className="cs-funnel-bar-bg">
                        <div
                          className="cs-funnel-bar-fill"
                          style={{
                            width: `${Math.max(4, Math.round((stats.tagClicks / funnelMax) * 100))}%`,
                            backgroundColor: "#007a87",
                          }}
                        />
                      </div>
                    </div>

                    <div className="cs-funnel-step">
                      <div className="cs-funnel-top">
                        <span className="cs-funnel-label">
                          3. Tambah Keranjang
                        </span>
                        <span className="cs-funnel-val">
                          {stats.quickCartAdds}
                        </span>
                      </div>
                      <div className="cs-funnel-bar-bg">
                        <div
                          className="cs-funnel-bar-fill"
                          style={{
                            width: `${Math.max(4, Math.round((stats.quickCartAdds / funnelMax) * 100))}%`,
                            backgroundColor: "#38cfa9",
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="cs-funnel-summary">
                    <div className="cs-funnel-stat">
                      <span>Item Atribusi</span>
                      <strong>{stats.attributedCartItems}</strong>
                    </div>
                    <div className="cs-funnel-stat">
                      <span>GMV Atribusi</span>
                      <strong>{formatMoney(stats.attributedGmv)}</strong>
                    </div>
                    <div className="cs-funnel-stat">
                      <span>Est. Komisi</span>
                      <strong className="emerald">
                        {formatMoney(stats.estimatedCommission)}
                      </strong>
                    </div>
                  </div>
                </article>
              </section>

              <div className="cs-overview-grid">
                <section
                  className="cs-card flush"
                  aria-label="Produk affiliate paling menghasilkan"
                >
                  <div className="cs-card-head padded">
                    <div>
                      <h2 className="cs-card-title">
                        Produk Affiliate Paling Menghasilkan
                      </h2>
                      <p className="cs-card-caption">
                        Performa klik pin, konversi keranjang, dan estimasi
                        komisi per produk
                      </p>
                    </div>
                    <button
                      type="button"
                      className="cs-card-link"
                      onClick={() => navigateTab("catalog")}
                    >
                      Katalog ({data.affiliateCatalog.length})
                    </button>
                  </div>

                  {topTaggedProducts.length === 0 ? (
                    <div className="cs-empty">
                      <p>
                        Belum ada produk yang ditautkan di postingan feed Anda.
                        Pilih produk dari Katalog Affiliate untuk mulai meraih
                        komisi {commissionPct}%.
                      </p>
                      <button
                        type="button"
                        className="cs-btn-primary"
                        onClick={() => navigateTab("catalog")}
                      >
                        Buka Katalog Affiliate
                      </button>
                    </div>
                  ) : (
                    <div className="cs-table-scroll">
                      <table className="cs-table">
                        <thead>
                          <tr>
                            <th>Produk &amp; Toko</th>
                            <th className="num">Harga</th>
                            <th>Klik / Keranjang</th>
                            <th className="num">Est. Komisi</th>
                            <th className="num">Aksi</th>
                          </tr>
                        </thead>
                        <tbody>
                          {topTaggedProducts.map((item) => (
                            <tr key={item.productId}>
                              <td className="cs-cell-primary">
                                <div className="cs-item-cell">
                                  <SafeThumb
                                    src={item.thumbnail}
                                    alt={item.title}
                                    className="cs-thumb"
                                  />
                                  <div className="cs-item-copy">
                                    <span
                                      className="cs-item-title"
                                      title={item.title}
                                    >
                                      {item.title}
                                    </span>
                                    <span className="cs-item-sub">
                                      {item.shopName} · {item.postsCount}{" "}
                                      postingan
                                    </span>
                                  </div>
                                </div>
                              </td>
                              <td className="num" data-label="Harga">
                                <span className="cs-money">
                                  {formatMoney(item.basePrice)}
                                </span>
                              </td>
                              <td data-label="Klik / Keranjang">
                                <div className="cs-metric-stack">
                                  <strong>
                                    {item.clicks} / {item.cartAdds}
                                  </strong>
                                  <span>
                                    CTR {item.conversionRate.toFixed(1)}%
                                  </span>
                                </div>
                              </td>
                              <td className="num" data-label="Est. Komisi">
                                <div className="cs-metric-stack">
                                  <strong className="cs-money emerald">
                                    {formatMoney(item.estimatedCommission)}
                                  </strong>
                                  <span>
                                    +{formatMoney(item.commissionPerUnit)}/unit
                                  </span>
                                </div>
                              </td>
                              <td className="cs-cell-actions">
                                <div className="cs-row-actions">
                                  <Link
                                    href={`/feed?promoteProduct=${encodeURIComponent(item.productId)}`}
                                    className="cs-act-btn solid"
                                  >
                                    Promosikan
                                  </Link>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                <div className="cs-stack">
                  <section className="cs-card">
                    <div className="cs-card-head">
                      <div>
                        <h2 className="cs-card-title">
                          Kolaborasi &amp; Chat Brand
                        </h2>
                        <p className="cs-card-caption">
                          Diskusi endorsement dan sampel produk
                        </p>
                      </div>
                      <Link href="/chat" className="cs-card-link">
                        Buka chat
                      </Link>
                    </div>

                    {recentChats.length === 0 ? (
                      <p className="cs-card-caption">
                        Belum ada percakapan aktif bersama brand atau merchant.
                      </p>
                    ) : (
                      <div className="cs-compact-list">
                        {recentChats.map((chat) => (
                          <Link
                            key={chat.id}
                            href={`/chat?conversationId=${encodeURIComponent(chat.id)}`}
                            className="cs-chat-row"
                          >
                            <div className="cs-item-cell">
                              <Avatar
                                avatarUrl={chat.partnerAvatarUrl}
                                label={chat.partnerName}
                                className="cs-chat-avatar"
                              />
                              <div className="cs-item-copy">
                                <span className="cs-item-title">
                                  {chat.partnerName}
                                </span>
                                <span className="cs-item-sub">
                                  {chat.lastMessage ||
                                    chat.productTitle ||
                                    `@${chat.partnerUsername}`}
                                </span>
                              </div>
                            </div>
                            <span className="cs-item-sub">
                              {formatTimeAgo(chat.updatedAt)}
                            </span>
                          </Link>
                        ))}
                      </div>
                    )}
                  </section>

                  <section className="cs-card">
                    <h2 className="cs-card-title">Aksi Cepat</h2>
                    <button
                      type="button"
                      className="cs-btn-primary"
                      onClick={() => navigateTab("catalog")}
                    >
                      Eksplorasi Katalog Affiliate
                    </button>
                    <button
                      type="button"
                      className="cs-btn-outline"
                      onClick={() => navigateTab("mediakit")}
                    >
                      Kelola Media Kit &amp; Niche
                    </button>
                  </section>
                </div>
              </div>
            </>
          )}

          {activeTab === "catalog" && (
            <>
              <div className="cs-page-head">
                <div className="cs-page-copy">
                  <h1 className="cs-page-title">Katalog Produk Affiliate</h1>
                  <p className="cs-page-sub">
                    Pilih produk marketplace aktif untuk langsung ditautkan di
                    composer feed dan dapatkan estimasi komisi {commissionPct}%
                    per unit.
                  </p>
                </div>
                <Link href="/feed" className="cs-btn-outline">
                  Buka Feed Composer
                </Link>
              </div>

              <section className="cs-card flush">
                <div className="cs-toolbar">
                  <div className="cs-toolbar-row">
                    <input
                      type="search"
                      className="cs-search-input"
                      placeholder="Cari nama produk, toko, atau kategori..."
                      aria-label="Cari katalog produk affiliate"
                      value={catalogSearch}
                      onChange={(e) => setCatalogSearch(e.target.value)}
                    />
                    <div className="cs-filter-strip">
                      <button
                        type="button"
                        className={`cs-filter-pill ${catalogFilter === "all" ? "active" : ""}`}
                        onClick={() => setCatalogFilter("all")}
                      >
                        <span>Semua</span>
                        <span className="cs-filter-count">
                          {data.affiliateCatalog.length}
                        </span>
                      </button>
                      <button
                        type="button"
                        className={`cs-filter-pill ${catalogFilter === "unpromoted" ? "active" : ""}`}
                        onClick={() => setCatalogFilter("unpromoted")}
                      >
                        <span>Belum Dipromosikan</span>
                        <span className="cs-filter-count">
                          {unpromotedCatalogCount}
                        </span>
                      </button>
                      <button
                        type="button"
                        className={`cs-filter-pill ${catalogFilter === "promoted" ? "active" : ""}`}
                        onClick={() => setCatalogFilter("promoted")}
                      >
                        <span>Sudah Dipromosikan</span>
                        <span className="cs-filter-count">
                          {promotedCatalogCount}
                        </span>
                      </button>
                    </div>
                  </div>

                  {catalogCategories.length > 0 && (
                    <div
                      className="cs-filter-strip"
                      aria-label="Filter kategori produk affiliate"
                    >
                      <button
                        type="button"
                        className={`cs-filter-pill ${selectedCategory === "all" ? "active" : ""}`}
                        onClick={() => setSelectedCategory("all")}
                      >
                        Semua Kategori
                      </button>
                      {catalogCategories.map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          className={`cs-filter-pill ${selectedCategory === cat ? "active" : ""}`}
                          onClick={() => setSelectedCategory(cat)}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="cs-catalog-body-wrap">
                  {filteredCatalog.length === 0 ? (
                    <div className="cs-empty">
                      <p>Tidak ada produk affiliate yang cocok dengan filter.</p>
                      <button
                        type="button"
                        className="cs-btn-outline"
                        onClick={() => {
                          setCatalogSearch("");
                          setCatalogFilter("all");
                          setSelectedCategory("all");
                        }}
                      >
                        Reset Filter
                      </button>
                    </div>
                  ) : (
                    <div className="cs-catalog-grid">
                      {filteredCatalog.map((item) => {
                        const isOutOfStock =
                          item.totalStock !== null && item.totalStock <= 0;
                        const isLowStock =
                          item.totalStock !== null && item.totalStock <= 5;
                        return (
                          <article key={item.id} className="cs-catalog-card">
                            <div className="cs-catalog-media">
                              <SafeThumb
                                src={item.thumbnail}
                                alt={item.title}
                                className="cs-catalog-img"
                              />
                              <span className="cs-catalog-cat">
                                {item.categoryName}
                              </span>
                            </div>

                            <div className="cs-catalog-body">
                              <div className="cs-catalog-meta-row">
                                <span className="cs-catalog-shop">
                                  {item.shopName}
                                </span>
                                <span
                                  className={`cs-badge ${
                                    isOutOfStock
                                      ? "rose"
                                      : item.alreadyPromoted
                                        ? "emerald"
                                        : "indigo"
                                  }`}
                                >
                                  {isOutOfStock
                                    ? "Stok Habis"
                                    : item.alreadyPromoted
                                      ? "Dipromosikan"
                                      : "Siap Promosi"}
                                </span>
                              </div>

                              <h3
                                className="cs-catalog-title"
                                title={item.title}
                              >
                                {item.title}
                              </h3>

                              <div className="cs-catalog-metrics">
                                <div className="cs-metric-stack">
                                  <strong className="cs-money">
                                    {formatMoney(item.basePrice)}
                                  </strong>
                                  <span
                                    className={`cs-catalog-stock ${isLowStock ? "low" : ""}`}
                                  >
                                    {item.totalStock !== null
                                      ? `Stok ${item.totalStock}`
                                      : "Stok tersedia"}
                                  </span>
                                </div>
                                <span className="cs-catalog-comm-badge">
                                  +{formatMoney(item.estimatedCommission)} (
                                  {Math.round(item.commissionRate * 100)}%)
                                </span>
                              </div>

                              <div className="cs-catalog-actions">
                                <Link
                                  href={`/feed?promoteProduct=${encodeURIComponent(item.id)}`}
                                  className="cs-btn-primary"
                                >
                                  Promosikan di Feed
                                </Link>
                                <Link
                                  href={`/products/${encodeURIComponent(item.id)}`}
                                  className="cs-btn-outline"
                                  aria-label={`Lihat detail ${item.title}`}
                                >
                                  Detail
                                </Link>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>
            </>
          )}

          {activeTab === "posts" && (
            <>
              <div className="cs-page-head">
                <div className="cs-page-copy">
                  <h1 className="cs-page-title">Konten &amp; Performa Pin</h1>
                  <p className="cs-page-sub">
                    Pantau engagement, klik pin produk, dan konversi tambah
                    keranjang pada setiap postingan Anda.
                  </p>
                </div>
                <Link href="/feed" className="cs-btn-primary">
                  Buat Post Baru
                </Link>
              </div>

              <section className="cs-card flush">
                <div className="cs-toolbar">
                  <div className="cs-toolbar-row">
                    <input
                      type="search"
                      className="cs-search-input"
                      placeholder="Cari berdasarkan caption postingan..."
                      aria-label="Cari postingan creator"
                      value={postSearch}
                      onChange={(e) => setPostSearch(e.target.value)}
                    />
                    <div className="cs-filter-strip">
                      <button
                        type="button"
                        className={`cs-filter-pill ${postFilter === "all" ? "active" : ""}`}
                        onClick={() => setPostFilter("all")}
                      >
                        <span>Semua</span>
                        <span className="cs-filter-count">
                          {data.recentPosts.length}
                        </span>
                      </button>
                      <button
                        type="button"
                        className={`cs-filter-pill ${postFilter === "shoppable" ? "active" : ""}`}
                        onClick={() => setPostFilter("shoppable")}
                      >
                        <span>Shoppable</span>
                        <span className="cs-filter-count">
                          {shoppablePostsCount}
                        </span>
                      </button>
                      <button
                        type="button"
                        className={`cs-filter-pill ${postFilter === "regular" ? "active" : ""}`}
                        onClick={() => setPostFilter("regular")}
                      >
                        <span>Reguler</span>
                        <span className="cs-filter-count">
                          {regularPostsCount}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>

                {filteredPosts.length === 0 ? (
                  <div className="cs-empty">
                    <p>Belum ada postingan pada kategori ini.</p>
                    <Link href="/feed" className="cs-btn-primary">
                      Buat Post Affiliate Pertama
                    </Link>
                  </div>
                ) : (
                  <div className="cs-table-scroll">
                    <table className="cs-table">
                      <thead>
                        <tr>
                          <th>Konten</th>
                          <th>Tipe</th>
                          <th>Engagement</th>
                          <th className="num">Klik Pin</th>
                          <th className="num">Keranjang</th>
                          <th className="num">Aksi</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredPosts.map((post) => (
                          <tr key={post.id}>
                            <td className="cs-cell-primary">
                              <div className="cs-item-cell">
                                <SafeThumb
                                  src={post.thumbnailUrl}
                                  alt="Thumbnail postingan"
                                  className="cs-thumb"
                                />
                                <div className="cs-item-copy">
                                  <span
                                    className="cs-item-title"
                                    title={post.caption}
                                  >
                                    {post.caption || "Postingan tanpa caption"}
                                  </span>
                                  <span className="cs-item-sub">
                                    {formatTimeAgo(post.createdAt)} ·{" "}
                                    {post.mediaType.toUpperCase()}
                                  </span>
                                </div>
                              </div>
                            </td>
                            <td data-label="Tipe">
                              <span
                                className={`cs-badge ${post.taggedProductsCount > 0 ? "indigo" : ""}`}
                              >
                                {post.taggedProductsCount > 0
                                  ? `${post.taggedProductsCount} Pin Produk`
                                  : "Reguler"}
                              </span>
                            </td>
                            <td data-label="Engagement">
                              <div className="cs-metric-stack">
                                <strong>{post.likesCount} suka</strong>
                                <span>
                                  {post.commentsCount} komentar ·{" "}
                                  {post.sharesCount} share
                                </span>
                              </div>
                            </td>
                            <td className="num" data-label="Klik Pin">
                              <span className="cs-money">{post.tagClicks}</span>
                            </td>
                            <td className="num" data-label="Keranjang">
                              <span className="cs-money emerald">
                                {post.quickCartAdds}
                              </span>
                            </td>
                            <td className="cs-cell-actions">
                              <div className="cs-row-actions">
                                <Link
                                  href={`/posts/${encodeURIComponent(post.id)}`}
                                  className="cs-act-btn"
                                >
                                  Buka Post
                                </Link>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}

          {activeTab === "mediakit" && (
            <>
              <div className="cs-page-head">
                <div className="cs-page-copy">
                  <h1 className="cs-page-title">
                    Media Kit &amp; Identitas Creator
                  </h1>
                  <p className="cs-page-sub">
                    Lengkapi niche konten, tautan media sosial, dan portofolio
                    agar brand lebih mudah mengajak kolaborasi produk.
                  </p>
                </div>
                <Link href="/profile?tab=settings" className="cs-btn-outline">
                  Edit Avatar &amp; Bio
                </Link>
              </div>

              <div className="cs-form-layout">
                <section className="cs-card">
                  <div>
                    <h2 className="cs-card-title">Pengaturan Media Kit</h2>
                    <p className="cs-card-caption">
                      Perubahan langsung tersimpan ke profil Creator Anda
                    </p>
                  </div>

                  {mediaKitError && (
                    <div className="cs-status-banner error" role="alert">
                      <span>{mediaKitError}</span>
                    </div>
                  )}

                  <form className="cs-form" onSubmit={handleSaveMediaKit}>
                    <div className="cs-field">
                      <span className="cs-label">
                        Niche Konten ({nicheList.length}/10 dipilih)
                      </span>
                      <div className="cs-niche-grid">
                        {NICHE_PRESETS.map((preset) => {
                          const active = nicheList.includes(preset);
                          return (
                            <button
                              key={preset}
                              type="button"
                              className={`cs-niche-chip ${active ? "selected" : ""}`}
                              onClick={() => toggleNiche(preset)}
                              disabled={mediaKitSaving}
                            >
                              {preset}
                            </button>
                          );
                        })}
                        {nicheList
                          .filter((item) => !NICHE_PRESETS.includes(item))
                          .map((custom) => (
                            <button
                              key={custom}
                              type="button"
                              className="cs-niche-chip selected"
                              onClick={() => toggleNiche(custom)}
                              disabled={mediaKitSaving}
                            >
                              {custom}
                            </button>
                          ))}
                      </div>

                      <div className="cs-custom-niche-row">
                        <input
                          type="text"
                          className="cs-input"
                          placeholder="Tambah niche khusus (mis. Audio Hi-Fi)..."
                          aria-label="Tambah niche khusus"
                          value={customNicheInput}
                          onChange={(e) => setCustomNicheInput(e.target.value)}
                          disabled={mediaKitSaving}
                        />
                        <button
                          type="button"
                          className="cs-btn-outline"
                          onClick={handleAddCustomNiche}
                          disabled={mediaKitSaving || !customNicheInput.trim()}
                        >
                          Tambah
                        </button>
                      </div>
                    </div>

                    <div className="cs-field-row">
                      <div className="cs-field">
                        <label htmlFor="cs-instagram" className="cs-label">
                          Instagram URL
                        </label>
                        <input
                          id="cs-instagram"
                          type="url"
                          className="cs-input"
                          placeholder="https://instagram.com/username"
                          value={instagramInput}
                          onChange={(e) => setInstagramInput(e.target.value)}
                          disabled={mediaKitSaving}
                        />
                      </div>

                      <div className="cs-field">
                        <label htmlFor="cs-tiktok" className="cs-label">
                          TikTok URL
                        </label>
                        <input
                          id="cs-tiktok"
                          type="url"
                          className="cs-input"
                          placeholder="https://tiktok.com/@username"
                          value={tiktokInput}
                          onChange={(e) => setTiktokInput(e.target.value)}
                          disabled={mediaKitSaving}
                        />
                      </div>
                    </div>

                    <div className="cs-field-row">
                      <div className="cs-field">
                        <label htmlFor="cs-youtube" className="cs-label">
                          YouTube URL
                        </label>
                        <input
                          id="cs-youtube"
                          type="url"
                          className="cs-input"
                          placeholder="https://youtube.com/@channel"
                          value={youtubeInput}
                          onChange={(e) => setYoutubeInput(e.target.value)}
                          disabled={mediaKitSaving}
                        />
                      </div>

                      <div className="cs-field">
                        <label htmlFor="cs-portfolio" className="cs-label">
                          Portofolio / Media Kit URL
                        </label>
                        <input
                          id="cs-portfolio"
                          type="url"
                          className="cs-input"
                          placeholder="https://portfolio.anda.com"
                          value={portfolioInput}
                          onChange={(e) => setPortfolioInput(e.target.value)}
                          disabled={mediaKitSaving}
                        />
                      </div>
                    </div>

                    <div className="cs-actions-row">
                      <button
                        type="submit"
                        className="cs-btn-primary"
                        disabled={mediaKitSaving}
                      >
                        {mediaKitSaving ? "Menyimpan..." : "Simpan Media Kit"}
                      </button>
                      <button
                        type="button"
                        className="cs-btn-outline"
                        disabled={mediaKitSaving}
                        onClick={() => hydrateMediaKitForm(data)}
                      >
                        Reset
                      </button>
                    </div>
                  </form>
                </section>

                <div className="cs-stack">
                  <section
                    className="cs-mediakit-card"
                    aria-label="Pratinjau kartu Media Kit"
                  >
                    <div className="cs-mediakit-hero">
                      {profile.avatarUrl ? (
                        <img
                          src={optimizeImageUrl(profile.avatarUrl)}
                          alt={profile.displayName}
                          className="cs-mediakit-avatar"
                        />
                      ) : (
                        <span className="cs-mediakit-avatar" aria-hidden="true">
                          {getInitials(profile.displayName)}
                        </span>
                      )}
                      <div className="cs-profile-meta">
                        <span
                          style={{
                            color: "#ffffff",
                            fontWeight: 600,
                            fontSize: 15,
                          }}
                        >
                          {profile.displayName}
                        </span>
                        <span style={{ color: "#94a3b8", fontSize: 12 }}>
                          @{profile.username} · Affiliate Creator{" "}
                          {commissionPct}%
                        </span>
                      </div>
                    </div>

                    <div className="cs-mediakit-body">
                      <div className="cs-mediakit-stats">
                        <div className="cs-mediakit-stat-box">
                          <strong>{stats.followersCount}</strong>
                          <span>Pengikut</span>
                        </div>
                        <div className="cs-mediakit-stat-box">
                          <strong>{stats.shoppablePosts}</strong>
                          <span>Shoppable</span>
                        </div>
                        <div className="cs-mediakit-stat-box">
                          <strong>{stats.clickToCartRate.toFixed(1)}%</strong>
                          <span>CTR Pin</span>
                        </div>
                      </div>

                      <div className="cs-field">
                        <span className="cs-label">Niche Aktif</span>
                        <div className="cs-niche-grid">
                          {nicheList.length > 0 ? (
                            nicheList.map((niche) => (
                              <span key={niche} className="cs-badge indigo">
                                {niche}
                              </span>
                            ))
                          ) : (
                            <span className="cs-helper">
                              Belum ada niche dipilih
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="cs-field">
                        <span className="cs-label">Tautan Kanal</span>
                        <div className="cs-social-links-list">
                          {(
                            [
                              { label: "Instagram", raw: instagramInput, platform: "instagram" as const },
                              { label: "TikTok", raw: tiktokInput, platform: "tiktok" as const },
                              { label: "YouTube", raw: youtubeInput, platform: "youtube" as const },
                              { label: "Portofolio", raw: portfolioInput, platform: "portfolio" as const },
                            ]
                          ).map(({ label, raw, platform }) => {
                            const display = raw.trim();
                            if (!display) return null;
                            const safeHref = normalizeSocialHref(display, platform);
                            if (!safeHref) {
                              return (
                                <div key={platform} className="cs-social-link-row">
                                  <strong>{label}</strong>
                                  <span className="cs-social-url">{display}</span>
                                </div>
                              );
                            }
                            return (
                              <a
                                key={platform}
                                href={safeHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="cs-social-link-row"
                              >
                                <strong>{label}</strong>
                                <span className="cs-social-url">{display}</span>
                              </a>
                            );
                          })}
                          {!instagramInput.trim() &&
                            !tiktokInput.trim() &&
                            !youtubeInput.trim() &&
                            !portfolioInput.trim() && (
                              <span className="cs-helper">
                                Tambahkan tautan sosial atau portofolio untuk
                                ditampilkan di Media Kit.
                              </span>
                            )}
                        </div>
                      </div>
                    </div>
                  </section>

                  <section className="cs-card">
                    <h2 className="cs-card-title">Pengaturan Akun</h2>
                    <Link
                      href="/profile?tab=settings"
                      className="cs-btn-outline"
                    >
                      Edit Profil &amp; Keamanan
                    </Link>
                    <Link href="/onboarding" className="cs-btn-outline">
                      Kelola Status Peran &amp; KYC
                    </Link>
                  </section>
                </div>
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}

export default function CreatorStudioPage() {
  return (
    <Suspense
      fallback={
        <div className="cs-gate-shell">
          <div className="cs-gate-card">
            <h1>Memuat Creator Studio...</h1>
          </div>
        </div>
      }
    >
      <CreatorStudioInner />
    </Suspense>
  );
}
