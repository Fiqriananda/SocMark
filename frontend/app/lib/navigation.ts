export interface NavTab {
  label: string;
  href: string;
  live?: boolean;
  isActive: (pathname: string) => boolean;
}

export const NAV_TABS: NavTab[] = [
  { label: "Feed", href: "/", isActive: (p) => p === "/" || p.startsWith("/feed") },
  { label: "Shop", href: "/products", isActive: (p) => p.startsWith("/products") },
  { label: "Discover", href: "/discover", isActive: (p) => p.startsWith("/discover") },
  { label: "Orders", href: "/orders", isActive: (p) => p.startsWith("/orders") },
];

export const SHELL_HIDDEN_ROUTES = [
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/admin",
  "/merchant",
  "/creator",
];

export function isShellHidden(pathname: string): boolean {
  return SHELL_HIDDEN_ROUTES.some((r) => pathname === r || pathname.startsWith(`${r}/`));
}
