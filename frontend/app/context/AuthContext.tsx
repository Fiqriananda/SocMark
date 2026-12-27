"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { apiFetch, HAS_API } from "../lib/api";
import {
  isActiveRole,
  ROLE_META,
  rolesFromDbRole,
  type ActiveRole,
  type DbRole,
} from "../lib/roles";
import {
  decodeJwt,
  readStorage,
  ROLE_CHANGED_EVENT,
  STORAGE_KEYS,
  writeRoleCookie,
  writeStorage,
  type RoleChangedDetail,
} from "../lib/session";

export interface SessionUser {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  roles: ActiveRole[];
}

export type AuthStatus = "loading" | "guest" | "authenticated";

interface PrefetchedRolesPayload {
  roles?: Array<{ roleId?: string; status?: string }>;
}

interface AuthContextValue {
  status: AuthStatus;
  user: SessionUser | null;
  activeRole: ActiveRole;
  isSwitchingRole: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  switchRole: (target: ActiveRole) => Promise<void>;
  refreshRoles: (prefetched?: PrefetchedRolesPayload) => Promise<ActiveRole[]>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

interface JwtPayload {
  sub?: string;
  username?: string;
  role?: DbRole;
  roles?: string[];
  exp?: number;
}

function mapApiRoleIds(roleIds: string[]): ActiveRole[] {
  const nextSet = new Set<ActiveRole>(["buyer"]);
  for (const roleId of roleIds) {
    if (roleId === "CONTENT_CREATOR") nextSet.add("creator");
    if (roleId === "MERCHANT") nextSet.add("merchant");
    if (roleId === "ADMIN") {
      nextSet.add("creator");
      nextSet.add("merchant");
    }
  }
  return Array.from(nextSet);
}

function userFromToken(token: string): SessionUser | null {
  const payload = decodeJwt<JwtPayload>(token);
  if (!payload?.sub) return null;
  if (payload.exp && payload.exp * 1000 < Date.now()) return null;
  const username = payload.username ?? "user";
  const roles =
    Array.isArray(payload.roles) && payload.roles.length > 0
      ? mapApiRoleIds(payload.roles)
      : rolesFromDbRole(payload.role);
  return {
    id: payload.sub,
    username,
    displayName: username,
    avatarUrl: null,
    roles,
  };
}

/** Demo session used only when NEXT_PUBLIC_API_URL is not configured. */
function demoUser(email: string): SessionUser {
  const username = email.split("@")[0] || "demo";
  return {
    id: "demo-user",
    username,
    displayName: username,
    avatarUrl: "/images/avatar.jpg",
    roles: ["buyer", "creator", "merchant"],
  };
}

function readStoredUser(): SessionUser | null {
  const raw = readStorage(STORAGE_KEYS.user);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as SessionUser;
    if (parsed && typeof parsed.id === "string" && Array.isArray(parsed.roles)) {
      return { ...parsed, roles: parsed.roles.filter(isActiveRole) };
    }
  } catch {
    /* corrupted entry: treat as guest */
  }
  return null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<SessionUser | null>(null);
  const [activeRole, setActiveRole] = useState<ActiveRole>("buyer");
  const [isSwitchingRole, setIsSwitchingRole] = useState(false);
  const activeRoleRef = useRef<ActiveRole>("buyer");
  const userRef = useRef<SessionUser | null>(null);
  const sessionVersionRef = useRef(0);

  const setSessionUser = useCallback((next: SessionUser | null) => {
    userRef.current = next;
    setUser(next);
  }, []);

  const applyRole = useCallback((role: ActiveRole) => {
    activeRoleRef.current = role;
    setActiveRole(role);
    writeStorage(STORAGE_KEYS.activeRole, role);
    writeRoleCookie(role);
  }, []);

  // Restore session on first client render (kept out of render to avoid hydration mismatch).
  useEffect(() => {
    const token = readStorage(STORAGE_KEYS.token);
    const stored = readStoredUser();
    const resolved = stored ?? (token ? userFromToken(token) : null);

    /* eslint-disable react-hooks/set-state-in-effect -- one-time client-only rehydration from localStorage */
    if (!token || !resolved) {
      setSessionUser(null);
      setStatus("guest");
      return;
    }
    const savedRole = readStorage(STORAGE_KEYS.activeRole);
    const role = isActiveRole(savedRole) && resolved.roles.includes(savedRole) ? savedRole : "buyer";
    setSessionUser(resolved);
    applyRole(role);
    setStatus("authenticated");
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [applyRole, setSessionUser]);

  // Keep tabs in sync (login/logout/role switch in another tab).
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEYS.activeRole && isActiveRole(event.newValue)) {
        activeRoleRef.current = event.newValue;
        setActiveRole(event.newValue);
      }
      if (event.key === STORAGE_KEYS.token && !event.newValue) {
        sessionVersionRef.current += 1;
        setSessionUser(null);
        setStatus("guest");
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [setSessionUser]);

  const login = useCallback(
    async (email: string, password: string) => {
      let token: string;
      let nextUser: SessionUser;

      if (HAS_API) {
        const res = await apiFetch("/auth/login", {
          method: "POST",
          body: JSON.stringify({ email, password }),
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { message?: string } | null;
          throw new Error(body?.message ?? "Login gagal. Periksa email dan password.");
        }
        const data = (await res.json()) as { accessToken: string };
        token = data.accessToken;
        const decoded = userFromToken(token);
        if (!decoded) throw new Error("Token sesi tidak valid.");
        nextUser = decoded;
      } else {
        token = "demo-token";
        nextUser = demoUser(email);
      }

      sessionVersionRef.current += 1;
      writeStorage(STORAGE_KEYS.token, token);
      writeStorage(STORAGE_KEYS.user, JSON.stringify(nextUser));
      setSessionUser(nextUser);
      applyRole("buyer");
      setStatus("authenticated");
    },
    [applyRole, setSessionUser],
  );

  const logout = useCallback(() => {
    sessionVersionRef.current += 1;
    writeStorage(STORAGE_KEYS.token, null);
    writeStorage(STORAGE_KEYS.user, null);
    writeStorage(STORAGE_KEYS.activeRole, null);
    writeRoleCookie(null);
    activeRoleRef.current = "buyer";
    setActiveRole("buyer");
    setSessionUser(null);
    setStatus("guest");
  }, [setSessionUser]);

  const switchRole = useCallback(
    async (target: ActiveRole) => {
      const previous = activeRoleRef.current;
      const currentUser = userRef.current;
      if (target === previous || !currentUser || !currentUser.roles.includes(target)) return;

      // Optimistic: header/pill update instantly, no page reload.
      applyRole(target);
      setIsSwitchingRole(true);

      try {
        if (HAS_API) {
          const res = await apiFetch("/api/v1/me/switch-role", {
            method: "POST",
            body: JSON.stringify({ role: ROLE_META[target].apiRole }),
          });
          // 404/501: endpoint not shipped yet -> keep the local switch.
          if (res.status === 401 || res.status === 403) {
            throw new Error("Role tidak diizinkan untuk akun ini.");
          }
          if (res.ok) {
            const data = (await res.json().catch(() => null)) as { accessToken?: string } | null;
            if (data?.accessToken) writeStorage(STORAGE_KEYS.token, data.accessToken);
          }
        }
        const detail: RoleChangedDetail = { previousRole: previous, activeRole: target };
        window.dispatchEvent(new CustomEvent<RoleChangedDetail>(ROLE_CHANGED_EVENT, { detail }));
      } catch (error) {
        applyRole(previous); // roll back on explicit rejection
        throw error;
      } finally {
        setIsSwitchingRole(false);
      }
    },
    [applyRole],
  );

  const refreshRoles = useCallback(
    async (prefetched?: PrefetchedRolesPayload): Promise<ActiveRole[]> => {
      const currentUser = userRef.current;
      if (!currentUser) return [];

      if (!HAS_API) {
        return currentUser.roles;
      }

      const reqVersion = sessionVersionRef.current;

      try {
        let data: PrefetchedRolesPayload | null = prefetched ?? null;

        if (!data) {
          const res = await apiFetch("/api/v1/me/roles", { method: "GET" });
          if (!res.ok) {
            return userRef.current?.roles ?? currentUser.roles;
          }
          data = (await res.json().catch(() => null)) as PrefetchedRolesPayload | null;
        }

        // Abort write if user logged out or switched sessions while request was in flight.
        if (sessionVersionRef.current !== reqVersion || !readStorage(STORAGE_KEYS.token)) {
          return [];
        }

        if (!Array.isArray(data?.roles)) {
          return userRef.current?.roles ?? currentUser.roles;
        }

        const activeIds = data.roles
          .filter((entry) => entry.status === "ACTIVE" && typeof entry.roleId === "string")
          .map((entry) => entry.roleId as string);
        const nextRoles = mapApiRoleIds(activeIds);

        const latestUser = userRef.current;
        if (!latestUser) return [];

        const updatedUser: SessionUser = { ...latestUser, roles: nextRoles };
        writeStorage(STORAGE_KEYS.user, JSON.stringify(updatedUser));
        setSessionUser(updatedUser);
        return nextRoles;
      } catch {
        return userRef.current?.roles ?? currentUser.roles;
      }
    },
    [setSessionUser],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      activeRole,
      isSwitchingRole,
      login,
      logout,
      switchRole,
      refreshRoles,
    }),
    [status, user, activeRole, isSwitchingRole, login, logout, switchRole, refreshRoles],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
