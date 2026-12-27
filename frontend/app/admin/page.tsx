"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import Footer from "../components/Footer";
import { useAuth } from "../context/AuthContext";
import { apiFetch } from "../lib/api";
import "./admin.css";

type AccountStatus = "active" | "suspended" | "pending_verification";
type AdminTab = "users" | "kyc" | "disputes";
type KycStatus = "PENDING" | "APPROVED" | "REJECTED";
type DisputeResolution = "REFUND_BUYER" | "RELEASE_TO_SELLER";

const ALL_ROLES = [
  { id: "REGULAR_USER", label: "Regular User" },
  { id: "CONTENT_CREATOR", label: "Content Creator" },
  { id: "MERCHANT", label: "Merchant" },
  { id: "ADMIN", label: "Admin" },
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

interface AdminStats {
  totalUsers: number;
  activeShops: number;
  totalOrders: number;
  ordersByStatus: Record<string, number>;
  totalEscrowVolume: number;
  pendingKycCount: number;
  openDisputes: number;
}

interface AdminKycItem {
  id: string;
  userId: string;
  storeName: string;
  storeSlug: string;
  bankAccount?: { bankName?: string | null; holderName?: string | null } | null;
  warehouseAddress?: Record<string, unknown> | null;
  documents?: Record<string, unknown> | unknown[] | null;
  status: KycStatus;
  rejectionReason?: string | null;
  reviewedBy?: string | null;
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

async function adminApiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("X-Active-Role", "ADMIN");

  let response: Response;
  try {
    response = await apiFetch(path, { ...init, headers });
  } catch {
    throw new AdminRequestError("Cannot reach the backend server. Please check your connection.", 0);
  }

  const data = (await response.json().catch(() => null)) as
    | { message?: string | string[] }
    | null;

  if (!response.ok) {
    const message = Array.isArray(data?.message)
      ? data.message.join(", ")
      : data?.message || `Request failed (${response.status})`;
    throw new AdminRequestError(message, response.status);
  }

  return data as T;
}

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(amount);
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("en-US", {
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

function statusClass(status: AccountStatus): string {
  if (status === "active") return "is-active";
  if (status === "suspended") return "is-suspended";
  return "is-pending";
}

function kycClass(status: KycStatus): string {
  if (status === "APPROVED") return "is-approved";
  if (status === "REJECTED") return "is-rejected";
  return "is-pending";
}

export default function AdminPage() {
  const router = useRouter();
  const { status: authStatus, user: sessionUser, logout } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminTab>("users");
  const [adminCheckStatus, setAdminCheckStatus] = useState<"checking" | "allowed" | "denied">("checking");
  const [adminCheckNonce, setAdminCheckNonce] = useState(0);
  const [accessDenied, setAccessDenied] = useState<{ code: number; message: string } | null>(null);

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState("");
  const [statsReloadNonce, setStatsReloadNonce] = useState(0);

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [usersMeta, setUsersMeta] = useState<PaginationMeta>({
    page: 1,
    limit: 12,
    total: 0,
    totalPages: 1,
  });
  const [usersLoading, setUsersLoading] = useState(true);
  const [usersError, setUsersError] = useState("");
  const [usersReloadNonce, setUsersReloadNonce] = useState(0);
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | AccountStatus>("");
  const [usersPage, setUsersPage] = useState(1);

  const [roleModalUser, setRoleModalUser] = useState<AdminUser | null>(null);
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
  const [kycStatusFilter, setKycStatusFilter] = useState<"" | KycStatus>("PENDING");
  const [kycPage, setKycPage] = useState(1);
  const [reviewingKycId, setReviewingKycId] = useState<string | null>(null);
  const [rejectModalKyc, setRejectModalKyc] = useState<AdminKycItem | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");

  const [disputeOrderId, setDisputeOrderId] = useState("");
  const [disputeResolution, setDisputeResolution] = useState<DisputeResolution>("REFUND_BUYER");
  const [disputeNote, setDisputeNote] = useState("");
  const [resolvingDispute, setResolvingDispute] = useState(false);
  const [disputeError, setDisputeError] = useState("");
  const [disputeResult, setDisputeResult] = useState<ResolvedDisputeResult | null>(null);

  const [toast, setToast] = useState<{ message: string; type: "success" | "danger" } | null>(null);

  const showToast = useCallback((message: string, type: "success" | "danger" = "success") => {
    setToast({ message, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setUsersPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setRoleModalUser(null);
        setRejectModalKyc(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleAuthError = useCallback((err: unknown): boolean => {
    if (err instanceof AdminRequestError && (err.status === 401 || err.status === 403)) {
      setAccessDenied({
        code: err.status,
        message:
          err.status === 401
            ? "Please sign in with an administrator account to access this dashboard."
            : "Your account does not hold the active ADMIN role required to access this panel.",
      });
      return true;
    }
    return false;
  }, []);

  const fetchStats = useCallback(() => {
    setStatsLoading(true);
    setStatsError("");
    setStatsReloadNonce((n) => n + 1);
  }, []);

  const fetchUsers = useCallback(() => {
    setUsersLoading(true);
    setUsersError("");
    setUsersReloadNonce((n) => n + 1);
  }, []);

  const fetchKyc = useCallback(() => {
    setKycLoading(true);
    setKycError("");
    setKycReloadNonce((n) => n + 1);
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
                ? "Please sign in with an administrator account to access this dashboard."
                : "Your account does not hold the active ADMIN role required to access this panel.",
          });
          setAdminCheckStatus("denied");
          return;
        }

        const data = (await res.json().catch(() => null)) as {
          roles?: Array<{ roleId?: string; status?: string }>;
        } | null;

        const hasAdminRole = Array.isArray(data?.roles)
          ? data.roles.some(
              (r) => r.roleId?.toUpperCase() === "ADMIN" && r.status?.toUpperCase() === "ACTIVE",
            )
          : false;

        if (!hasAdminRole) {
          setAccessDenied({
            code: 403,
            message: "Your account does not hold the active ADMIN role required to access this panel.",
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
          message: "Unable to verify administrator permissions. Please ensure the backend is running and try again.",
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

    async function loadStats() {
      try {
        const data = await adminApiFetch<AdminStats>("/api/v1/admin/stats");
        if (cancelled) return;
        setStats(data);
        setStatsError("");
      } catch (err) {
        if (cancelled || handleAuthError(err)) return;
        setStatsError(err instanceof Error ? err.message : "Failed to load platform stats.");
      } finally {
        if (!cancelled) setStatsLoading(false);
      }
    }

    void loadStats();
    return () => {
      cancelled = true;
    };
  }, [authStatus, adminCheckStatus, statsReloadNonce, handleAuthError]);

  useEffect(() => {
    if (authStatus !== "authenticated" || adminCheckStatus !== "allowed" || accessDenied || activeTab !== "users") return;
    let cancelled = false;

    async function loadUsers() {
      try {
        const params = new URLSearchParams({
          page: String(usersPage),
          limit: "12",
        });
        if (debouncedSearch) params.set("search", debouncedSearch);
        if (roleFilter) params.set("role", roleFilter);
        if (statusFilter) params.set("status", statusFilter);

        const data = await adminApiFetch<{ data: AdminUser[]; meta: PaginationMeta }>(
          `/api/v1/admin/users?${params.toString()}`,
        );
        if (cancelled) return;
        setUsers(data.data ?? []);
        setUsersMeta(data.meta ?? { page: usersPage, limit: 12, total: 0, totalPages: 1 });
        setUsersError("");
      } catch (err) {
        if (cancelled || handleAuthError(err)) return;
        setUsersError(err instanceof Error ? err.message : "Failed to load users.");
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
    if (authStatus !== "authenticated" || adminCheckStatus !== "allowed" || accessDenied || activeTab !== "kyc") return;
    let cancelled = false;

    async function loadKyc() {
      try {
        const params = new URLSearchParams({
          page: String(kycPage),
          limit: "12",
        });
        if (kycStatusFilter) params.set("status", kycStatusFilter);

        const data = await adminApiFetch<{ data: AdminKycItem[]; meta: PaginationMeta }>(
          `/api/v1/admin/kyc?${params.toString()}`,
        );
        if (cancelled) return;
        setKycItems(data.data ?? []);
        setKycMeta(data.meta ?? { page: kycPage, limit: 12, total: 0, totalPages: 1 });
        setKycError("");
      } catch (err) {
        if (cancelled || handleAuthError(err)) return;
        setKycError(err instanceof Error ? err.message : "Failed to load KYC applications.");
      } finally {
        if (!cancelled) setKycLoading(false);
      }
    }

    void loadKyc();
    return () => {
      cancelled = true;
    };
  }, [authStatus, adminCheckStatus, accessDenied, activeTab, kycPage, kycStatusFilter, kycReloadNonce, handleAuthError]);

  const handleStatusChange = async (userId: string, nextStatus: AccountStatus) => {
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
      showToast(`User status updated to ${nextStatus.replace("_", " ")}.`);
    } catch (err) {
      if (handleAuthError(err)) return;
      showToast(err instanceof Error ? err.message : "Failed to update user status.", "danger");
    } finally {
      setUpdatingStatusId(null);
    }
  };

  const openRolesModal = (target: AdminUser) => {
    const activeIds = target.userRoles
      .filter((role) => role.status === "ACTIVE")
      .map((role) => role.roleId);
    setRoleModalUser(target);
    setSelectedRoleIds(activeIds);
  };

  const toggleRoleSelection = (roleId: string) => {
    setSelectedRoleIds((prev) =>
      prev.includes(roleId) ? prev.filter((id) => id !== roleId) : [...prev, roleId],
    );
  };

  const handleSaveRoles = async () => {
    if (!roleModalUser) return;
    const currentActive = roleModalUser.userRoles
      .filter((r) => r.status === "ACTIVE")
      .map((r) => r.roleId);

    const grant = selectedRoleIds.filter((id) => !currentActive.includes(id));
    const revoke = currentActive.filter((id) => !selectedRoleIds.includes(id));

    if (grant.length === 0 && revoke.length === 0) {
      setRoleModalUser(null);
      return;
    }

    setSavingRoles(true);
    try {
      const res = await adminApiFetch<{ user: AdminUser }>(
        `/api/v1/admin/users/${roleModalUser.id}/roles`,
        {
          method: "PATCH",
          body: JSON.stringify({
            ...(grant.length > 0 ? { grant } : {}),
            ...(revoke.length > 0 ? { revoke } : {}),
          }),
        },
      );
      setUsers((prev) => prev.map((u) => (u.id === roleModalUser.id ? res.user : u)));
      setRoleModalUser(null);
      showToast("User roles updated.");
    } catch (err) {
      if (handleAuthError(err)) return;
      showToast(err instanceof Error ? err.message : "Failed to update user roles.", "danger");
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
      showToast(`Approved Merchant KYC for ${kyc.storeName}.`);
      fetchKyc();
      fetchStats();
    } catch (err) {
      if (handleAuthError(err)) return;
      showToast(err instanceof Error ? err.message : "Failed to approve KYC.", "danger");
    } finally {
      setReviewingKycId(null);
    }
  };

  const handleRejectKycSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!rejectModalKyc) return;
    const reason = rejectionReason.trim();
    if (!reason) {
      showToast("Please provide a rejection reason.", "danger");
      return;
    }

    setReviewingKycId(rejectModalKyc.id);
    try {
      await adminApiFetch(`/api/v1/admin/kyc/${rejectModalKyc.id}/review`, {
        method: "PATCH",
        body: JSON.stringify({ decision: "REJECTED", rejectionReason: reason }),
      });
      showToast(`Rejected Merchant KYC for ${rejectModalKyc.storeName}.`);
      setRejectModalKyc(null);
      setRejectionReason("");
      fetchKyc();
      fetchStats();
    } catch (err) {
      if (handleAuthError(err)) return;
      showToast(err instanceof Error ? err.message : "Failed to reject KYC.", "danger");
    } finally {
      setReviewingKycId(null);
    }
  };

  const handleResolveDispute = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedOrderId = disputeOrderId.trim();
    if (!trimmedOrderId) {
      setDisputeError("Please enter a valid disputed Order UUID.");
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
      showToast(result.message || "Dispute resolved successfully.");
      fetchStats();
    } catch (err) {
      if (handleAuthError(err)) return;
      const msg = err instanceof Error ? err.message : "Failed to resolve dispute.";
      setDisputeError(msg);
      showToast(msg, "danger");
    } finally {
      setResolvingDispute(false);
    }
  };

  if (authStatus === "loading" || (authStatus === "authenticated" && adminCheckStatus === "checking")) {
    return (
      <div className="admin-shell">
        <main className="admin-gate-wrap">
          <div className="admin-gate-card">
            <p className="admin-gate-eyebrow">Admin Panel</p>
            <h1 className="admin-gate-title">Checking access...</h1>
            <p className="admin-gate-desc">Verifying your administrator session.</p>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  if (authStatus === "guest" || accessDenied) {
    return (
      <div className="admin-shell">
        <main className="admin-gate-wrap">
          <section className="admin-gate-card" aria-labelledby="admin-denied-title">
            <div className="admin-gate-icon is-danger" aria-hidden="true">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="11" width="18" height="11" rx="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
            </div>
            <p className="admin-gate-eyebrow is-danger">
              {accessDenied?.code === 403 ? "403 Forbidden" : "Access Denied"}
            </p>
            <h1 id="admin-denied-title" className="admin-gate-title">
              Administrator access required
            </h1>
            <p className="admin-gate-desc">
              {accessDenied?.message ??
                "Sign in with an account that holds the active ADMIN role to view platform metrics, manage users, and review Merchant KYC applications."}
            </p>
            <div className="admin-gate-actions">
              {authStatus === "guest" ? (
                <Link href="/login" className="admin-btn-primary">
                  Sign in
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setAccessDenied(null);
                    setAdminCheckStatus("checking");
                    setAdminCheckNonce((n) => n + 1);
                  }}
                  className="admin-btn-primary"
                >
                  Retry access check
                </button>
              )}
              <Link href="/" className="admin-btn-secondary">
                Back to home
              </Link>
            </div>
          </section>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="admin-shell">
      <main className="admin-main">
        <header className="admin-header">
          <div>
            <span className="admin-eyebrow">Administrator Panel</span>
            <h1 className="admin-title">Platform Operations</h1>
            <p className="admin-subtitle">
              Manage users, review Merchant KYC applications, resolve escrow disputes, and monitor live metrics.
              {sessionUser ? ` Signed in as @${sessionUser.username}.` : ""}
            </p>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.5rem" }}>
            <Link href="/" className="admin-btn-secondary" style={{ textDecoration: "none" }}>
              Back to Store
            </Link>
            <button
              type="button"
              onClick={() => {
                fetchStats();
                if (activeTab === "users") fetchUsers();
                if (activeTab === "kyc") fetchKyc();
              }}
              className="admin-btn-secondary"
            >
              Refresh data
            </button>
            <button
              type="button"
              onClick={() => {
                logout();
                router.push("/login");
              }}
              className="admin-btn-danger"
            >
              Sign out
            </button>
          </div>
        </header>

        {statsError && (
          <div role="alert" className="admin-alert admin-alert-error">
            <span>{statsError}</span>
            <button type="button" onClick={fetchStats} className="admin-alert-retry">
              Retry
            </button>
          </div>
        )}

        <section className="admin-stats-grid" aria-label="Platform summary statistics">
          <article className="admin-stat-card">
            <p className="admin-stat-label">Total Users</p>
            <p className="admin-stat-value">{statsLoading ? "—" : (stats?.totalUsers ?? 0)}</p>
          </article>
          <article className="admin-stat-card">
            <p className="admin-stat-label">Active Shops</p>
            <p className="admin-stat-value">{statsLoading ? "—" : (stats?.activeShops ?? 0)}</p>
          </article>
          <article className="admin-stat-card">
            <p className="admin-stat-label">Escrow Volume</p>
            <p className="admin-stat-value is-accent">
              {statsLoading ? "—" : formatCurrency(stats?.totalEscrowVolume ?? 0)}
            </p>
          </article>
          <article className="admin-stat-card">
            <p className="admin-stat-label">Pending KYC</p>
            <p className="admin-stat-value is-warning">
              {statsLoading ? "—" : (stats?.pendingKycCount ?? 0)}
            </p>
          </article>
          <article className="admin-stat-card">
            <p className="admin-stat-label">Open Disputes</p>
            <p className="admin-stat-value is-danger">
              {statsLoading ? "—" : (stats?.openDisputes ?? 0)}
            </p>
          </article>
        </section>

        <nav role="tablist" aria-label="Admin sections" className="admin-tabs">
          {(
            [
              { id: "users", label: "Users & Roles" },
              {
                id: "kyc",
                label: `Merchant KYC${stats && stats.pendingKycCount > 0 ? ` (${stats.pendingKycCount})` : ""}`,
              },
              {
                id: "disputes",
                label: `Dispute Resolution${stats && stats.openDisputes > 0 ? ` (${stats.openDisputes})` : ""}`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`admin-tab ${activeTab === tab.id ? "is-active" : ""}`}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        {activeTab === "users" && (
          <section className="admin-panel" aria-label="Platform users">
            <div className="admin-toolbar">
              <input
                type="search"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Search by username, email, or display name..."
                aria-label="Search users"
                className="admin-search-input"
              />
              <div className="admin-filter-group">
                <select
                  aria-label="Filter by role"
                  value={roleFilter}
                  onChange={(event) => {
                    setRoleFilter(event.target.value);
                    setUsersPage(1);
                  }}
                  className="admin-select"
                >
                  <option value="">All roles</option>
                  {ALL_ROLES.map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter by status"
                  value={statusFilter}
                  onChange={(event) => {
                    setStatusFilter(event.target.value as "" | AccountStatus);
                    setUsersPage(1);
                  }}
                  className="admin-select"
                >
                  <option value="">All statuses</option>
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                  <option value="pending_verification">Pending verification</option>
                </select>
              </div>
            </div>

            {usersError && (
              <div className="admin-card-body">
                <div role="alert" className="admin-alert admin-alert-error">
                  <span>{usersError}</span>
                  <button type="button" onClick={fetchUsers} className="admin-alert-retry">
                    Retry
                  </button>
                </div>
              </div>
            )}

            {usersLoading ? (
              <div className="admin-empty">Loading platform users...</div>
            ) : users.length === 0 ? (
              <div className="admin-empty">No users match the current search or filter criteria.</div>
            ) : (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>User</th>
                      <th>Active Roles</th>
                      <th>Status</th>
                      <th>Joined</th>
                      <th className="admin-th-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u) => {
                      const activeRoles = u.userRoles.filter((r) => r.status === "ACTIVE");
                      return (
                        <tr key={u.id}>
                          <td>
                            <div className="admin-user-cell">
                              <span className="admin-avatar">
                                {getInitials(u.displayName || u.username)}
                              </span>
                              <div>
                                <p className="admin-user-name">{u.displayName}</p>
                                <p className="admin-user-meta">
                                  @{u.username} · {u.email}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td>
                            <div className="admin-role-list">
                              {activeRoles.length > 0 ? (
                                activeRoles.map((r) => (
                                  <span key={r.id} className="admin-role-pill">
                                    {r.roleId}
                                  </span>
                                ))
                              ) : (
                                <span className="admin-muted">No active roles</span>
                              )}
                            </div>
                          </td>
                          <td>
                            <select
                              aria-label={`Change status for ${u.username}`}
                              disabled={updatingStatusId === u.id}
                              value={u.status}
                              onChange={(event) =>
                                void handleStatusChange(u.id, event.target.value as AccountStatus)
                              }
                              className={`admin-status-select ${statusClass(u.status)}`}
                            >
                              <option value="active">active</option>
                              <option value="suspended">suspended</option>
                              <option value="pending_verification">pending_verification</option>
                            </select>
                          </td>
                          <td className="admin-muted">{formatDate(u.createdAt)}</td>
                          <td className="admin-td-right">
                            <button
                              type="button"
                              onClick={() => openRolesModal(u)}
                              className="admin-btn-secondary admin-btn-sm"
                            >
                              Manage roles
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div className="admin-pagination">
              <span>
                Page {usersMeta.page} of {Math.max(1, usersMeta.totalPages)} ({usersMeta.total} total)
              </span>
              <div className="admin-pagination-actions">
                <button
                  type="button"
                  disabled={usersMeta.page <= 1 || usersLoading}
                  onClick={() => setUsersPage((p) => Math.max(1, p - 1))}
                  className="admin-btn-secondary admin-btn-sm"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={usersMeta.page >= usersMeta.totalPages || usersLoading}
                  onClick={() => setUsersPage((p) => p + 1)}
                  className="admin-btn-secondary admin-btn-sm"
                >
                  Next
                </button>
              </div>
            </div>
          </section>
        )}

        {activeTab === "kyc" && (
          <section className="admin-panel" aria-label="Merchant KYC applications">
            <div className="admin-toolbar">
              <div className="admin-panel-heading">
                <h2>Merchant KYC Applications</h2>
                <p>
                  Approving a KYC application atomically grants the MERCHANT role and creates the user&apos;s Shop.
                </p>
              </div>
              <div className="admin-filter-group">
                {(["", "PENDING", "APPROVED", "REJECTED"] as const).map((statusOption) => (
                  <button
                    key={statusOption || "ALL"}
                    type="button"
                    onClick={() => {
                      setKycStatusFilter(statusOption);
                      setKycPage(1);
                    }}
                    className={`admin-pill-filter ${kycStatusFilter === statusOption ? "is-active" : ""}`}
                  >
                    {statusOption || "ALL"}
                  </button>
                ))}
              </div>
            </div>

            {kycError && (
              <div className="admin-card-body">
                <div role="alert" className="admin-alert admin-alert-error">
                  <span>{kycError}</span>
                  <button type="button" onClick={fetchKyc} className="admin-alert-retry">
                    Retry
                  </button>
                </div>
              </div>
            )}

            {kycLoading ? (
              <div className="admin-empty">Loading KYC applications...</div>
            ) : kycItems.length === 0 ? (
              <div className="admin-empty">No Merchant KYC applications found for this filter.</div>
            ) : (
              <div>
                {kycItems.map((kyc) => (
                  <article key={kyc.id} className="admin-kyc-item">
                    <div>
                      <div className="admin-kyc-title-row">
                        <h3>{kyc.storeName}</h3>
                        <span className="admin-muted">/{kyc.storeSlug}</span>
                        <span className={`admin-badge ${kycClass(kyc.status)}`}>{kyc.status}</span>
                      </div>
                      <p className="admin-kyc-meta">
                        Applicant: <strong>{kyc.user?.displayName ?? kyc.userId}</strong>
                        {kyc.user ? ` (@${kyc.user.username} · ${kyc.user.email})` : ""}
                      </p>
                      <p className="admin-kyc-meta">
                        Bank: {kyc.bankAccount?.bankName || "-"} ({kyc.bankAccount?.holderName || "-"}) · Submitted{" "}
                        {formatDate(kyc.createdAt)}
                      </p>
                      {kyc.rejectionReason && (
                        <p className="admin-kyc-reason">Rejection reason: {kyc.rejectionReason}</p>
                      )}
                    </div>

                    {kyc.status === "PENDING" ? (
                      <div className="admin-kyc-actions">
                        <button
                          type="button"
                          disabled={reviewingKycId === kyc.id}
                          onClick={() => void handleApproveKyc(kyc)}
                          className="admin-btn-success admin-btn-sm"
                        >
                          {reviewingKycId === kyc.id ? "Processing..." : "Approve"}
                        </button>
                        <button
                          type="button"
                          disabled={reviewingKycId === kyc.id}
                          onClick={() => {
                            setRejectModalKyc(kyc);
                            setRejectionReason("");
                          }}
                          className="admin-btn-danger admin-btn-sm"
                        >
                          Reject
                        </button>
                      </div>
                    ) : (
                      <p className="admin-muted">
                        Reviewed{kyc.reviewer ? ` by @${kyc.reviewer.username}` : ""} on {formatDate(kyc.updatedAt)}
                      </p>
                    )}
                  </article>
                ))}
              </div>
            )}

            <div className="admin-pagination">
              <span>
                Page {kycMeta.page} of {Math.max(1, kycMeta.totalPages)} ({kycMeta.total} total)
              </span>
              <div className="admin-pagination-actions">
                <button
                  type="button"
                  disabled={kycMeta.page <= 1 || kycLoading}
                  onClick={() => setKycPage((p) => Math.max(1, p - 1))}
                  className="admin-btn-secondary admin-btn-sm"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={kycMeta.page >= kycMeta.totalPages || kycLoading}
                  onClick={() => setKycPage((p) => p + 1)}
                  className="admin-btn-secondary admin-btn-sm"
                >
                  Next
                </button>
              </div>
            </div>
          </section>
        )}

        {activeTab === "disputes" && (
          <section className="admin-disputes-grid" aria-label="Dispute resolution">
            <div className="admin-panel admin-card-body">
              <div className="admin-panel-heading">
                <h2>Resolve Disputed Order</h2>
                <p>
                  Enter the UUID of a disputed order to either refund the buyer or release escrow funds to the seller.
                </p>
              </div>

              <form onSubmit={handleResolveDispute} className="admin-form">
                <div>
                  <label htmlFor="dispute-order-id" className="admin-field-label">
                    Disputed Order UUID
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
                    placeholder="e.g. 7b39a3f2-8924-4d87-b9fa-9467d532a890"
                    className="admin-input"
                  />
                </div>

                <div>
                  <span className="admin-field-label">Resolution Decision</span>
                  <div className="admin-radio-grid">
                    <label
                      className={`admin-radio-card ${disputeResolution === "REFUND_BUYER" ? "is-selected" : ""}`}
                    >
                      <input
                        type="radio"
                        name="dispute-resolution"
                        value="REFUND_BUYER"
                        checked={disputeResolution === "REFUND_BUYER"}
                        onChange={() => setDisputeResolution("REFUND_BUYER")}
                      />
                      <div>
                        <p className="admin-radio-title">Refund Buyer</p>
                        <p className="admin-radio-desc">Sets order to cancelled &amp; escrow to refunded.</p>
                      </div>
                    </label>
                    <label
                      className={`admin-radio-card ${disputeResolution === "RELEASE_TO_SELLER" ? "is-selected" : ""}`}
                    >
                      <input
                        type="radio"
                        name="dispute-resolution"
                        value="RELEASE_TO_SELLER"
                        checked={disputeResolution === "RELEASE_TO_SELLER"}
                        onChange={() => setDisputeResolution("RELEASE_TO_SELLER")}
                      />
                      <div>
                        <p className="admin-radio-title">Release to Seller</p>
                        <p className="admin-radio-desc">Sets order to completed &amp; releases escrow payout.</p>
                      </div>
                    </label>
                  </div>
                </div>

                <div>
                  <label htmlFor="dispute-note" className="admin-field-label">
                    Admin Resolution Note (optional)
                  </label>
                  <textarea
                    id="dispute-note"
                    rows={3}
                    value={disputeNote}
                    onChange={(event) => setDisputeNote(event.target.value)}
                    placeholder="Document evidence reviewed or reason for this ruling..."
                    className="admin-textarea"
                  />
                </div>

                {disputeError && (
                  <div role="alert" className="admin-alert admin-alert-error">
                    <span>{disputeError}</span>
                  </div>
                )}

                {disputeResult && (
                  <div className="admin-alert admin-alert-success">
                    <div>
                      <strong>{disputeResult.message}</strong>
                      <p>
                        Order status: <strong>{disputeResult.order.status}</strong>
                        {disputeResult.escrowTransaction
                          ? ` · Escrow status: ${disputeResult.escrowTransaction.paymentStatus}`
                          : ""}
                      </p>
                    </div>
                  </div>
                )}

                <div>
                  <button type="submit" disabled={resolvingDispute} className="admin-btn-primary">
                    {resolvingDispute ? "Resolving dispute..." : "Submit resolution"}
                  </button>
                </div>
              </form>
            </div>

            <aside className="admin-panel admin-card-body">
              <div className="admin-panel-heading">
                <h2>Orders by Status</h2>
                <p>
                  Total orders tracked: <strong>{stats?.totalOrders ?? 0}</strong>
                </p>
              </div>
              <dl className="admin-status-list">
                {Object.entries(stats?.ordersByStatus ?? {}).map(([orderStatus, count]) => (
                  <div key={orderStatus} className="admin-status-row">
                    <dt>{orderStatus}</dt>
                    <dd className={orderStatus === "disputed" && count > 0 ? "is-danger" : ""}>
                      {count}
                    </dd>
                  </div>
                ))}
              </dl>
            </aside>
          </section>
        )}
      </main>

      {roleModalUser && (
        <div
          className="admin-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setRoleModalUser(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="manage-roles-title"
            className="admin-modal"
          >
            <h2 id="manage-roles-title">Manage Roles — @{roleModalUser.username}</h2>
            <p className="admin-modal-sub">
              Select active RBAC roles for {roleModalUser.displayName}.
            </p>
            <div className="admin-role-options">
              {ALL_ROLES.map((role) => (
                <label key={role.id} className="admin-role-option">
                  <div>
                    <p className="admin-user-name">{role.label}</p>
                    <p className="admin-user-meta">{role.id}</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={selectedRoleIds.includes(role.id)}
                    onChange={() => toggleRoleSelection(role.id)}
                  />
                </label>
              ))}
            </div>
            <div className="admin-modal-actions">
              <button
                type="button"
                onClick={() => setRoleModalUser(null)}
                className="admin-btn-secondary admin-btn-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingRoles}
                onClick={() => void handleSaveRoles()}
                className="admin-btn-primary admin-btn-sm"
              >
                {savingRoles ? "Saving..." : "Save roles"}
              </button>
            </div>
          </section>
        </div>
      )}

      {rejectModalKyc && (
        <div
          className="admin-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setRejectModalKyc(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="reject-kyc-title"
            className="admin-modal"
          >
            <h2 id="reject-kyc-title">Reject Merchant KYC</h2>
            <p className="admin-modal-sub">
              Provide a clear reason for rejecting <strong>{rejectModalKyc.storeName}</strong>.
            </p>
            <form onSubmit={handleRejectKycSubmit} className="admin-form">
              <textarea
                rows={4}
                required
                value={rejectionReason}
                onChange={(event) => setRejectionReason(event.target.value)}
                placeholder="e.g. Uploaded ID document is blurry or does not match applicant name."
                className="admin-textarea"
              />
              <div className="admin-modal-actions">
                <button
                  type="button"
                  onClick={() => setRejectModalKyc(null)}
                  className="admin-btn-secondary admin-btn-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reviewingKycId === rejectModalKyc.id}
                  className="admin-btn-danger admin-btn-danger-solid admin-btn-sm"
                >
                  {reviewingKycId === rejectModalKyc.id ? "Rejecting..." : "Confirm reject"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {toast && (
        <div role="status" className={`admin-toast ${toast.type === "danger" ? "is-danger" : ""}`}>
          {toast.message}
        </div>
      )}

      <Footer />
    </div>
  );
}
