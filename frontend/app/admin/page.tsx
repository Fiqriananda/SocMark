"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import { useAuth } from "../context/AuthContext";
import { apiFetch } from "../lib/api";
import "./admin.css";

type AccountStatus = "active" | "suspended" | "pending_verification";
type AdminTab = "overview" | "shops" | "users" | "kyc" | "disputes";
type KycStatus = "PENDING" | "APPROVED" | "REJECTED";
type DisputeResolution = "REFUND_BUYER" | "RELEASE_TO_SELLER";

const ALL_ROLES = [
  { id: "REGULAR_USER", label: "Buyer / Member" },
  { id: "CONTENT_CREATOR", label: "Affiliate Creator" },
  { id: "MERCHANT", label: "Merchant" },
  { id: "ADMIN", label: "Master Admin" },
] as const;

interface AdminUserRole {
  id: string;
  roleId: string;
  status: string;
  grantedAt: string;
  role?: { id: string; name: string } | null;
}

interface AdminUser {
  id: string;
  username: string;
  email: string;
  displayName: string;
  status: AccountStatus;
  isVerified: boolean;
  createdAt: string;
  userRoles: AdminUserRole[];
  shop?: { id: string; shopName: string; slug: string } | null;
}

interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface MasterOverviewStats {
  totalUsers: number;
  activeShops: number;
  totalOrders: number;
  ordersByStatus: Record<string, number>;
  totalEscrowVolume: number;
  pendingKycCount: number;
  openDisputes: number;
  totalProducts: number;
  activeProducts: number;
  totalCreators: number;
  heldEscrowVolume: number;
  releasedEscrowVolume: number;
}

interface MasterTrendPoint {
  date: string;
  label: string;
  revenue: number;
  orders: number;
}

interface MasterShopRow {
  id: string;
  shopName: string;
  slug: string;
  logoUrl: string | null;
  ratingAvg: number;
  reviewCount: number;
  productsCount: number;
  ordersCount: number;
  ownerName: string;
  ownerUsername: string;
  ownerEmail: string;
  ownerStatus: string;
  createdAt: string;
}

interface MasterOrderRow {
  id: string;
  orderNumber: string;
  status: string;
  totalAmount: number;
  shopName: string;
  shopSlug?: string;
  buyerName: string;
  buyerUsername: string;
  createdAt: string;
}

interface MasterOverviewResponse {
  stats: MasterOverviewStats;
  revenueTrend: MasterTrendPoint[];
  shops: MasterShopRow[];
  recentOrders: MasterOrderRow[];
  disputedOrders: MasterOrderRow[];
}

interface AdminKycItem {
  id: string;
  userId: string;
  storeName: string;
  storeSlug: string;
  bankAccount?: { bankName?: string | null; holderName?: string | null } | null;
  status: KycStatus;
  rejectionReason?: string | null;
  createdAt: string;
  updatedAt: string;
  user?: {
    id: string;
    username: string;
    email: string;
    displayName: string;
    status: AccountStatus;
  } | null;
  reviewer?: {
    id: string;
    username: string;
    displayName: string;
  } | null;
}

interface ResolvedDisputeResult {
  message: string;
  resolution: DisputeResolution;
  note: string | null;
  order: { id: string; orderNumber?: string; status: string };
  escrowTransaction?: { id: string; paymentStatus: string } | null;
}

class AdminRequestError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function adminApiFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("X-Active-Role", "ADMIN");

  let response: Response;
  try {
    response = await apiFetch(path, { ...init, headers });
  } catch {
    throw new AdminRequestError(
      "Tidak dapat terhubung ke server backend.",
      0,
    );
  }

  const data = (await response.json().catch(() => null)) as {
    message?: string | string[];
  } | null;

  if (!response.ok) {
    const message = Array.isArray(data?.message)
      ? data.message.join(", ")
      : data?.message || `Permintaan gagal (${response.status})`;
    throw new AdminRequestError(message, response.status);
  }

  return data as T;
}

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0);
}

function formatCompactMoney(value: number): string {
  if (!Number.isFinite(value) || value === 0) return "$0";
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1000) return `$${(value / 1000).toFixed(1)}k`;
  return `$${Math.round(value)}`;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("id-ID", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function getInitials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "U"
  );
}

function orderStatusLabel(status: string): string {
  switch (status) {
    case "pending_payment":
      return "Menunggu Bayar";
    case "paid":
      return "Dibayar";
    case "processing":
      return "Diproses";
    case "shipped":
      return "Dikirim";
    case "delivered":
      return "Tiba";
    case "completed":
      return "Selesai";
    case "disputed":
      return "Sengketa";
    case "cancelled":
      return "Dibatalkan";
    default:
      return status;
  }
}

function accountStatusLabel(status: string): string {
  if (status === "active") return "Aktif";
  if (status === "suspended") return "Ditangguhkan";
  if (status === "pending_verification") return "Menunggu";
  return status;
}

function kycFilterLabel(status: "" | KycStatus): string {
  if (status === "PENDING") return "Menunggu";
  if (status === "APPROVED") return "Disetujui";
  if (status === "REJECTED") return "Ditolak";
  return "Semua";
}

function statusClass(status: AccountStatus): string {
  if (status === "active") return "is-active";
  if (status === "suspended") return "is-suspended";
  return "is-pending";
}

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const midX = (p0.x + p1.x) / 2;
    d += ` C ${midX} ${p0.y}, ${midX} ${p1.y}, ${p1.x} ${p1.y}`;
  }
  return d;
}

function PlatformRevenueChart({ series }: { series: MasterTrendPoint[] }) {
  const width = 600;
  const height = 196;
  const padLeft = 58;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 14;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const rawMax = Math.max(0, ...series.map((p) => p.revenue));
  const yMax = rawMax > 0 ? Math.ceil(rawMax / 50) * 50 : 100;
  const yTicks = [yMax, yMax / 2, 0];

  const points = series.map((pt, idx) => {
    const ratio = series.length > 1 ? idx / (series.length - 1) : 0.5;
    const x = padLeft + ratio * plotW;
    const y = padTop + plotH - (pt.revenue / yMax) * plotH;
    return { ...pt, x, y };
  });

  const linePath = buildSmoothPath(points);
  const baseY = padTop + plotH;
  const areaPath =
    points.length > 1
      ? `${linePath} L ${points[points.length - 1].x} ${baseY} L ${points[0].x} ${baseY} Z`
      : "";

  return (
    <div className="adm-chart-wrap">
      <svg
        className="adm-chart-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Grafik volume transaksi platform 7 hari terakhir"
      >
        <defs>
          <linearGradient id="admRevGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#007a87" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#76e8cd" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {yTicks.map((tick) => {
          const y = padTop + plotH - (tick / yMax) * plotH;
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="#e2ecec"
                strokeDasharray={tick === 0 ? undefined : "3 3"}
                strokeWidth="1"
              />
              <text
                x={padLeft - 10}
                y={y + 4}
                textAnchor="end"
                fill="#718f95"
                fontSize="11"
                fontFamily="inherit"
              >
                {formatCompactMoney(tick)}
              </text>
            </g>
          );
        })}

        {areaPath && <path d={areaPath} fill="url(#admRevGrad)" />}
        {linePath && (
          <path
            d={linePath}
            fill="none"
            stroke="#007a87"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {points.map((pt) => (
          <g key={pt.date}>
            <circle
              cx={pt.x}
              cy={pt.y}
              r={pt.revenue > 0 ? 4.2 : 2.5}
              fill={pt.revenue > 0 ? "#ffffff" : "#007a87"}
              stroke="#007a87"
              strokeWidth={pt.revenue > 0 ? 2.4 : 0}
            />
            <circle cx={pt.x} cy={pt.y} r="11" fill="transparent">
              <title>{`${pt.label}: ${formatCurrency(pt.revenue)} (${pt.orders} pesanan)`}</title>
            </circle>
          </g>
        ))}
      </svg>

      <div className="adm-chart-axis">
        {points.map((pt) => (
          <span key={pt.date} className="adm-chart-day">
            {pt.label}
          </span>
        ))}
      </div>
    </div>
  );
}

export default function AdminPage() {
  const router = useRouter();
  const { status: authStatus, user: sessionUser, logout } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminTab>("overview");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState("");
  const [shopSearch, setShopSearch] = useState("");

  const [adminCheckStatus, setAdminCheckStatus] = useState<
    "checking" | "allowed" | "denied"
  >("checking");
  const [adminCheckNonce, setAdminCheckNonce] = useState(0);
  const [accessDenied, setAccessDenied] = useState<{
    code: number;
    message: string;
  } | null>(null);

  const [overview, setOverview] = useState<MasterOverviewResponse | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState("");
  const [overviewReloadNonce, setOverviewReloadNonce] = useState(0);

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [usersMeta, setUsersMeta] = useState<PaginationMeta>({
    page: 1,
    limit: 12,
    total: 0,
    totalPages: 1,
  });
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState("");
  const [usersReloadNonce, setUsersReloadNonce] = useState(0);
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | AccountStatus>("");
  const [usersPage, setUsersPage] = useState(1);

  const [expandedRoleUserId, setExpandedRoleUserId] = useState<string | null>(
    null,
  );
  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>([]);
  const [savingRoles, setSavingRoles] = useState(false);
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);

  const [kycItems, setKycItems] = useState<AdminKycItem[]>([]);
  const [kycMeta, setKycMeta] = useState<PaginationMeta>({
    page: 1,
    limit: 12,
    total: 0,
    totalPages: 1,
  });
  const [kycLoading, setKycLoading] = useState(false);
  const [kycError, setKycError] = useState("");
  const [kycReloadNonce, setKycReloadNonce] = useState(0);
  const [kycStatusFilter, setKycStatusFilter] = useState<"" | KycStatus>(
    "PENDING",
  );
  const [kycPage, setKycPage] = useState(1);
  const [reviewingKycId, setReviewingKycId] = useState<string | null>(null);
  const [rejectingKycId, setRejectingKycId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");

  const [disputeOrderId, setDisputeOrderId] = useState("");
  const [disputeResolution, setDisputeResolution] =
    useState<DisputeResolution>("REFUND_BUYER");
  const [disputeNote, setDisputeNote] = useState("");
  const [resolvingDispute, setResolvingDispute] = useState(false);
  const [disputeError, setDisputeError] = useState("");
  const [disputeResult, setDisputeResult] =
    useState<ResolvedDisputeResult | null>(null);

  const [banner, setBanner] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);

  const showBanner = useCallback(
    (message: string, type: "success" | "error" = "success") => {
      setBanner({ message, type });
    },
    [],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setUsersPage(1);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const handleAuthError = useCallback((err: unknown): boolean => {
    if (
      err instanceof AdminRequestError &&
      (err.status === 401 || err.status === 403)
    ) {
      setAccessDenied({
        code: err.status,
        message:
          err.status === 401
            ? "Silakan masuk dengan akun Master Admin untuk mengakses panel ini."
            : "Akun Anda tidak memiliki role ADMIN aktif untuk mengakses Master Admin.",
      });
      return true;
    }
    return false;
  }, []);

  const refreshOverview = useCallback(() => {
    setOverviewLoading(true);
    setOverviewError("");
    setOverviewReloadNonce((n) => n + 1);
  }, []);

  const refreshUsers = useCallback(() => {
    setUsersLoading(true);
    setUsersError("");
    setUsersReloadNonce((n) => n + 1);
  }, []);

  const refreshKyc = useCallback(() => {
    setKycLoading(true);
    setKycError("");
    setKycReloadNonce((n) => n + 1);
  }, []);

  const switchTab = useCallback((next: AdminTab) => {
    setActiveTab(next);
    setQuickQuery("");
    setDrawerOpen(false);
  }, []);

  useEffect(() => {
    if (authStatus !== "authenticated") return;
    let cancelled = false;

    async function verifyAdminRole() {
      try {
        const res = await apiFetch("/api/v1/me/roles", {
          headers: { "X-Active-Role": "ADMIN" },
        });
        if (cancelled) return;

        if (res.status === 401 || res.status === 403) {
          setAccessDenied({
            code: res.status,
            message:
              res.status === 401
                ? "Silakan masuk dengan akun Master Admin untuk mengakses panel ini."
                : "Akun Anda tidak memiliki role ADMIN aktif untuk mengakses Master Admin.",
          });
          setAdminCheckStatus("denied");
          return;
        }

        const data = (await res.json().catch(() => null)) as {
          roles?: Array<{ roleId?: string; status?: string }>;
        } | null;

        const hasAdminRole = Array.isArray(data?.roles)
          ? data.roles.some(
              (r) =>
                r.roleId?.toUpperCase() === "ADMIN" &&
                r.status?.toUpperCase() === "ACTIVE",
            )
          : false;

        if (!hasAdminRole) {
          setAccessDenied({
            code: 403,
            message:
              "Akun Anda tidak memiliki role ADMIN aktif untuk mengakses Master Admin.",
          });
          setAdminCheckStatus("denied");
          return;
        }

        setAccessDenied(null);
        setAdminCheckStatus("allowed");
      } catch {
        if (cancelled) return;
        setAccessDenied({
          code: 403,
          message:
            "Gagal memverifikasi izin administrator. Pastikan server backend aktif.",
        });
        setAdminCheckStatus("denied");
      }
    }

    void verifyAdminRole();
    return () => {
      cancelled = true;
    };
  }, [authStatus, adminCheckNonce]);

  useEffect(() => {
    if (authStatus !== "authenticated" || adminCheckStatus !== "allowed") return;
    let cancelled = false;

    async function loadOverview() {
      try {
        const data = await adminApiFetch<MasterOverviewResponse>(
          "/api/v1/admin/overview",
        );
        if (cancelled) return;
        setOverview(data);
        setOverviewError("");
      } catch (err) {
        if (cancelled || handleAuthError(err)) return;
        setOverviewError(
          err instanceof Error
            ? err.message
            : "Gagal memuat ringkasan platform.",
        );
      } finally {
        if (!cancelled) setOverviewLoading(false);
      }
    }

    void loadOverview();
    return () => {
      cancelled = true;
    };
  }, [authStatus, adminCheckStatus, overviewReloadNonce, handleAuthError]);

  useEffect(() => {
    if (
      authStatus !== "authenticated" ||
      adminCheckStatus !== "allowed" ||
      accessDenied ||
      activeTab !== "users"
    ) {
      return;
    }
    let cancelled = false;

    async function loadUsers() {
      setUsersLoading(true);
      try {
        const params = new URLSearchParams({
          page: String(usersPage),
          limit: "12",
        });
        if (debouncedSearch) params.set("search", debouncedSearch);
        if (roleFilter) params.set("role", roleFilter);
        if (statusFilter) params.set("status", statusFilter);

        const data = await adminApiFetch<{
          data: AdminUser[];
          meta: PaginationMeta;
        }>(`/api/v1/admin/users?${params.toString()}`);
        if (cancelled) return;
        setUsers(data.data ?? []);
        setUsersMeta(
          data.meta ?? { page: usersPage, limit: 12, total: 0, totalPages: 1 },
        );
        setUsersError("");
      } catch (err) {
        if (cancelled || handleAuthError(err)) return;
        setUsersError(
          err instanceof Error ? err.message : "Gagal memuat daftar pengguna.",
        );
      } finally {
        if (!cancelled) setUsersLoading(false);
      }
    }

    void loadUsers();
    return () => {
      cancelled = true;
    };
  }, [
    authStatus,
    adminCheckStatus,
    accessDenied,
    activeTab,
    usersPage,
    debouncedSearch,
    roleFilter,
    statusFilter,
    usersReloadNonce,
    handleAuthError,
  ]);

  useEffect(() => {
    if (
      authStatus !== "authenticated" ||
      adminCheckStatus !== "allowed" ||
      accessDenied ||
      activeTab !== "kyc"
    ) {
      return;
    }
    let cancelled = false;

    async function loadKyc() {
      setKycLoading(true);
      try {
        const params = new URLSearchParams({
          page: String(kycPage),
          limit: "12",
        });
        if (kycStatusFilter) params.set("status", kycStatusFilter);

        const data = await adminApiFetch<{
          data: AdminKycItem[];
          meta: PaginationMeta;
        }>(`/api/v1/admin/kyc?${params.toString()}`);
        if (cancelled) return;
        setKycItems(data.data ?? []);
        setKycMeta(
          data.meta ?? { page: kycPage, limit: 12, total: 0, totalPages: 1 },
        );
        setKycError("");
      } catch (err) {
        if (cancelled || handleAuthError(err)) return;
        setKycError(
          err instanceof Error
            ? err.message
            : "Gagal memuat pengajuan KYC Merchant.",
        );
      } finally {
        if (!cancelled) setKycLoading(false);
      }
    }

    void loadKyc();
    return () => {
      cancelled = true;
    };
  }, [
    authStatus,
    adminCheckStatus,
    accessDenied,
    activeTab,
    kycPage,
    kycStatusFilter,
    kycReloadNonce,
    handleAuthError,
  ]);

  const filteredShops = useMemo(() => {
    const list = overview?.shops ?? [];
    const q = shopSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (s) =>
        s.shopName.toLowerCase().includes(q) ||
        s.slug.toLowerCase().includes(q) ||
        s.ownerName.toLowerCase().includes(q) ||
        s.ownerUsername.toLowerCase().includes(q),
    );
  }, [overview, shopSearch]);

  const handleStatusChange = async (
    userId: string,
    nextStatus: AccountStatus,
  ) => {
    setUpdatingStatusId(userId);
    try {
      const res = await adminApiFetch<{ user: AdminUser }>(
        `/api/v1/admin/users/${userId}/status`,
        {
          method: "PATCH",
          body: JSON.stringify({ status: nextStatus }),
        },
      );
      setUsers((prev) => prev.map((u) => (u.id === userId ? res.user : u)));
      showBanner(`Status akun diperbarui menjadi ${nextStatus}.`);
    } catch (err) {
      if (handleAuthError(err)) return;
      showBanner(
        err instanceof Error ? err.message : "Gagal memperbarui status akun.",
        "error",
      );
    } finally {
      setUpdatingStatusId(null);
    }
  };

  const toggleRoleEditor = (target: AdminUser) => {
    if (expandedRoleUserId === target.id) {
      setExpandedRoleUserId(null);
      return;
    }
    const activeIds = target.userRoles
      .filter((role) => role.status === "ACTIVE")
      .map((role) => role.roleId);
    setExpandedRoleUserId(target.id);
    setSelectedRoleIds(activeIds);
  };

  const toggleRoleSelection = (roleId: string) => {
    setSelectedRoleIds((prev) =>
      prev.includes(roleId)
        ? prev.filter((id) => id !== roleId)
        : [...prev, roleId],
    );
  };

  const handleSaveRoles = async (target: AdminUser) => {
    const currentActive = target.userRoles
      .filter((r) => r.status === "ACTIVE")
      .map((r) => r.roleId);

    const grant = selectedRoleIds.filter((id) => !currentActive.includes(id));
    const revoke = currentActive.filter((id) => !selectedRoleIds.includes(id));

    if (grant.length === 0 && revoke.length === 0) {
      setExpandedRoleUserId(null);
      return;
    }

    setSavingRoles(true);
    try {
      const res = await adminApiFetch<{ user: AdminUser }>(
        `/api/v1/admin/users/${target.id}/roles`,
        {
          method: "PATCH",
          body: JSON.stringify({
            ...(grant.length > 0 ? { grant } : {}),
            ...(revoke.length > 0 ? { revoke } : {}),
          }),
        },
      );
      setUsers((prev) => prev.map((u) => (u.id === target.id ? res.user : u)));
      setExpandedRoleUserId(null);
      showBanner(`Peran untuk @${target.username} berhasil diperbarui.`);
      refreshOverview();
    } catch (err) {
      if (handleAuthError(err)) return;
      showBanner(
        err instanceof Error ? err.message : "Gagal menyimpan peran akun.",
        "error",
      );
    } finally {
      setSavingRoles(false);
    }
  };

  const handleApproveKyc = async (kyc: AdminKycItem) => {
    setReviewingKycId(kyc.id);
    try {
      await adminApiFetch(`/api/v1/admin/kyc/${kyc.id}/review`, {
        method: "PATCH",
        body: JSON.stringify({ decision: "APPROVED" }),
      });
      showBanner(`KYC Merchant untuk ${kyc.storeName} disetujui.`);
      refreshKyc();
      refreshOverview();
    } catch (err) {
      if (handleAuthError(err)) return;
      showBanner(
        err instanceof Error ? err.message : "Gagal menyetujui KYC.",
        "error",
      );
    } finally {
      setReviewingKycId(null);
    }
  };

  const handleRejectKycSubmit = async (
    event: FormEvent<HTMLFormElement>,
    kyc: AdminKycItem,
  ) => {
    event.preventDefault();
    const reason = rejectionReason.trim();
    if (!reason) {
      showBanner("Masukkan alasan penolakan KYC.", "error");
      return;
    }
    setReviewingKycId(kyc.id);
    try {
      await adminApiFetch(`/api/v1/admin/kyc/${kyc.id}/review`, {
        method: "PATCH",
        body: JSON.stringify({ decision: "REJECTED", rejectionReason: reason }),
      });
      showBanner(`KYC Merchant untuk ${kyc.storeName} ditolak.`);
      setRejectingKycId(null);
      setRejectionReason("");
      refreshKyc();
      refreshOverview();
    } catch (err) {
      if (handleAuthError(err)) return;
      showBanner(
        err instanceof Error ? err.message : "Gagal menolak KYC.",
        "error",
      );
    } finally {
      setReviewingKycId(null);
    }
  };

  const handleResolveDispute = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedOrderId = disputeOrderId.trim();
    if (!trimmedOrderId) {
      setDisputeError("Masukkan UUID pesanan yang disengketakan.");
      return;
    }

    setDisputeError("");
    setDisputeResult(null);
    setResolvingDispute(true);
    try {
      const result = await adminApiFetch<ResolvedDisputeResult>(
        `/api/v1/admin/orders/${encodeURIComponent(trimmedOrderId)}/resolve-dispute`,
        {
          method: "PATCH",
          body: JSON.stringify({
            resolution: disputeResolution,
            ...(disputeNote.trim() ? { note: disputeNote.trim() } : {}),
          }),
        },
      );
      setDisputeResult(result);
      setDisputeOrderId("");
      setDisputeNote("");
      showBanner(result.message || "Sengketa pesanan berhasil diselesaikan.");
      refreshOverview();
    } catch (err) {
      if (handleAuthError(err)) return;
      const msg =
        err instanceof Error
          ? err.message
          : "Gagal menyelesaikan sengketa pesanan.";
      setDisputeError(msg);
      showBanner(msg, "error");
    } finally {
      setResolvingDispute(false);
    }
  };

  if (
    authStatus === "loading" ||
    (authStatus === "authenticated" && adminCheckStatus === "checking")
  ) {
    return (
      <div className="adm-gate-shell">
        <div className="adm-gate-card">
          <h1>Memverifikasi Akses Master Admin...</h1>
          <p>Memeriksa sesi dan hak akses administrator platform SocMark.</p>
        </div>
      </div>
    );
  }

  if (authStatus === "guest" || accessDenied) {
    return (
      <div className="adm-gate-shell">
        <section className="adm-gate-card" aria-labelledby="admin-denied-title">
          <h1 id="admin-denied-title">Akses Master Admin Diperlukan</h1>
          <p>
            {accessDenied?.message ??
              "Masuk dengan akun yang memiliki peran ADMIN aktif untuk mengelola seluruh toko, pengguna, verifikasi KYC, dan escrow SocMark."}
          </p>
          <div className="adm-gate-actions">
            {authStatus === "guest" ? (
              <Link href="/login?next=/admin" className="adm-btn-primary">
                Masuk ke Akun
              </Link>
            ) : (
              <button
                type="button"
                className="adm-btn-primary"
                onClick={() => {
                  setAccessDenied(null);
                  setAdminCheckStatus("checking");
                  setAdminCheckNonce((n) => n + 1);
                }}
              >
                Coba Verifikasi Ulang
              </button>
            )}
            <Link href="/feed" className="adm-btn-outline">
              Kembali ke SocMark
            </Link>
          </div>
        </section>
      </div>
    );
  }

  const stats = overview?.stats ?? null;
  const revenueTrend = overview?.revenueTrend ?? [];
  const sevenDayRevenue = revenueTrend.reduce((acc, pt) => acc + pt.revenue, 0);
  const sevenDayOrders = revenueTrend.reduce((acc, pt) => acc + pt.orders, 0);
  const totalAttention =
    (stats?.pendingKycCount ?? 0) + (stats?.openDisputes ?? 0);

  const statusBreakdown = stats
    ? [
        {
          key: "paid",
          label: "Dibayar",
          count: stats.ordersByStatus.paid ?? 0,
          color: "#007a87",
        },
        {
          key: "processing",
          label: "Diproses",
          count: stats.ordersByStatus.processing ?? 0,
          color: "#f59e0b",
        },
        {
          key: "shipped",
          label: "Dikirim",
          count: stats.ordersByStatus.shipped ?? 0,
          color: "#0ea5e9",
        },
        {
          key: "completed",
          label: "Selesai",
          count: stats.ordersByStatus.completed ?? 0,
          color: "#10b981",
        },
        {
          key: "disputed",
          label: "Sengketa",
          count: stats.ordersByStatus.disputed ?? 0,
          color: "#e11d48",
        },
        {
          key: "cancelled",
          label: "Dibatalkan",
          count: stats.ordersByStatus.cancelled ?? 0,
          color: "#94a3b8",
        },
      ]
    : [];

  const breakdownTotal = Math.max(
    1,
    statusBreakdown.reduce((sum, item) => sum + item.count, 0),
  );

  const renderNavContent = (isDrawer = false) => (
    <>
      <div className="adm-brand-bar">
        <Link href="/feed" className="adm-brand-link">
          <span className="adm-brand-mark" aria-hidden="true">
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
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
            </svg>
          </span>
          <span>SocMark</span>
        </Link>
        {isDrawer ? (
          <button
            type="button"
            className="adm-drawer-close"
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
          <span className="adm-brand-tag">Master</span>
        )}
      </div>

      <div className="adm-identity-card">
        <div className="adm-identity-top">
          <span className="adm-identity-avatar" aria-hidden="true">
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
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
              <path d="m9 12 2 2 4-4" />
            </svg>
          </span>
          <div className="adm-identity-meta">
            <span className="adm-identity-name">Master Control</span>
            <span className="adm-identity-sub">
              <span className="adm-live-dot" aria-hidden="true" />
              <span>@{sessionUser?.username || "admin"}</span>
            </span>
          </div>
        </div>
        <Link href="/feed" className="adm-visit-btn">
          <span>Buka Marketplace</span>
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

      <nav className="adm-nav-sections" aria-label="Menu Master Admin">
        <div className="adm-nav-group">
          <span className="adm-nav-label">Utama</span>
          <button
            type="button"
            className={`adm-nav-item ${activeTab === "overview" ? "active" : ""}`}
            onClick={() => switchTab("overview")}
          >
            <span className="adm-nav-left">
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
              <span>Ringkasan Platform</span>
            </span>
          </button>
        </div>

        <div className="adm-nav-group">
          <span className="adm-nav-label">Manajemen Platform</span>
          <button
            type="button"
            className={`adm-nav-item ${activeTab === "shops" ? "active" : ""}`}
            onClick={() => switchTab("shops")}
          >
            <span className="adm-nav-left">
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
                <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                <polyline points="9 22 9 12 15 12 15 22" />
              </svg>
              <span>Toko &amp; Merchant</span>
            </span>
            {stats && <span className="adm-nav-count">{stats.activeShops}</span>}
          </button>

          <button
            type="button"
            className={`adm-nav-item ${activeTab === "users" ? "active" : ""}`}
            onClick={() => switchTab("users")}
          >
            <span className="adm-nav-left">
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
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
              <span>Pengguna &amp; Peran</span>
            </span>
            {stats && <span className="adm-nav-count">{stats.totalUsers}</span>}
          </button>
        </div>

        <div className="adm-nav-group">
          <span className="adm-nav-label">Keamanan &amp; Escrow</span>
          <button
            type="button"
            className={`adm-nav-item ${activeTab === "kyc" ? "active" : ""}`}
            onClick={() => switchTab("kyc")}
          >
            <span className="adm-nav-left">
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
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <path d="m9 15 2 2 4-4" />
              </svg>
              <span>Verifikasi KYC</span>
            </span>
            {stats && (
              <span
                className={`adm-nav-count ${stats.pendingKycCount > 0 ? "alert" : ""}`}
              >
                {stats.pendingKycCount}
              </span>
            )}
          </button>

          <button
            type="button"
            className={`adm-nav-item ${activeTab === "disputes" ? "active" : ""}`}
            onClick={() => switchTab("disputes")}
          >
            <span className="adm-nav-left">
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
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              <span>Sengketa &amp; Escrow</span>
            </span>
            {stats && (
              <span
                className={`adm-nav-count ${stats.openDisputes > 0 ? "danger" : ""}`}
              >
                {stats.openDisputes}
              </span>
            )}
          </button>
        </div>
      </nav>

      <div className="adm-rail-footer">
        <Link href="/merchant" className="adm-rail-link">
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
            <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
            <line x1="3" y1="6" x2="21" y2="6" />
          </svg>
          <span>Seller Center</span>
        </Link>
        <Link href="/creator" className="adm-rail-link">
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
            <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
          </svg>
          <span>Creator Studio</span>
        </Link>
        <button
          type="button"
          className="adm-rail-link logout"
          onClick={() => {
            logout();
            router.push("/login");
          }}
        >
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
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <polyline points="16 17 21 12 16 7" />
            <line x1="21" y1="12" x2="9" y2="12" />
          </svg>
          <span>Keluar Akun</span>
        </button>
      </div>
    </>
  );

  return (
    <div className="adm-app">
      <aside className="adm-rail" aria-label="Navigasi Master Admin">
        {renderNavContent()}
      </aside>

      {drawerOpen && (
        <>
          <div
            className="adm-drawer-backdrop"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="adm-drawer" aria-label="Menu Mobile Master Admin">
            {renderNavContent(true)}
          </aside>
        </>
      )}

      <div className="adm-main-col">
        <header className="adm-topbar">
          <div className="adm-topbar-left">
            <button
              type="button"
              className="adm-menu-btn"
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

            <span className="adm-mobile-brand-title">Master Admin</span>

            <form
              className="adm-global-search"
              onSubmit={(e) => {
                e.preventDefault();
                const term = quickQuery.trim();
                if (!term) return;
                if (activeTab === "shops") {
                  setShopSearch(term);
                } else {
                  setSearchInput(term);
                  switchTab("users");
                }
              }}
            >
              <span className="adm-global-search-icon" aria-hidden="true">
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
              </span>
              <input
                type="search"
                className="adm-global-search-input"
                placeholder="Cari pengguna, email, atau toko di platform..."
                aria-label="Pencarian cepat Master Admin"
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
              />
            </form>
          </div>

          <div className="adm-topbar-right">
            <button
              type="button"
              className="adm-icon-pill"
              aria-label="Antrean KYC dan sengketa"
              title="Antrean perlu tindakan"
              onClick={() =>
                switchTab(
                  (stats?.pendingKycCount ?? 0) > 0 ? "kyc" : "disputes",
                )
              }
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
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
              {totalAttention > 0 && (
                <span className="adm-bell-badge">{totalAttention}</span>
              )}
            </button>

            <button
              type="button"
              className="adm-icon-pill"
              aria-label="Muat ulang data"
              title="Muat ulang data"
              onClick={() => {
                refreshOverview();
                if (activeTab === "users") refreshUsers();
                if (activeTab === "kyc") refreshKyc();
              }}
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
              >
                <polyline points="23 4 23 10 17 10" />
                <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
              </svg>
            </button>

            <button
              type="button"
              className="adm-btn-primary"
              onClick={() => switchTab("kyc")}
            >
              <span className="adm-cta-full">Review KYC</span>
              <span className="adm-cta-short">KYC</span>
            </button>
          </div>
        </header>

        <nav className="adm-mobile-tabs" aria-label="Tab cepat Master Admin">
          <button
            type="button"
            className={`adm-mobile-tab ${activeTab === "overview" ? "active" : ""}`}
            onClick={() => switchTab("overview")}
          >
            Ringkasan
          </button>
          <button
            type="button"
            className={`adm-mobile-tab ${activeTab === "shops" ? "active" : ""}`}
            onClick={() => switchTab("shops")}
          >
            Toko
          </button>
          <button
            type="button"
            className={`adm-mobile-tab ${activeTab === "users" ? "active" : ""}`}
            onClick={() => switchTab("users")}
          >
            Pengguna
          </button>
          <button
            type="button"
            className={`adm-mobile-tab ${activeTab === "kyc" ? "active" : ""}`}
            onClick={() => switchTab("kyc")}
          >
            KYC
          </button>
          <button
            type="button"
            className={`adm-mobile-tab ${activeTab === "disputes" ? "active" : ""}`}
            onClick={() => switchTab("disputes")}
          >
            Sengketa
          </button>
        </nav>

        <main className="adm-canvas">
          {banner && (
            <div className={`adm-banner ${banner.type}`} role="status">
              <span>{banner.message}</span>
              <button
                type="button"
                className="adm-banner-close"
                aria-label="Tutup notifikasi"
                onClick={() => setBanner(null)}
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

          {overviewError && (
            <div className="adm-banner error" role="alert">
              <span>{overviewError}</span>
              <button
                type="button"
                className="adm-btn-outline"
                onClick={refreshOverview}
              >
                Coba Lagi
              </button>
            </div>
          )}

          {activeTab === "overview" && (
            <>
              <div className="adm-page-head">
                <div className="adm-page-copy">
                  <h1 className="adm-page-title">Master Admin Platform</h1>
                  <p className="adm-page-sub">
                    Kendali penuh ekosistem toko, verifikasi KYC merchant,
                    manajemen peran pengguna, dan dana escrow SocMark.
                  </p>
                </div>
                <div className="adm-actions-row">
                  <button
                    type="button"
                    className="adm-btn-outline"
                    onClick={() => switchTab("shops")}
                  >
                    Direktori Toko
                  </button>
                </div>
              </div>

              <section
                className="adm-kpi-grid"
                aria-label="Ringkasan KPI Master Platform"
              >
                <article className="adm-kpi-card">
                  <div className="adm-kpi-body">
                    <span className="adm-kpi-label">Volume Escrow Platform</span>
                    <strong className="adm-kpi-value">
                      {overviewLoading
                        ? "—"
                        : formatCurrency(stats?.totalEscrowVolume ?? 0)}
                    </strong>
                    <div className="adm-kpi-meta">
                      <span className="adm-kpi-delta positive">
                        Cair {formatCurrency(stats?.releasedEscrowVolume ?? 0)}
                      </span>
                      <span className="adm-kpi-sub">
                        Tertahan {formatCurrency(stats?.heldEscrowVolume ?? 0)}
                      </span>
                    </div>
                  </div>
                  <span className="adm-kpi-medallion" aria-hidden="true">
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

                <article className="adm-kpi-card">
                  <div className="adm-kpi-body">
                    <span className="adm-kpi-label">Toko &amp; Katalog</span>
                    <strong className="adm-kpi-value">
                      {overviewLoading ? "—" : (stats?.activeShops ?? 0)}
                    </strong>
                    <div className="adm-kpi-meta">
                      <span className="adm-kpi-delta">
                        {stats?.activeProducts ?? 0}/{stats?.totalProducts ?? 0}{" "}
                        produk
                      </span>
                      <span className="adm-kpi-sub">
                        {stats?.totalCreators ?? 0} creator
                      </span>
                    </div>
                  </div>
                  <span className="adm-kpi-medallion" aria-hidden="true">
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
                      <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                      <polyline points="9 22 9 12 15 12 15 22" />
                    </svg>
                  </span>
                </article>

                <article className="adm-kpi-card">
                  <div className="adm-kpi-body">
                    <span className="adm-kpi-label">Pengguna &amp; Pesanan</span>
                    <strong className="adm-kpi-value">
                      {overviewLoading ? "—" : (stats?.totalUsers ?? 0)}
                    </strong>
                    <div className="adm-kpi-meta">
                      <span className="adm-kpi-delta positive">
                        {stats?.totalOrders ?? 0} pesanan
                      </span>
                      <span className="adm-kpi-sub">Semua akun aktif</span>
                    </div>
                  </div>
                  <span className="adm-kpi-medallion" aria-hidden="true">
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

                <article className="adm-kpi-card">
                  <div className="adm-kpi-body">
                    <span className="adm-kpi-label">Perlu Tindakan Admin</span>
                    <strong className="adm-kpi-value">
                      {overviewLoading ? "—" : totalAttention}
                    </strong>
                    <div className="adm-kpi-meta">
                      <span
                        className={`adm-kpi-delta ${(stats?.pendingKycCount ?? 0) > 0 ? "warn" : ""}`}
                      >
                        {stats?.pendingKycCount ?? 0} KYC
                      </span>
                      <span
                        className={`adm-kpi-delta ${(stats?.openDisputes ?? 0) > 0 ? "danger" : ""}`}
                      >
                        {stats?.openDisputes ?? 0} sengketa
                      </span>
                    </div>
                  </div>
                  <span className="adm-kpi-medallion" aria-hidden="true">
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
                      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
                      <line x1="12" y1="8" x2="12" y2="12" />
                      <line x1="12" y1="16" x2="12.01" y2="16" />
                    </svg>
                  </span>
                </article>
              </section>

              <section
                className="adm-analytics-grid"
                aria-label="Analitik GMV platform dan status pesanan global"
              >
                <article className="adm-card">
                  <div className="adm-card-head">
                    <div>
                      <h2 className="adm-card-title">
                        Tren Transaksi Platform
                      </h2>
                      <div className="adm-chart-headline">
                        <strong className="adm-chart-total">
                          {formatCurrency(sevenDayRevenue)}
                        </strong>
                        <span className="adm-card-caption">
                          {sevenDayOrders} pesanan lintas toko
                        </span>
                      </div>
                    </div>
                    <span className="adm-period-tag">7 hari terakhir</span>
                  </div>
                  <PlatformRevenueChart series={revenueTrend} />
                </article>

                <article className="adm-card">
                  <div className="adm-card-head">
                    <div>
                      <h2 className="adm-card-title">Status Pesanan Global</h2>
                      <p className="adm-card-caption">
                        Total {stats?.totalOrders ?? 0} pesanan tercatat
                      </p>
                    </div>
                    <button
                      type="button"
                      className="adm-card-link"
                      onClick={() => switchTab("disputes")}
                    >
                      Kelola sengketa
                    </button>
                  </div>

                  <div className="adm-stacked-bar" aria-hidden="true">
                    {statusBreakdown.map((item) =>
                      item.count > 0 ? (
                        <div
                          key={item.key}
                          className="adm-stacked-seg"
                          style={{
                            width: `${(item.count / breakdownTotal) * 100}%`,
                            backgroundColor: item.color,
                          }}
                        />
                      ) : null,
                    )}
                  </div>

                  <div className="adm-pipeline-list">
                    {statusBreakdown.map((item) => (
                      <div key={item.key} className="adm-pipe-row">
                        <span className="adm-pipe-left">
                          <span
                            className="adm-pipe-dot"
                            style={{ backgroundColor: item.color }}
                            aria-hidden="true"
                          />
                          <span>{item.label}</span>
                        </span>
                        <span className="adm-pipe-right">
                          <strong>{item.count}</strong>
                          <span className="adm-pipe-pct">
                            {Math.round((item.count / breakdownTotal) * 100)}%
                          </span>
                        </span>
                      </div>
                    ))}
                  </div>
                </article>
              </section>

              <div className="adm-overview-grid">
                <section
                  className="adm-card flush"
                  aria-label="Pesanan terbaru lintas toko"
                >
                  <div className="adm-card-head padded">
                    <div>
                      <h2 className="adm-card-title">
                        Transaksi Terbaru Lintas Toko
                      </h2>
                      <p className="adm-card-caption">
                        Pantauan pesanan terbaru dari seluruh merchant aktif
                      </p>
                    </div>
                  </div>

                  {!overview || overview.recentOrders.length === 0 ? (
                    <div className="adm-empty">
                      Belum ada transaksi pesanan di platform.
                    </div>
                  ) : (
                    <div className="adm-table-scroll">
                      <table className="adm-table">
                        <thead>
                          <tr>
                            <th>Pesanan &amp; Toko</th>
                            <th>Pembeli</th>
                            <th>Status</th>
                            <th className="num">Total</th>
                          </tr>
                        </thead>
                        <tbody>
                          {overview.recentOrders.slice(0, 7).map((ord) => (
                            <tr key={ord.id}>
                              <td className="adm-cell-primary">
                                <div className="adm-item-copy">
                                  <span className="adm-item-title">
                                    {ord.orderNumber}
                                  </span>
                                  <span className="adm-item-sub">
                                    {ord.shopName} · {formatDate(ord.createdAt)}
                                  </span>
                                </div>
                              </td>
                              <td data-label="Pembeli">
                                <span className="adm-item-sub">
                                  @{ord.buyerUsername}
                                </span>
                              </td>
                              <td data-label="Status">
                                <span className={`adm-badge ${ord.status}`}>
                                  {orderStatusLabel(ord.status)}
                                </span>
                              </td>
                              <td className="num" data-label="Total">
                                <strong>
                                  {formatCurrency(ord.totalAmount)}
                                </strong>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                <section
                  className="adm-card"
                  aria-label="Toko aktif terbaru"
                >
                  <div className="adm-card-head">
                    <div>
                      <h2 className="adm-card-title">Toko Aktif Terdaftar</h2>
                      <p className="adm-card-caption">
                        Merchant yang beroperasi di SocMark
                      </p>
                    </div>
                    <button
                      type="button"
                      className="adm-card-link"
                      onClick={() => switchTab("shops")}
                    >
                      Semua toko
                    </button>
                  </div>

                  {!overview || overview.shops.length === 0 ? (
                    <div className="adm-empty">Belum ada toko terdaftar.</div>
                  ) : (
                    <div className="adm-compact-list">
                      {overview.shops.slice(0, 6).map((shop) => (
                        <div key={shop.id} className="adm-compact-row">
                          <div className="adm-item-cell">
                            <span className="adm-avatar">
                              {getInitials(shop.shopName)}
                            </span>
                            <div className="adm-item-copy">
                              <span className="adm-item-title">
                                {shop.shopName}
                              </span>
                              <span className="adm-item-sub">
                                @{shop.ownerUsername} · {shop.productsCount}{" "}
                                produk · {shop.ordersCount} order
                              </span>
                            </div>
                          </div>
                          <span className="adm-badge active">
                            {shop.ratingAvg.toFixed(1)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </>
          )}

          {activeTab === "shops" && (
            <>
              <div className="adm-page-head">
                <div className="adm-page-copy">
                  <h1 className="adm-page-title">Direktori Toko &amp; Merchant</h1>
                  <p className="adm-page-sub">
                    Pantau seluruh toko merchant yang aktif beserta jumlah
                    katalog, pesanan, dan status akun pemilik.
                  </p>
                </div>
                <button
                  type="button"
                  className="adm-btn-outline"
                  onClick={() => switchTab("kyc")}
                >
                  Lihat Antrean KYC ({stats?.pendingKycCount ?? 0})
                </button>
              </div>

              <section className="adm-card flush">
                <div className="adm-toolbar">
                  <input
                    type="search"
                    className="adm-search-input"
                    placeholder="Cari nama toko, slug, atau pemilik..."
                    aria-label="Cari toko merchant"
                    value={shopSearch}
                    onChange={(e) => setShopSearch(e.target.value)}
                  />
                </div>

                {filteredShops.length === 0 ? (
                  <div className="adm-empty">
                    Tidak ada toko yang cocok dengan pencarian Anda.
                  </div>
                ) : (
                  <div className="adm-table-scroll">
                    <table className="adm-table">
                      <thead>
                        <tr>
                          <th>Toko &amp; Slug</th>
                          <th>Pemilik</th>
                          <th className="num">Produk</th>
                          <th className="num">Pesanan</th>
                          <th>Rating</th>
                          <th>Status</th>
                          <th className="num">Aksi</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredShops.map((shop) => (
                          <tr key={shop.id}>
                            <td className="adm-cell-primary">
                              <div className="adm-item-cell">
                                <span className="adm-avatar">
                                  {getInitials(shop.shopName)}
                                </span>
                                <div className="adm-item-copy">
                                  <span className="adm-item-title">
                                    {shop.shopName}
                                  </span>
                                  <span className="adm-item-sub">
                                    /{shop.slug} · {formatDate(shop.createdAt)}
                                  </span>
                                </div>
                              </div>
                            </td>
                            <td data-label="Pemilik">
                              <div className="adm-item-copy">
                                <span className="adm-item-title">
                                  {shop.ownerName}
                                </span>
                                <span className="adm-item-sub">
                                  @{shop.ownerUsername} · {shop.ownerEmail}
                                </span>
                              </div>
                            </td>
                            <td className="num" data-label="Produk">
                              <strong>{shop.productsCount}</strong>
                            </td>
                            <td className="num" data-label="Pesanan">
                              <strong>{shop.ordersCount}</strong>
                            </td>
                            <td data-label="Rating">
                              <span className="adm-badge active">
                                {shop.ratingAvg.toFixed(1)} ({shop.reviewCount})
                              </span>
                            </td>
                            <td data-label="Status">
                              <span className={`adm-badge ${shop.ownerStatus}`}>
                                {accountStatusLabel(shop.ownerStatus)}
                              </span>
                            </td>
                            <td className="num adm-cell-actions">
                              <Link
                                href={`/products?shop=${encodeURIComponent(shop.slug)}`}
                                className="adm-act-btn"
                              >
                                Katalog
                              </Link>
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

          {activeTab === "users" && (
            <>
              <div className="adm-page-head">
                <div className="adm-page-copy">
                  <h1 className="adm-page-title">Pengguna &amp; Peran RBAC</h1>
                  <p className="adm-page-sub">
                    Kelola status akun dan tetapkan hak akses peran langsung
                    secara inline tanpa jendela pop-up.
                  </p>
                </div>
              </div>

              <section className="adm-card flush" aria-label="Daftar pengguna">
                <div className="adm-toolbar">
                  <input
                    type="search"
                    value={searchInput}
                    onChange={(event) => {
                      const val = event.target.value;
                      setSearchInput(val);
                      if (!val) setQuickQuery("");
                    }}
                    placeholder="Cari username, email, atau nama tampilan..."
                    aria-label="Cari pengguna"
                    className="adm-search-input"
                  />
                  <div className="adm-filter-group">
                    <select
                      aria-label="Filter berdasarkan peran"
                      value={roleFilter}
                      onChange={(event) => {
                        setRoleFilter(event.target.value);
                        setUsersPage(1);
                      }}
                      className="adm-select"
                    >
                      <option value="">Semua peran</option>
                      {ALL_ROLES.map((role) => (
                        <option key={role.id} value={role.id}>
                          {role.label}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Filter berdasarkan status"
                      value={statusFilter}
                      onChange={(event) => {
                        setStatusFilter(event.target.value as "" | AccountStatus);
                        setUsersPage(1);
                      }}
                      className="adm-select"
                    >
                      <option value="">Semua status</option>
                      <option value="active">Aktif</option>
                      <option value="suspended">Ditangguhkan</option>
                      <option value="pending_verification">Menunggu</option>
                    </select>
                  </div>
                </div>

                {usersError && (
                  <div style={{ padding: "14px 18px" }}>
                    <div role="alert" className="adm-banner error">
                      <span>{usersError}</span>
                      <button
                        type="button"
                        onClick={refreshUsers}
                        className="adm-btn-outline"
                      >
                        Coba Lagi
                      </button>
                    </div>
                  </div>
                )}

                {usersLoading ? (
                  <div className="adm-empty">Memuat daftar pengguna...</div>
                ) : users.length === 0 ? (
                  <div className="adm-empty">
                    Tidak ada pengguna yang cocok dengan filter saat ini.
                  </div>
                ) : (
                  <div className="adm-table-scroll">
                    <table className="adm-table">
                      <thead>
                        <tr>
                          <th>Pengguna</th>
                          <th>Peran Aktif</th>
                          <th>Status</th>
                          <th>Bergabung</th>
                          <th className="num">Aksi</th>
                        </tr>
                      </thead>
                      <tbody>
                        {users.map((u) => {
                          const activeRoles = u.userRoles.filter(
                            (r) => r.status === "ACTIVE",
                          );
                          const isEditingRoles = expandedRoleUserId === u.id;
                          return (
                            <Fragment key={u.id}>
                              <tr>
                                <td className="adm-cell-primary">
                                  <div className="adm-item-cell">
                                    <span className="adm-avatar">
                                      {getInitials(u.displayName || u.username)}
                                    </span>
                                    <div className="adm-item-copy">
                                      <span className="adm-item-title">
                                        {u.displayName}
                                      </span>
                                      <span className="adm-item-sub">
                                        @{u.username} · {u.email}
                                      </span>
                                    </div>
                                  </div>
                                </td>
                                <td data-label="Peran Aktif">
                                  <div className="adm-role-list">
                                    {activeRoles.length > 0 ? (
                                      activeRoles.map((r) => (
                                        <span
                                          key={r.id}
                                          className="adm-role-pill"
                                        >
                                          {r.roleId}
                                        </span>
                                      ))
                                    ) : (
                                      <span className="adm-item-sub">
                                        Tanpa peran
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td data-label="Status">
                                  <select
                                    aria-label={`Ubah status untuk ${u.username}`}
                                    disabled={updatingStatusId === u.id}
                                    value={u.status}
                                    onChange={(event) =>
                                      void handleStatusChange(
                                        u.id,
                                        event.target.value as AccountStatus,
                                      )
                                    }
                                    className={`adm-status-select ${statusClass(u.status)}`}
                                  >
                                    <option value="active">Aktif</option>
                                    <option value="suspended">Ditangguhkan</option>
                                    <option value="pending_verification">
                                      Menunggu
                                    </option>
                                  </select>
                                </td>
                                <td data-label="Bergabung">
                                  <span className="adm-item-sub">
                                    {formatDate(u.createdAt)}
                                  </span>
                                </td>
                                <td className="num adm-cell-actions">
                                  <button
                                    type="button"
                                    onClick={() => toggleRoleEditor(u)}
                                    className={`adm-act-btn ${isEditingRoles ? "" : "solid"}`}
                                  >
                                    {isEditingRoles ? "Tutup" : "Kelola Peran"}
                                  </button>
                                </td>
                              </tr>

                              {isEditingRoles && (
                                <tr className="adm-inline-row">
                                  <td colSpan={5}>
                                    <div className="adm-inline-panel">
                                      <div className="adm-card-head">
                                        <div>
                                          <strong className="adm-card-title">
                                            Atur Peran RBAC — @{u.username}
                                          </strong>
                                          <p className="adm-card-caption">
                                            Centang peran aktif yang diberikan
                                            kepada {u.displayName}.
                                          </p>
                                        </div>
                                      </div>

                                      <div className="adm-role-grid">
                                        {ALL_ROLES.map((role) => {
                                          const checked =
                                            selectedRoleIds.includes(role.id);
                                          return (
                                            <label
                                              key={role.id}
                                              className={`adm-role-check-card ${checked ? "checked" : ""}`}
                                            >
                                              <div className="adm-item-copy">
                                                <span className="adm-item-title">
                                                  {role.label}
                                                </span>
                                                <span className="adm-item-sub">
                                                  {role.id}
                                                </span>
                                              </div>
                                              <input
                                                type="checkbox"
                                                checked={checked}
                                                onChange={() =>
                                                  toggleRoleSelection(role.id)
                                                }
                                              />
                                            </label>
                                          );
                                        })}
                                      </div>

                                      <div className="adm-actions-row">
                                        <button
                                          type="button"
                                          disabled={savingRoles}
                                          onClick={() => void handleSaveRoles(u)}
                                          className="adm-btn-primary"
                                        >
                                          {savingRoles
                                            ? "Menyimpan..."
                                            : "Simpan Peran"}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setExpandedRoleUserId(null)
                                          }
                                          className="adm-btn-outline"
                                        >
                                          Batal
                                        </button>
                                      </div>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="adm-pagination">
                  <span>
                    Halaman {usersMeta.page} dari{" "}
                    {Math.max(1, usersMeta.totalPages)} ({usersMeta.total} akun)
                  </span>
                  <div className="adm-actions-row">
                    <button
                      type="button"
                      disabled={usersMeta.page <= 1 || usersLoading}
                      onClick={() => setUsersPage((p) => Math.max(1, p - 1))}
                      className="adm-act-btn"
                    >
                      Sebelumnya
                    </button>
                    <button
                      type="button"
                      disabled={
                        usersMeta.page >= usersMeta.totalPages || usersLoading
                      }
                      onClick={() => setUsersPage((p) => p + 1)}
                      className="adm-act-btn"
                    >
                      Berikutnya
                    </button>
                  </div>
                </div>
              </section>
            </>
          )}

          {activeTab === "kyc" && (
            <>
              <div className="adm-page-head">
                <div className="adm-page-copy">
                  <h1 className="adm-page-title">Verifikasi KYC Merchant</h1>
                  <p className="adm-page-sub">
                    Menyetujui pengajuan KYC secara otomatis mengaktifkan peran
                    MERCHANT dan membuat entitas toko resmi di SocMark.
                  </p>
                </div>
              </div>

              <section
                className="adm-card flush"
                aria-label="Pengajuan KYC Merchant"
              >
                <div className="adm-toolbar">
                  <div className="adm-filter-group">
                    {(["PENDING", "APPROVED", "REJECTED", ""] as const).map(
                      (statusOption) => (
                        <button
                          key={statusOption || "ALL"}
                          type="button"
                          onClick={() => {
                            setKycStatusFilter(statusOption);
                            setKycPage(1);
                          }}
                          className={`adm-pill-filter ${kycStatusFilter === statusOption ? "active" : ""}`}
                        >
                          {kycFilterLabel(statusOption)}
                        </button>
                      ),
                    )}
                  </div>
                </div>

                {kycError && (
                  <div style={{ padding: "14px 18px" }}>
                    <div role="alert" className="adm-banner error">
                      <span>{kycError}</span>
                      <button
                        type="button"
                        onClick={refreshKyc}
                        className="adm-btn-outline"
                      >
                        Coba Lagi
                      </button>
                    </div>
                  </div>
                )}

                {kycLoading ? (
                  <div className="adm-empty">Memuat pengajuan KYC...</div>
                ) : kycItems.length === 0 ? (
                  <div className="adm-empty">
                    Tidak ada pengajuan KYC Merchant pada filter ini.
                  </div>
                ) : (
                  <div>
                    {kycItems.map((kyc) => {
                      const isRejecting = rejectingKycId === kyc.id;
                      return (
                        <article key={kyc.id} className="adm-kyc-card">
                          <div className="adm-kyc-row">
                            <div className="adm-item-copy">
                              <div className="adm-actions-row">
                                <strong className="adm-card-title">
                                  {kyc.storeName}
                                </strong>
                                <span className="adm-item-sub">
                                  /{kyc.storeSlug}
                                </span>
                                <span
                                  className={`adm-badge ${kyc.status.toLowerCase()}`}
                                >
                                  {kyc.status}
                                </span>
                              </div>
                              <span className="adm-item-sub">
                                Pemohon:{" "}
                                <strong>
                                  {kyc.user?.displayName ?? kyc.userId}
                                </strong>
                                {kyc.user
                                  ? ` (@${kyc.user.username} · ${kyc.user.email})`
                                  : ""}
                              </span>
                              <span className="adm-item-sub">
                                Bank: {kyc.bankAccount?.bankName || "-"} (
                                {kyc.bankAccount?.holderName || "-"}) · Diajukan{" "}
                                {formatDate(kyc.createdAt)}
                              </span>
                              {kyc.rejectionReason && (
                                <span className="adm-kyc-reason">
                                  Alasan penolakan: {kyc.rejectionReason}
                                </span>
                              )}
                            </div>

                            {kyc.status === "PENDING" ? (
                              <div className="adm-actions-row">
                                <button
                                  type="button"
                                  disabled={reviewingKycId === kyc.id}
                                  onClick={() => void handleApproveKyc(kyc)}
                                  className="adm-btn-success"
                                >
                                  {reviewingKycId === kyc.id
                                    ? "Memproses..."
                                    : "Setujui KYC"}
                                </button>
                                <button
                                  type="button"
                                  disabled={reviewingKycId === kyc.id}
                                  onClick={() => {
                                    setRejectingKycId(
                                      isRejecting ? null : kyc.id,
                                    );
                                    setRejectionReason("");
                                  }}
                                  className="adm-btn-danger"
                                >
                                  {isRejecting ? "Tutup" : "Tolak"}
                                </button>
                              </div>
                            ) : (
                              <span className="adm-item-sub">
                                Ditinjau
                                {kyc.reviewer
                                  ? ` oleh @${kyc.reviewer.username}`
                                  : ""}{" "}
                                pada {formatDate(kyc.updatedAt)}
                              </span>
                            )}
                          </div>

                          {isRejecting && kyc.status === "PENDING" && (
                            <form
                              onSubmit={(e) => void handleRejectKycSubmit(e, kyc)}
                              className="adm-inline-panel"
                              style={{
                                borderRadius: 10,
                                background: "#f4f8f8",
                              }}
                            >
                              <div className="adm-field">
                                <label
                                  htmlFor={`reject-${kyc.id}`}
                                  className="adm-label"
                                >
                                  Alasan Penolakan KYC untuk {kyc.storeName}
                                </label>
                                <textarea
                                  id={`reject-${kyc.id}`}
                                  rows={3}
                                  required
                                  className="adm-textarea"
                                  placeholder="Jelaskan dokumen yang belum sesuai agar merchant dapat mengajukan ulang..."
                                  value={rejectionReason}
                                  onChange={(e) =>
                                    setRejectionReason(e.target.value)
                                  }
                                />
                              </div>
                              <div className="adm-actions-row">
                                <button
                                  type="submit"
                                  disabled={reviewingKycId === kyc.id}
                                  className="adm-btn-danger adm-btn-danger-solid"
                                >
                                  {reviewingKycId === kyc.id
                                    ? "Menolak..."
                                    : "Konfirmasi Penolakan"}
                                </button>
                                <button
                                  type="button"
                                  className="adm-btn-outline"
                                  onClick={() => setRejectingKycId(null)}
                                >
                                  Batal
                                </button>
                              </div>
                            </form>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}

                <div className="adm-pagination">
                  <span>
                    Halaman {kycMeta.page} dari{" "}
                    {Math.max(1, kycMeta.totalPages)} ({kycMeta.total} data)
                  </span>
                  <div className="adm-actions-row">
                    <button
                      type="button"
                      disabled={kycMeta.page <= 1 || kycLoading}
                      onClick={() => setKycPage((p) => Math.max(1, p - 1))}
                      className="adm-act-btn"
                    >
                      Sebelumnya
                    </button>
                    <button
                      type="button"
                      disabled={kycMeta.page >= kycMeta.totalPages || kycLoading}
                      onClick={() => setKycPage((p) => p + 1)}
                      className="adm-act-btn"
                    >
                      Berikutnya
                    </button>
                  </div>
                </div>
              </section>
            </>
          )}

          {activeTab === "disputes" && (
            <>
              <div className="adm-page-head">
                <div className="adm-page-copy">
                  <h1 className="adm-page-title">Sengketa &amp; Resolusi Escrow</h1>
                  <p className="adm-page-sub">
                    Tentukan keputusan refund ke pembeli atau pencairan dana
                    escrow ke penjual untuk pesanan berstatus sengketa.
                  </p>
                </div>
              </div>

              <div className="adm-disputes-grid">
                <section className="adm-card">
                  <div>
                    <h2 className="adm-card-title">Form Keputusan Sengketa</h2>
                    <p className="adm-card-caption">
                      Pilih pesanan sengketa dari daftar di samping atau
                      masukkan UUID pesanan secara langsung.
                    </p>
                  </div>

                  <form onSubmit={handleResolveDispute} className="adm-form">
                    <div className="adm-field">
                      <label htmlFor="dispute-order-id" className="adm-label">
                        UUID Pesanan Sengketa
                      </label>
                      <input
                        id="dispute-order-id"
                        type="text"
                        required
                        value={disputeOrderId}
                        onChange={(event) => {
                          setDisputeOrderId(event.target.value);
                          setDisputeError("");
                        }}
                        placeholder="Contoh: 7b39a3f2-8924-4d87-b9fa-9467d532a890"
                        className="adm-input"
                      />
                    </div>

                    <div className="adm-field">
                      <span className="adm-label">Keputusan Escrow</span>
                      <div className="adm-radio-grid">
                        <label
                          className={`adm-radio-card ${disputeResolution === "REFUND_BUYER" ? "selected" : ""}`}
                        >
                          <input
                            type="radio"
                            name="dispute-resolution"
                            value="REFUND_BUYER"
                            checked={disputeResolution === "REFUND_BUYER"}
                            onChange={() =>
                              setDisputeResolution("REFUND_BUYER")
                            }
                          />
                          <div className="adm-item-copy">
                            <span className="adm-item-title">
                              Refund ke Pembeli
                            </span>
                            <span className="adm-item-sub">
                              Pesanan dibatalkan dan dana escrow dikembalikan.
                            </span>
                          </div>
                        </label>

                        <label
                          className={`adm-radio-card ${disputeResolution === "RELEASE_TO_SELLER" ? "selected" : ""}`}
                        >
                          <input
                            type="radio"
                            name="dispute-resolution"
                            value="RELEASE_TO_SELLER"
                            checked={disputeResolution === "RELEASE_TO_SELLER"}
                            onChange={() =>
                              setDisputeResolution("RELEASE_TO_SELLER")
                            }
                          />
                          <div className="adm-item-copy">
                            <span className="adm-item-title">
                              Cairkan ke Penjual
                            </span>
                            <span className="adm-item-sub">
                              Pesanan selesai dan payout escrow dilepaskan.
                            </span>
                          </div>
                        </label>
                      </div>
                    </div>

                    <div className="adm-field">
                      <label htmlFor="dispute-note" className="adm-label">
                        Catatan Keputusan Admin (opsional)
                      </label>
                      <textarea
                        id="dispute-note"
                        rows={3}
                        value={disputeNote}
                        onChange={(event) => setDisputeNote(event.target.value)}
                        placeholder="Ringkasan bukti atau alasan keputusan sengketa..."
                        className="adm-textarea"
                      />
                    </div>

                    {disputeError && (
                      <div role="alert" className="adm-banner error">
                        <span>{disputeError}</span>
                      </div>
                    )}

                    {disputeResult && (
                      <div className="adm-banner success">
                        <span>
                          {disputeResult.message} (Status:{" "}
                          {disputeResult.order.status})
                        </span>
                      </div>
                    )}

                    <div>
                      <button
                        type="submit"
                        disabled={resolvingDispute}
                        className="adm-btn-primary"
                      >
                        {resolvingDispute
                          ? "Memproses..."
                          : "Simpan Keputusan Sengketa"}
                      </button>
                    </div>
                  </form>
                </section>

                <div className="adm-card">
                  <div className="adm-card-head">
                    <div>
                      <h2 className="adm-card-title">
                        Antrean Sengketa Aktif
                      </h2>
                      <p className="adm-card-caption">
                        {overview?.disputedOrders.length ?? 0} pesanan berstatus
                        sengketa
                      </p>
                    </div>
                  </div>

                  {!overview || overview.disputedOrders.length === 0 ? (
                    <p className="adm-card-caption">
                      Tidak ada sengketa pesanan yang terbuka saat ini.
                    </p>
                  ) : (
                    <div className="adm-compact-list">
                      {overview.disputedOrders.map((ord) => (
                        <div key={ord.id} className="adm-compact-row">
                          <div className="adm-item-copy">
                            <span className="adm-item-title">
                              {ord.orderNumber} · {formatCurrency(ord.totalAmount)}
                            </span>
                            <span className="adm-item-sub">
                              {ord.shopName} · @{ord.buyerUsername}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="adm-act-btn solid"
                            onClick={() => setDisputeOrderId(ord.id)}
                          >
                            Pilih
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
