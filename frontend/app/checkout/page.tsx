"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import AlertBanner from "../components/AlertBanner";
import Footer from "../components/Footer";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import {
  ApiError,
  createCheckout,
  HAS_API,
  payCheckoutOrder,
  previewCheckout,
  type CheckoutCourier,
  type CheckoutOrderDto,
  type CheckoutPaymentMethod,
  type CheckoutPreviewResponseDto,
  type CheckoutShippingAddressDto,
} from "../lib/api";
import { readStorage, writeStorage } from "../lib/session";
import "./checkout.css";

const CHECKOUT_ADDRESS_KEY = "socmark:checkoutAddress";
const CHECKOUT_SELECTION_KEY = "socmark:checkoutSelection";

interface StoredCheckoutSelection {
  cartItemIds?: string[];
  promoCode?: string | null;
}

function readCheckoutSelection(): StoredCheckoutSelection {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.sessionStorage.getItem(CHECKOUT_SELECTION_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as StoredCheckoutSelection;
    return {
      cartItemIds: Array.isArray(parsed.cartItemIds)
        ? parsed.cartItemIds.filter((id): id is string => typeof id === "string" && id.length > 0)
        : undefined,
      promoCode: typeof parsed.promoCode === "string" ? parsed.promoCode : null,
    };
  } catch {
    return {};
  }
}

const COURIERS: ReadonlyArray<{
  id: CheckoutCourier;
  name: string;
  desc: string;
  price: number;
}> = [
  {
    id: "express",
    name: "Express Escrow Courier (1-2 Days)",
    desc: "Includes real-time GPS tracking & insurance",
    price: 12,
  },
  {
    id: "standard",
    name: "Standard Postal Delivery (3-5 Days)",
    desc: "Regular recorded parcel delivery",
    price: 5,
  },
];

const PAYMENTS: ReadonlyArray<{
  id: CheckoutPaymentMethod;
  title: string;
  icon: "bank" | "card" | "wallet";
}> = [
  { id: "va", title: "Virtual Account / Instant Bank Transfer", icon: "bank" },
  { id: "card", title: "Credit / Debit Card (Visa, Mastercard)", icon: "card" },
  { id: "wallet", title: "E-Wallet (GoPay, OVO, ShopeePay)", icon: "wallet" },
];

const formatUSD = (n: number) => `$${n.toFixed(2)}`;

function readSavedAddress(): CheckoutShippingAddressDto {
  const raw = readStorage(CHECKOUT_ADDRESS_KEY);
  if (!raw) return { name: "", phone: "", full: "" };
  try {
    const parsed = JSON.parse(raw) as Partial<CheckoutShippingAddressDto>;
    return {
      name: typeof parsed.name === "string" ? parsed.name : "",
      phone: typeof parsed.phone === "string" ? parsed.phone : "",
      full: typeof parsed.full === "string" ? parsed.full : "",
    };
  } catch {
    return { name: "", phone: "", full: "" };
  }
}

/* ---------- Ikon inline SVG ---------- */
const svgProps = {
  xmlns: "http://www.w3.org/2000/svg",
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

const CheckIcon = () => (
  <svg className="step-check" {...svgProps}>
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

const LocationPinIcon = () => (
  <svg className="location-pin-icon" {...svgProps}>
    <path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0 1 18 0z" />
    <circle cx="12" cy="10" r="3" />
  </svg>
);

const TruckIcon = () => (
  <svg className="truck-icon" {...svgProps}>
    <rect x="1" y="3" width="15" height="13" />
    <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
    <circle cx="5.5" cy="18.5" r="2.5" />
    <circle cx="18.5" cy="18.5" r="2.5" />
  </svg>
);

const CreditCardIcon = ({ className = "credit-card-icon" }: { className?: string }) => (
  <svg className={className} {...svgProps}>
    <rect x="1" y="4" width="22" height="16" rx="2" ry="2" />
    <line x1="1" y1="10" x2="23" y2="10" />
  </svg>
);

const ShieldLockIcon = () => (
  <svg className="shield-lock-icon" {...svgProps}>
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    <rect x="9" y="11" width="6" height="5" rx="1" />
    <path d="M10 11V9a2 2 0 0 1 4 0v2" />
  </svg>
);

const BankIcon = () => (
  <svg className="bank-icon" {...svgProps}>
    <path d="M3 21h18" />
    <path d="M3 10h18" />
    <path d="M12 3 3 10h18z" />
    <path d="M5 10v8M9 10v8M15 10v8M19 10v8" />
  </svg>
);

const WalletIcon = () => (
  <svg className="wallet-icon" {...svgProps}>
    <path d="M20 12V8H6a2 2 0 0 1 0-4h12v4" />
    <path d="M4 6v12a2 2 0 0 0 2 2h14v-4" />
    <path d="M18 12a2 2 0 0 0 0 4h4v-4z" />
  </svg>
);

const LockIcon = () => (
  <svg className="lock-icon" {...svgProps}>
    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </svg>
);

const PaymentIcon = ({ type }: { type: (typeof PAYMENTS)[number]["icon"] }) => {
  if (type === "bank") return <BankIcon />;
  if (type === "card") return <CreditCardIcon className="card-icon" />;
  return <WalletIcon />;
};

function CheckoutSummarySkeleton() {
  return (
    <div className="checkout-skeleton-list" aria-busy="true" aria-label="Loading order summary">
      {[0, 1].map((idx) => (
        <div className="checkout-skeleton-row" key={idx}>
          <div className="checkout-skeleton-thumb" />
          <div className="checkout-skeleton-lines">
            <div className="checkout-skeleton-line" />
            <div className="checkout-skeleton-line short" />
          </div>
        </div>
      ))}
      <div className="checkout-skeleton-line" />
      <div className="checkout-skeleton-line short" />
      <div className="checkout-skeleton-line" />
    </div>
  );
}

/* ---------- Halaman ---------- */
export default function CheckoutPage() {
  const router = useRouter();
  const { status: authStatus, user } = useAuth();
  const { hydrated: cartHydrated, cartCount, refreshCart, clearCart } = useCart();

  const submittingRef = useRef(false);
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [courier, setCourier] = useState<CheckoutCourier>("express");
  const [paymentMethod, setPaymentMethod] = useState<CheckoutPaymentMethod>("va");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [preview, setPreview] = useState<CheckoutPreviewResponseDto | null>(null);
  const [loadedPreviewKey, setLoadedPreviewKey] = useState("");
  const [previewNonce, setPreviewNonce] = useState(0);
  const [errorMessage, setErrorMessage] = useState("");
  const [confirmedOrders, setConfirmedOrders] = useState<CheckoutOrderDto[] | null>(null);

  const [showAddressModal, setShowAddressModal] = useState(false);
  const [address, setAddress] = useState<CheckoutShippingAddressDto>(() => readSavedAddress());
  const [draft, setDraft] = useState<CheckoutShippingAddressDto>(address);
  const [selection] = useState<StoredCheckoutSelection>(() => readCheckoutSelection());
  const selectedCartItemIds = selection.cartItemIds && selection.cartItemIds.length > 0 ? selection.cartItemIds : undefined;
  const appliedPromoCode = selection.promoCode ?? null;

  useEffect(() => {
    if (!showAddressModal) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setShowAddressModal(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showAddressModal]);

  const isAuthenticated = authStatus === "authenticated";
  const isEmptyCart =
    isAuthenticated &&
    cartHydrated &&
    cartCount === 0 &&
    !confirmedOrders;
  const canQueryApi = HAS_API && isAuthenticated && cartHydrated && cartCount > 0;
  const previewRequestKey =
    canQueryApi && !confirmedOrders ? `${courier}:${paymentMethod}:${previewNonce}` : "";
  const previewLoading =
    authStatus === "loading" ||
    (isAuthenticated && !cartHydrated && !confirmedOrders) ||
    (canQueryApi && !confirmedOrders && loadedPreviewKey !== previewRequestKey);
  const activePreview = canQueryApi ? preview : null;

  const hasValidAddress =
    address.name.trim().length > 0 &&
    address.phone.trim().length > 0 &&
    address.full.trim().length > 0;

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (authStatus === "guest") {
      router.replace("/login?next=/checkout");
    }
  }, [authStatus, router]);

  useEffect(() => {
    if (!canQueryApi || confirmedOrders) return;

    let cancelled = false;

    async function loadPreview() {
      try {
        const data = await previewCheckout({
          courier,
          paymentMethod,
          ...(selectedCartItemIds ? { cartItemIds: selectedCartItemIds } : {}),
        });
        if (!cancelled) {
          setPreview(data);
          setErrorMessage("");
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) {
          router.replace("/login?next=/checkout");
          return;
        }
        setPreview(null);
        setErrorMessage(
          err instanceof Error ? err.message : "Failed to load checkout summary.",
        );
      } finally {
        if (!cancelled) {
          setLoadedPreviewKey(previewRequestKey);
        }
      }
    }

    void loadPreview();
    return () => {
      cancelled = true;
    };
  }, [canQueryApi, confirmedOrders, courier, paymentMethod, previewRequestKey, router, selectedCartItemIds]);

  const openAddressModal = () => {
    setDraft({
      name: address.name || user?.displayName || user?.username || "",
      phone: address.phone,
      full: address.full,
    });
    setShowAddressModal(true);
  };

  const saveAddress = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned: CheckoutShippingAddressDto = {
      name: draft.name.trim(),
      phone: draft.phone.trim(),
      full: draft.full.trim(),
    };
    if (!cleaned.name || !cleaned.phone || !cleaned.full) return;
    setAddress(cleaned);
    writeStorage(CHECKOUT_ADDRESS_KEY, JSON.stringify(cleaned));
    setErrorMessage("");
    setShowAddressModal(false);
  };

  const handlePlaceOrder = async () => {
    if (submittingRef.current || isSubmitting || previewLoading) return;

    if (!HAS_API) {
      setErrorMessage(
        "Backend API URL is not configured. Set NEXT_PUBLIC_API_URL to complete live checkout.",
      );
      return;
    }

    if (!isAuthenticated) {
      router.replace("/login");
      return;
    }

    if (!hasValidAddress) {
      setErrorMessage("Please enter your shipping address before placing your order.");
      openAddressModal();
      return;
    }

    if (!activePreview || activePreview.shops.length === 0) {
      setErrorMessage("Your cart has no items ready for checkout.");
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setErrorMessage("");

    try {
      const created = await createCheckout({
        shippingAddress: {
          name: address.name.trim(),
          phone: address.phone.trim(),
          full: address.full.trim(),
        },
        paymentMethod,
        courier,
        ...(selectedCartItemIds ? { cartItemIds: selectedCartItemIds } : {}),
      });

      const paidOrders: CheckoutOrderDto[] = [];
      for (const order of created.orders) {
        const paid = await payCheckoutOrder(order.id, { paymentMethod });
        paidOrders.push(paid);
      }

      try {
        window.sessionStorage.removeItem(CHECKOUT_SELECTION_KEY);
      } catch {
        void 0;
      }
      if (!selectedCartItemIds) {
        await clearCart();
      }
      await refreshCart();
      setConfirmedOrders(paidOrders);

      const orderNumbers = paidOrders.map((o) => o.orderNumber).join(",");
      redirectTimerRef.current = setTimeout(() => {
        const params = new URLSearchParams({
          checkout: "success",
          count: String(paidOrders.length),
          ...(orderNumbers ? { orders: orderNumbers } : {}),
        });
        router.push(`/orders?${params.toString()}`);
      }, 2200);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login");
        return;
      }
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Checkout failed. Please review your items and try again.",
      );
      if (err instanceof ApiError && err.status === 400) {
        setLoadedPreviewKey("");
      }
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const isConfirmed = Boolean(confirmedOrders && confirmedOrders.length > 0);
  const canSubmit =
    !isSubmitting &&
    !previewLoading &&
    HAS_API &&
    isAuthenticated &&
    Boolean(activePreview && activePreview.shops.length > 0);

  return (
    <div className="checkout-page">
      <main className="checkout-container">
        <header className="checkout-header">
          <div className="checkout-heading">
            <div className="checkout-heading-badge">
              <span className="checkout-badge-pulse" aria-hidden="true" />
              Secure shopping
            </div>
            <h1>Checkout</h1>
            <p>Review your order, delivery, and escrow payment details before placing your order.</p>
          </div>
          <div className="step-indicator">
            <span className="step completed">
              <CheckIcon /> Cart
            </span>
            <span className="step-separator">──</span>
            <span className={`step ${isConfirmed ? "completed" : "active"}`}>
              {isConfirmed && <CheckIcon />} 2. Checkout &amp; Shipping
            </span>
            <span className="step-separator">──</span>
            <span className={`step ${isConfirmed ? "completed" : "pending"}`}>
              {isConfirmed && <CheckIcon />} 3. Payment Success
            </span>
          </div>
        </header>

        {!HAS_API && (
          <div className="checkout-alert-wrap">
            <AlertBanner
              type="error"
              message="Backend API is not configured (NEXT_PUBLIC_API_URL). Connect the backend to load your cart and complete escrow checkout."
            />
          </div>
        )}

        {errorMessage && (
          <div className="checkout-alert-wrap">
            <AlertBanner type="error" message={errorMessage} />
          </div>
        )}

        {isEmptyCart ? (
          <section className="checkout-confirmation-card" aria-live="polite">
            <div className="checkout-confirmation-header">
              <div>
                <h2>Your Cart is Empty</h2>
                <p>
                  You have no items in your cart ready for escrow checkout.
                  Add products from the catalog or feed first.
                </p>
              </div>
            </div>
            <div className="checkout-confirmation-actions">
              <Link href="/products" className="btn-primary">
                Explore Products
              </Link>
              <Link href="/cart" className="checkout-link-btn">
                View Cart
              </Link>
            </div>
          </section>
        ) : isConfirmed && confirmedOrders ? (
          <section className="checkout-confirmation-card" aria-live="polite">
            <div className="checkout-confirmation-header">
              <div className="checkout-confirmation-icon" aria-hidden="true">
                <CheckIcon />
              </div>
              <div>
                <h2>Payment Confirmed &amp; Funds Held in Escrow</h2>
                <p>
                  {confirmedOrders.length > 1
                    ? `Your cart was split into ${confirmedOrders.length} separate shop orders, each protected individually by SocMark Escrow.`
                    : `Order ${confirmedOrders[0].orderNumber} is now paid and protected by SocMark Escrow.`}
                </p>
              </div>
            </div>

            <div className="checkout-confirmed-orders">
              {confirmedOrders.map((order) => (
                <article className="checkout-confirmed-order" key={order.id}>
                  <div className="checkout-confirmed-order-top">
                    <strong>#{order.orderNumber}</strong>
                    <span className="checkout-escrow-pill">
                      {order.escrowStatus ?? "in_escrow"}
                    </span>
                  </div>
                  <p className="checkout-confirmed-shop">
                    {order.shop?.shopName ?? "SocMark Store"}
                  </p>
                  <p className="checkout-confirmed-meta">
                    {order.items.length}{" "}
                    {order.items.length === 1 ? "item" : "items"} · Total:{" "}
                    <strong>{formatUSD(order.totalAmount)}</strong>
                  </p>
                </article>
              ))}
            </div>

            <div className="checkout-confirmation-actions">
              <p className="checkout-redirect-note">
                Redirecting you to My Orders with live tracking status...
              </p>
              <Link
                href={`/orders?checkout=success&count=${confirmedOrders.length}&orders=${encodeURIComponent(
                  confirmedOrders.map((o) => o.orderNumber).join(","),
                )}`}
                className="btn-primary"
              >
                View My Orders
              </Link>
            </div>
          </section>
        ) : (
          <div className="checkout-grid">
            {/* Kolom Kiri: Alamat, Ekspedisi, Metode Pembayaran */}
            <section className="checkout-steps-section">
              {/* Langkah 1: Alamat Pengiriman */}
              <article className="checkout-card address-card">
                <header className="card-header">
                  <div className="title-box">
                    <LocationPinIcon />
                    <h2>Shipping Address</h2>
                  </div>
                  <button
                    type="button"
                    className="btn-change-address"
                    onClick={openAddressModal}
                  >
                    {hasValidAddress ? "Change Address" : "Add Address"}
                  </button>
                </header>
                {hasValidAddress ? (
                  <div className="selected-address-box">
                    <span className="badge-default-address">Primary</span>
                    <p className="recipient-name">
                      {address.name} <span className="phone">({address.phone})</span>
                    </p>
                    <p className="full-address">{address.full}</p>
                  </div>
                ) : (
                  <div className="selected-address-box checkout-empty-address">
                    <p>No shipping address selected yet. Add recipient name, phone, and full address to continue.</p>
                  </div>
                )}
              </article>

              {/* Langkah 2: Opsi Pengiriman & Ekspedisi */}
              <article className="checkout-card courier-card">
                <header className="card-header">
                  <div className="title-box">
                    <TruckIcon />
                    <h2>Delivery Service</h2>
                  </div>
                </header>
                <div className="courier-option-group">
                  {COURIERS.map((c) => (
                    <label
                      key={c.id}
                      className={`courier-option${courier === c.id ? " active" : ""}`}
                    >
                      <input
                        type="radio"
                        name="courier"
                        checked={courier === c.id}
                        disabled={isSubmitting}
                        onChange={() => setCourier(c.id)}
                      />
                      <div className="courier-meta">
                        <span className="courier-name">{c.name}</span>
                        <span className="courier-desc">{c.desc}</span>
                      </div>
                      <span className="courier-price">{formatUSD(c.price)} / shop</span>
                    </label>
                  ))}
                </div>
              </article>

              {/* Langkah 3: Metode Pembayaran Bergaransi Escrow */}
              <article className="checkout-card payment-method-card">
                <header className="card-header">
                  <div className="title-box">
                    <CreditCardIcon />
                    <h2>Payment Method</h2>
                  </div>
                </header>

                <div className="escrow-banner-highlight">
                  <ShieldLockIcon />
                  <div className="escrow-text">
                    <h4>100% SocMark Escrow Protection</h4>
                    <p>
                      Your funds are safely held in SocMark Escrow and only released
                      to the seller after you confirm your order has arrived in good condition.
                    </p>
                  </div>
                </div>

                <div className="payment-options-accordion">
                  {PAYMENTS.map((p) => (
                    <label
                      key={p.id}
                      className={`payment-channel${paymentMethod === p.id ? " active" : ""}`}
                    >
                      <input
                        type="radio"
                        name="payment_method"
                        checked={paymentMethod === p.id}
                        disabled={isSubmitting}
                        onChange={() => setPaymentMethod(p.id)}
                      />
                      <span className="channel-title">{p.title}</span>
                      <PaymentIcon type={p.icon} />
                    </label>
                  ))}
                </div>
              </article>
            </section>

            {/* Kolom Kanan: Item Review & Breakdown Biaya */}
            <aside className="checkout-summary-sidebar">
              <div className="order-final-card">
                <h3>Order Review</h3>

                {previewLoading ? (
                  <CheckoutSummarySkeleton />
                ) : activePreview && activePreview.shops.length > 0 ? (
                  <>
                    {activePreview.shopCount > 1 && (
                      <div className="checkout-split-banner" role="status">
                        <span>
                          Split into {activePreview.shopCount} shop orders · Independent escrow per shop
                        </span>
                      </div>
                    )}

                    <div className="checkout-shop-groups">
                      {activePreview.shops.map((shop) => (
                        <section className="checkout-shop-group" key={shop.shopId}>
                          <header className="checkout-shop-group-header">
                            <span>{shop.shopName}</span>
                            <span className="checkout-shop-count">
                              {shop.itemCount} {shop.itemCount === 1 ? "item" : "items"}
                            </span>
                          </header>
                          <ul className="checkout-item-preview">
                            {shop.items.map((item) => (
                              <li
                                className="preview-row"
                                key={`${shop.shopId}-${item.productId}-${item.variantId ?? "default"}`}
                              >
                                <img
                                  src={item.imageUrl || "/images/cover.jpg"}
                                  alt={item.itemTitle}
                                  className="mini-thumb"
                                  onError={(e) => {
                                    e.currentTarget.src = "/images/cover.jpg";
                                  }}
                                />
                                <div className="mini-details">
                                  <h5>{item.itemTitle}</h5>
                                  <span>
                                    Qty: {item.quantity} × {formatUSD(item.unitPrice)}
                                    {item.isNegotiatedPrice &&
                                      typeof item.listUnitPrice === "number" && (
                                        <>
                                          {" "}
                                          <s style={{ color: "#94a3b8" }}>
                                            {formatUSD(item.listUnitPrice)}
                                          </s>{" "}
                                          <strong style={{ color: "#047857" }}>
                                            (Offer Price)
                                          </strong>
                                        </>
                                      )}
                                    {item.variantTitle ? ` (${item.variantTitle})` : ""}
                                  </span>
                                </div>
                                <span className="item-subtotal">
                                  {formatUSD(item.totalPrice)}
                                </span>
                              </li>
                            ))}
                          </ul>
                          <div className="checkout-shop-subtotal-row">
                            <span>
                              Shop Total (incl. {formatUSD(shop.shippingFee)} shipping)
                            </span>
                            <strong>{formatUSD(shop.totalAmount)}</strong>
                          </div>
                        </section>
                      ))}
                    </div>

                    <div className="cost-breakdown">
                      <div className="cost-row">
                        <span>Items Subtotal</span>
                        <span>{formatUSD(activePreview.summary.subtotal)}</span>
                      </div>
                      <div className="cost-row">
                        <span>Shipping Fee ({activePreview.shopCount} {activePreview.shopCount === 1 ? "shop" : "shops"})</span>
                        <span>{formatUSD(activePreview.summary.shippingFee)}</span>
                      </div>
                      <div className="cost-row">
                        <span>Escrow Platform Fee</span>
                        <span>{formatUSD(activePreview.summary.platformFee)}</span>
                      </div>
                      <div className="cost-row">
                        <span>Tax</span>
                        <span>{formatUSD(activePreview.summary.taxAmount)}</span>
                      </div>
                      {appliedPromoCode && (
                        <div className="cost-row">
                          <span>Promo ({appliedPromoCode})</span>
                          <span>Applied at settlement</span>
                        </div>
                      )}
                      <hr className="divider" />
                      <div className="cost-total-row">
                        <span>Grand Total</span>
                        <span className="final-price">
                          {formatUSD(activePreview.summary.totalAmount)}
                        </span>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="checkout-empty-summary">
                    <p>
                      {errorMessage
                        ? "Unable to load checkout summary."
                        : "No checkout items loaded from your cart."}
                    </p>
                    <div style={{ display: "flex", gap: "0.5rem", justifyContent: "center" }}>
                      {errorMessage && canQueryApi && (
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => setPreviewNonce((n) => n + 1)}
                        >
                          Retry
                        </button>
                      )}
                      <Link href="/cart" className="checkout-link-btn">
                        Return to Cart
                      </Link>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  className={`btn-place-order${isSubmitting ? " loading" : ""}`}
                  onClick={handlePlaceOrder}
                  disabled={!canSubmit}
                  aria-busy={isSubmitting}
                >
                  {isSubmitting ? (
                    <>
                      <span className="spinner" aria-hidden="true" />
                      <span>Processing Escrow Payment...</span>
                    </>
                  ) : (
                    <>
                      <LockIcon />
                      <span>Pay &amp; Activate Escrow Protection</span>
                    </>
                  )}
                </button>
              </div>
            </aside>
          </div>
        )}

        {/* Modal Ganti Alamat */}
        {showAddressModal && (
          <div
            className="modal-overlay"
            role="dialog"
            aria-modal="true"
            aria-labelledby="address-modal-title"
            onClick={() => setShowAddressModal(false)}
          >
            <form
              className="modal-box"
              onClick={(e) => e.stopPropagation()}
              onSubmit={saveAddress}
            >
              <h3 id="address-modal-title">
                {hasValidAddress ? "Change Shipping Address" : "Add Shipping Address"}
              </h3>

              <label className="field">
                <span>Recipient Name</span>
                <input
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder="Recipient full name"
                  required
                />
              </label>
              <label className="field">
                <span>Phone</span>
                <input
                  type="tel"
                  value={draft.phone}
                  onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                  placeholder="+62 812-xxxx-xxxx"
                  required
                />
              </label>
              <label className="field">
                <span>Full Address</span>
                <textarea
                  rows={3}
                  value={draft.full}
                  onChange={(e) => setDraft({ ...draft, full: e.target.value })}
                  placeholder="Street, building, city, and postal code"
                  required
                />
              </label>

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowAddressModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary">
                  Save Address
                </button>
              </div>
            </form>
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
