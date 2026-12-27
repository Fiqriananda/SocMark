"use client";

import Link from "next/link";
import { useAuth } from "../../context/AuthContext";
import { useCart } from "../../context/CartContext";
import { CountBadge, useBumpOnIncrease } from "./NavActionBadges";
import { openSearchPalette } from "./GlobalSearchInput";
import { Wordmark } from "./GlobalNavbar";
import RoleSwitcherDropdown from "./RoleSwitcherDropdown";

/** Compact header for < 768px. */
export default function MobileTopBar() {
  const { status, user, activeRole, isSwitchingRole, switchRole } = useAuth();
  const { cartCount } = useCart();
  const bump = useBumpOnIncrease(cartCount);

  return (
    <header className="gn-mobile-top">
      <Wordmark />
      <div className="gn-mobile-top-actions">
        <button
          type="button"
          className="gn-mobile-icon-btn"
          onClick={openSearchPalette}
          aria-label="Cari produk, kreator, dan toko"
        >
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="10.8" cy="10.8" r="6.3" />
            <path d="m15.5 15.5 4 4" />
          </svg>
        </button>

        {status === "authenticated" && user && (
          <>
            <Link
              href="/cart"
              className="gn-mobile-icon-btn"
              aria-label={cartCount > 0 ? `Cart, ${cartCount} item` : "Cart"}
            >
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M3.5 4.5h2l2.2 10.1a2 2 0 0 0 2 1.6h7.8a2 2 0 0 0 1.9-1.4l1.3-6.3H6.2" />
                <circle cx="10" cy="19.5" r="1" />
                <circle cx="17" cy="19.5" r="1" />
              </svg>
              <CountBadge count={cartCount} bump={bump} />
            </Link>
            <RoleSwitcherDropdown
              compact
              activeRole={activeRole}
              availableRoles={user.roles}
              isSwitching={isSwitchingRole}
              onSwitchRole={switchRole}
            />
          </>
        )}

        {status === "guest" && (
          <Link href="/login" className="gn-btn gn-btn-solid gn-btn-sm">
            Login
          </Link>
        )}
      </div>
    </header>
  );
}
