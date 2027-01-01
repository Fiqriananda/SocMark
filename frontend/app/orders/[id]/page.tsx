"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useAuth } from "../../context/AuthContext";
import {
  ApiError,
  confirmOrderDelivery,
  fetchOrderById,
  submitOrderDispute,
  updateOrderShipment,
  type ApiOrder,
  type ApiOrderStatus,
  type ApiPaymentStatus,
  type ApiShippingAddress,
} from "../../lib/api";
import "../orders.css";
import "./order-detail.css";

type UiOrderStatus =
  | "Pending Payment"
  | "In Escrow / Processing"
  | "Shipped"
  | "Completed"
  | "Disputed"
  | "Cancelled";

type IconName =
  | "arrow-left"
  | "package"
  | "shop"
  | "truck"
  | "shield"
  | "check"
  | "chat"
  | "alert"
  | "close"
  | "clock"
  | "pin"
  | "receipt";

type ToastState = {
  type: "success" | "error";
  message: string;
};

type ErrorState = {
  status: number;
  message: string;
};

const DISPUTE_MIN_LENGTH = 10;
const DISPUTE_MAX_LENGTH = 1000;
const TOAST_AUTO_DISMISS_MS = 4500;

function mapOrderStatus(status: ApiOrderStatus): UiOrderStatus {
  switch (status) {
    case "pending_payment":
      return "Pending Payment";
    case "paid":
    case "processing":
      return "In Escrow / Processing";
    case "shipped":
    case "delivered":
      return "Shipped";
    case "completed":
      return "Completed";
    case "disputed":
      return "Disputed";
    case "cancelled":
    default:
      return "Cancelled";
  }
}

function getStatusBadgeLabel(order: ApiOrder): string {
  const escrowStatus = order.escrowStatus ?? order.escrowTransaction?.paymentStatus;
  switch (order.status) {
    case "pending_payment":
      return "Pending Payment";
    case "paid":
      return "Paid (Escrow Secured)";
    case "processing":
      return "Processing (Escrow Secured)";
    case "shipped":
      return "Shipped (Escrow Secured)";
    case "delivered":
      return "Delivered (Awaiting Confirmation)";
    case "completed":
      return escrowStatus === "released_to_seller"
        ? "Completed (Escrow Released)"
        : "Completed";
    case "cancelled":
      return escrowStatus === "refunded" ? "Cancelled (Refunded)" : "Cancelled";
    case "disputed":
    default:
      return "Dispute in Review";
  }
}

function formatPaymentStatus(status?: ApiPaymentStatus | null): string {
  switch (status) {
    case "initiated":
      return "Initiated (Awaiting Payment)";
    case "in_escrow":
      return "Held in Escrow";
    case "released_to_seller":
      return "Released to Seller";
    case "refunded":
      return "Refunded to Buyer";
    default:
      return "--";
  }
}

function formatPrice(amount: number): string {
  return `$${Number(amount || 0).toFixed(2)}`;
}

function formatDateTime(value?: string | null): string {
  if (!value) return "--";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function parseShippingAddress(address?: ApiShippingAddress | null) {
  if (!address || typeof address !== "object") {
    return { recipient: "Not provided", phone: "", lines: [] as string[], notes: "" };
  }

  const recipient = String(
    address.recipientName ?? address.fullName ?? address.name ?? "Recipient",
  ).trim();
  const phone = address.phone ? String(address.phone).trim() : "";

  const lines: string[] = [];
  if (typeof address.full === "string" && address.full.trim()) {
    lines.push(address.full.trim());
  } else {
    const line1 = [address.street, address.address]
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .join(", ");
    if (line1) lines.push(line1);

    const line2 = [address.city, address.province ?? address.state, address.postalCode ?? address.zip]
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .join(", ");
    if (line2) lines.push(line2);

    if (typeof address.country === "string" && address.country.trim()) {
      lines.push(address.country.trim());
    }
  }

  const notes = typeof address.notes === "string" ? address.notes.trim() : "";
  return { recipient, phone, lines, notes };
}

function Icon({ name, className = "" }: { name: IconName; className?: string }) {
  const common = {
    "aria-hidden": true as const,
    className,
    fill: "none",
    stroke: "currentColor",
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    strokeWidth: 1.8,
    viewBox: "0 0 24 24",
  };

  switch (name) {
    case "arrow-left":
      return (
        <svg {...common}>
          <path d="M19 12H5M12 19l-7-7 7-7" />
        </svg>
      );
    case "package":
      return (
        <svg {...common}>
          <path d="m12 3 9 5-9 5-9-5 9-5Z" />
          <path d="m3 8 9 5 9-5M3 8v9l9 5 9-5V8M12 13v9" />
        </svg>
      );
    case "shop":
      return (
        <svg {...common}>
          <path d="M3 10h18l-1.5-6h-15L3 10Z" />
          <path d="M5 10v10h14V10M9 20v-6h6v6M3 10a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0" />
        </svg>
      );
    case "truck":
      return (
        <svg {...common}>
          <path d="M3 6h11v11H3zM14 10h4l3 3v4h-7z" />
          <circle cx="7.5" cy="18" r="1.5" />
          <circle cx="17.5" cy="18" r="1.5" />
          <path d="M17 10v3h4" />
        </svg>
      );
    case "shield":
      return (
        <svg {...common}>
          <path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z" />
          <path d="M12 8v4M12 16h.01" />
        </svg>
      );
    case "check":
      return (
        <svg {...common}>
          <path d="m5 12 4 4L19 6" />
        </svg>
      );
    case "chat":
      return (
        <svg {...common}>
          <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-4-.9L3 21l1.9-5.5a9 9 0 0 1-.9-4A8.5 8.5 0 0 1 12.5 3h.5a8.5 8.5 0 0 1 8 8v.5Z" />
        </svg>
      );
    case "alert":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="10" />
          <path d="M12 8v4M12 16h.01" />
        </svg>
      );
    case "close":
      return (
        <svg {...common}>
          <path d="m18 6-12 12M6 6l12 12" />
        </svg>
      );
    case "clock":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="10" />
          <path d="M12 6v6l4 2" />
        </svg>
      );
    case "pin":
      return (
        <svg {...common}>
          <path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 1 1 18 0Z" />
          <circle cx="12" cy="10" r="3" />
        </svg>
      );
    case "receipt":
      return (
        <svg {...common}>
          <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" />
          <path d="M8 7h8M8 11h8M8 15h5" />
        </svg>
      );
  }
}

function OrderItemThumb({ imageUrl, title }: { imageUrl?: string | null; title: string }) {
  const [failed, setFailed] = useState(false);

  if (imageUrl && !failed) {
    return (
      <div className="order-thumb">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={imageUrl}
          alt={title}
          className="order-thumb-img"
          onError={() => setFailed(true)}
        />
      </div>
    );
  }

  return (
    <div className="order-thumb" aria-hidden="true">
      <Icon name="package" />
    </div>
  );
}

function DetailEscrowBanner({ order }: { order: ApiOrder }) {
  const escrowStatus = order.escrowStatus ?? order.escrowTransaction?.paymentStatus;
  const isRefunded = escrowStatus === "refunded";
  const isReleased = escrowStatus === "released_to_seller" || order.status === "completed";
  const isPendingPayment = order.status === "pending_payment" || escrowStatus === "initiated";

  if (isRefunded) {
    return (
      <div className="escrow-order-banner cancelled-banner">
        <Icon name="shield" />
        <div>
          <p className="banner-title">
            Funds of <strong>{formatPrice(order.totalAmount)}</strong> have been refunded.
          </p>
          <p className="banner-note">
            The escrow refund for this order has been processed.
          </p>
        </div>
      </div>
    );
  }

  if (order.status === "cancelled") {
    return (
      <div className="escrow-order-banner cancelled-banner">
        <Icon name="close" />
        <div>
          <p className="banner-title">This order has been cancelled</p>
          <p className="banner-note">
            No escrow funds are being held for this order.
          </p>
        </div>
      </div>
    );
  }

  if (order.status === "disputed") {
    return (
      <div className="escrow-order-banner dispute-banner">
        <Icon name="alert" />
        <div>
          <p className="banner-title">Dispute in review — Escrow on hold</p>
          <p className="banner-note">
            {formatPrice(order.totalAmount)} remains safely held in escrow while the SocMark team reviews your report.
          </p>
        </div>
      </div>
    );
  }

  if (isPendingPayment) {
    return (
      <div className="escrow-order-banner payment-pending-banner">
        <Icon name="clock" />
        <div>
          <p className="banner-title">Awaiting payment</p>
          <p className="banner-note">
            Complete your payment so your funds are protected by SocMark Escrow.
          </p>
        </div>
      </div>
    );
  }

  if (isReleased) {
    return (
      <div className="escrow-order-banner released-banner">
        <Icon name="shield" />
        <div>
          <p className="banner-title">
            Funds of <strong>{formatPrice(order.totalAmount)}</strong> have been released to the seller.
          </p>
          <p className="banner-note">
            {order.escrowTransaction?.releasedAt
              ? `Released on ${formatDateTime(order.escrowTransaction.releasedAt)}. Thank you for shopping on SocMark.`
              : "Transaction complete. Thank you for shopping on SocMark."}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="escrow-order-banner">
      <Icon name="shield" />
      <div>
        <p className="banner-title">
          Funds of <strong>{formatPrice(order.totalAmount)}</strong> are held in SocMark Escrow.
        </p>
        <p className="banner-note">
          {order.escrowTransaction?.payoutReleaseDue
            ? `Funds will automatically release to the seller on ${formatDateTime(order.escrowTransaction.payoutReleaseDue)} if no dispute is raised.`
            : "Funds automatically release to the seller 48 hours after delivery if no dispute is raised."}
        </p>
      </div>
    </div>
  );
}

function safeDecodeParam(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function getReceiptTotalLabel(
  status: ApiOrderStatus,
  escrowStatus?: ApiPaymentStatus | null,
): string {
  if (status === "pending_payment") return "Total Due";
  if (status === "cancelled") {
    return escrowStatus === "refunded" ? "Total Refunded" : "Order Total";
  }
  return "Total Paid";
}

function OrderDetailContent() {
  const params = useParams<{ id: string }>();
  const rawId = Array.isArray(params?.id) ? params.id[0] : params?.id ?? "";
  const orderId = safeDecodeParam(rawId);

  const { status: authStatus, activeRole, user } = useAuth();
  const isMerchantView = activeRole === "merchant";

  const [order, setOrder] = useState<ApiOrder | null>(null);
  const [errorState, setErrorState] = useState<ErrorState | null>(null);
  const [loadedKey, setLoadedKey] = useState<string>("");
  const [reloadToken, setReloadToken] = useState(0);

  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [showDisputeModal, setShowDisputeModal] = useState(false);
  const [disputeReason, setDisputeReason] = useState("");
  const [showShipModal, setShowShipModal] = useState(false);
  const [shippingCarrier, setShippingCarrier] = useState("");
  const [trackingNumber, setTrackingNumber] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [copiedTracking, setCopiedTracking] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const requestKey =
    authStatus === "authenticated" && orderId
      ? `${orderId}:${activeRole}:${reloadToken}`
      : "";
  const loading =
    authStatus === "loading" ||
    (authStatus === "authenticated" && Boolean(orderId) && loadedKey !== requestKey);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), TOAST_AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const anyModalOpen = showConfirmModal || showDisputeModal || showShipModal;

  useEffect(() => {
    if (!anyModalOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || submitting) return;
      setShowConfirmModal(false);
      setShowDisputeModal(false);
      setShowShipModal(false);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [anyModalOpen, submitting]);

  useEffect(() => {
    if (authStatus !== "authenticated" || !orderId) return;
    let cancelled = false;

    async function loadOrder() {
      try {
        const fetched = await fetchOrderById(orderId);
        if (cancelled) return;
        setOrder(fetched);
        setErrorState(null);
      } catch (err) {
        if (cancelled) return;
        setOrder(null);
        if (err instanceof ApiError) {
          setErrorState({ status: err.status, message: err.message });
        } else {
          setErrorState({
            status: 0,
            message: err instanceof Error ? err.message : "Failed to load order details.",
          });
        }
      } finally {
        if (!cancelled) {
          setLoadedKey(requestKey);
        }
      }
    }

    void loadOrder();
    return () => {
      cancelled = true;
    };
  }, [authStatus, orderId, requestKey]);

  async function handleConfirmDelivery() {
    if (!order || submitting) return;
    setSubmitting(true);
    try {
      const updated = await confirmOrderDelivery(order.id);
      setOrder(updated);
      setShowConfirmModal(false);
      setToast({
        type: "success",
        message: `Payment for Order #${order.orderNumber} has been released to the seller.`,
      });
    } catch (err) {
      setToast({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to confirm delivery.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitDispute(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = disputeReason.trim();
    if (!order || trimmed.length < DISPUTE_MIN_LENGTH || submitting) return;

    setSubmitting(true);
    try {
      const updated = await submitOrderDispute(order.id, trimmed);
      setOrder(updated);
      setShowDisputeModal(false);
      setDisputeReason("");
      setToast({
        type: "success",
        message: `Dispute for Order #${order.orderNumber} has been submitted.`,
      });
    } catch (err) {
      setToast({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to submit dispute.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitShipment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const carrier = shippingCarrier.trim();
    const tracking = trackingNumber.trim();
    if (!order || !carrier || !tracking || submitting) return;

    setSubmitting(true);
    try {
      const updated = await updateOrderShipment(order.id, {
        shippingCarrier: carrier,
        trackingNumber: tracking,
      });
      setOrder(updated);
      setShowShipModal(false);
      setToast({
        type: "success",
        message: `Shipment tracking for Order #${order.orderNumber} has been updated.`,
      });
    } catch (err) {
      setToast({
        type: "error",
        message:
          err instanceof Error ? err.message : "Failed to update shipment tracking.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopyTracking(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedTracking(true);
      window.setTimeout(() => setCopiedTracking(false), 2000);
    } catch {
      setToast({ type: "error", message: "Failed to copy tracking number." });
    }
  }

  const uiStatus = order ? mapOrderStatus(order.status) : null;
  const escrow = order?.escrowTransaction ?? null;
  const escrowStatus = order?.escrowStatus ?? escrow?.paymentStatus ?? null;
  const isOrderBuyer = Boolean(user?.id && order?.buyerId === user.id);
  const showBuyerActions = !isMerchantView && isOrderBuyer;
  const showMerchantActions = isMerchantView && !isOrderBuyer;
  const isCompleted =
    order?.status === "completed" || escrowStatus === "released_to_seller";
  const canRaiseDispute =
    Boolean(order) &&
    showBuyerActions &&
    (order!.status === "paid" ||
      order!.status === "processing" ||
      order!.status === "shipped" ||
      order!.status === "delivered");
  const canConfirmDelivery =
    Boolean(order) &&
    showBuyerActions &&
    (order!.status === "shipped" || order!.status === "delivered");
  const canShipOrder =
    Boolean(order) &&
    showMerchantActions &&
    (order!.status === "paid" || order!.status === "processing");
  const releasedAtLabel = escrow?.releasedAt
    ? formatDateTime(escrow.releasedAt)
    : escrowStatus === "refunded"
      ? "Refunded"
      : order?.status === "cancelled"
        ? "Cancelled"
        : isCompleted && order
          ? formatDateTime(order.updatedAt)
          : "Not yet released";

  const parsedAddress = parseShippingAddress(order?.shippingAddress);
  const trackingEvents = order?.tracking?.events ?? [];
  const currentStep = order?.tracking?.currentStep ?? 0;

  return (
    <>
      <main className="orders-page">
        <div className="orders-container">
          <Link className="order-detail-back" href="/orders">
            <Icon name="arrow-left" />
            <span>Back to Orders</span>
          </Link>

          {loading ? (
            <div className="orders-empty-state">
              <span>
                <Icon name="clock" />
              </span>
              <h3>Loading order receipt...</h3>
              <p>Fetching order details and escrow status from the server.</p>
            </div>
          ) : authStatus === "guest" || errorState?.status === 401 ? (
            <div className="orders-empty-state">
              <span>
                <Icon name="shield" />
              </span>
              <h3>Sign in required (401)</h3>
              <p>
                Please sign in to your SocMark account to view this order detail and
                escrow receipt.
              </p>
              <div className="detail-state-actions">
                <Link
                  className="btn-primary"
                  href={
                    orderId
                      ? `/login?next=${encodeURIComponent(`/orders/${orderId}`)}`
                      : "/login"
                  }
                >
                  Sign in
                </Link>
                <Link className="btn-secondary" href="/orders">
                  Back to Orders
                </Link>
              </div>
            </div>
          ) : errorState?.status === 403 ? (
            <div className="orders-empty-state">
              <span>
                <Icon name="alert" />
              </span>
              <h3>Access denied (403)</h3>
              <p>
                You do not have permission to view this order. Make sure you are signed
                in with the buyer or shop owner account.
              </p>
              <div className="detail-state-actions">
                <Link className="btn-primary" href="/orders">
                  Back to Orders
                </Link>
              </div>
            </div>
          ) : errorState?.status === 404 || !order ? (
            <div className="orders-empty-state">
              <span>
                <Icon name="package" />
              </span>
              <h3>{errorState?.status === 404 ? "Order not found (404)" : "Unable to load order"}</h3>
              <p>
                {errorState?.status === 404
                  ? "The order you are looking for could not be found or the order number is invalid."
                  : errorState?.message || "Something went wrong while loading the order details."}
              </p>
              <div className="detail-state-actions">
                {errorState?.status !== 404 && (
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => setReloadToken((n) => n + 1)}
                  >
                    Retry
                  </button>
                )}
                <Link className="btn-secondary" href="/orders">
                  Back to Orders
                </Link>
              </div>
            </div>
          ) : (
            <>
              <header className="order-detail-header-row">
                <div>
                  <p className="orders-eyebrow">
                    {isMerchantView
                      ? "MERCHANT ORDER & ESCROW DETAIL"
                      : "ORDER RECEIPT & ESCROW DETAIL"}
                  </p>
                  <h1 style={{ margin: 0, color: "#15213a", fontSize: "clamp(22px, 3.6vw, 30px)" }}>
                    Order #{order.orderNumber}
                  </h1>
                  <div className="order-detail-header-meta">
                    <span>Placed: {formatDateTime(order.createdAt)}</span>
                    <span>·</span>
                    <span>Updated: {formatDateTime(order.updatedAt)}</span>
                    {order.shop?.shopName && (
                      <>
                        <span>·</span>
                        <span>
                          Seller: <strong>{order.shop.shopName}</strong>
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {uiStatus && (
                  <span
                    className={`order-status-badge status-${
                      uiStatus === "In Escrow / Processing"
                        ? "processing"
                        : uiStatus.toLowerCase().replaceAll(" ", "-")
                    }`}
                  >
                    {uiStatus === "Shipped" && <Icon name="truck" />}
                    {uiStatus === "Pending Payment" && <Icon name="clock" />}
                    {uiStatus === "Completed" && <Icon name="check" />}
                    {uiStatus === "Disputed" && <Icon name="alert" />}
                    {uiStatus === "Cancelled" && <Icon name="close" />}
                    {getStatusBadgeLabel(order)}
                  </span>
                )}
              </header>

              <div className="order-detail-grid">
                <div className="order-detail-stack">
                  <section className="detail-card" aria-label="Items and receipt breakdown">
                    <h2 className="detail-card-title">
                      <span className="detail-card-title-left">
                        <Icon name="receipt" />
                        <span>Item Breakdown &amp; Receipt</span>
                      </span>
                      <span style={{ fontSize: 12, color: "#64748b", fontWeight: 600 }}>
                        {order.items.length} {order.items.length === 1 ? "item" : "items"}
                      </span>
                    </h2>

                    <div className="order-shop-tag" style={{ marginTop: 0 }}>
                      <Icon name="shop" />
                      <span>
                        Seller: <strong>{order.shop?.shopName ?? "SocMark Store"}</strong>
                      </span>
                    </div>

                    <ul className="order-items-list">
                      {order.items.map((item) => (
                        <li className="order-item" key={item.id}>
                          <OrderItemThumb imageUrl={item.imageUrl} title={item.itemTitle} />
                          <div className="order-item-info">
                            <h2>
                              <Link
                                className="detail-item-link"
                                href={`/products/${encodeURIComponent(item.productId)}`}
                              >
                                {item.itemTitle}
                              </Link>
                            </h2>
                            <p className="variant">{item.variantTitle ?? "Standard"}</p>
                            <p className="qty-price">
                              {item.quantity} × {formatPrice(item.unitPrice)}
                            </p>
                          </div>
                          <span className="item-total">{formatPrice(item.totalPrice)}</span>
                        </li>
                      ))}
                    </ul>

                    <div className="receipt-summary-list">
                      <div className="receipt-row">
                        <span>Subtotal</span>
                        <strong>{formatPrice(order.subtotal)}</strong>
                      </div>
                      <div className="receipt-row">
                        <span>Shipping Fee</span>
                        <strong>{formatPrice(order.shippingFee)}</strong>
                      </div>
                      <div className="receipt-row">
                        <span>Platform / Escrow Fee</span>
                        <strong>{formatPrice(order.platformFee)}</strong>
                      </div>
                      {order.taxAmount > 0 && (
                        <div className="receipt-row">
                          <span>Tax</span>
                          <strong>{formatPrice(order.taxAmount)}</strong>
                        </div>
                      )}
                      <div className="receipt-row receipt-total">
                        <span>{getReceiptTotalLabel(order.status, escrowStatus)}</span>
                        <strong>{formatPrice(order.totalAmount)}</strong>
                      </div>
                    </div>
                  </section>

                  <section className="detail-card" aria-label="Courier tracking timeline">
                    <h2 className="detail-card-title">
                      <span className="detail-card-title-left">
                        <Icon name="truck" />
                        <span>Courier &amp; Tracking Timeline</span>
                      </span>
                    </h2>

                    <div className="tracking-meta-row">
                      <div className="tracking-meta-text">
                        <span>Courier / Carrier</span>
                        <strong>{order.shippingCarrier || "Not assigned yet"}</strong>
                      </div>
                      <div className="tracking-meta-text">
                        <span>Tracking Number</span>
                        <strong>{order.trackingNumber || "Awaiting shipment"}</strong>
                      </div>
                      {order.trackingNumber && (
                        <button
                          type="button"
                          className="copy-tracking-btn"
                          onClick={() => void handleCopyTracking(order.trackingNumber!)}
                        >
                          {copiedTracking ? "Copied" : "Copy"}
                        </button>
                      )}
                    </div>

                    {trackingEvents.length > 0 ? (
                      <ol className="stepper-track" style={{ paddingBottom: 4 }}>
                        {trackingEvents.map((event, index) => {
                          const done = index < currentStep || isCompleted;
                          const active = index === currentStep && !isCompleted;
                          return (
                            <li
                              className={`step-point${done ? " done" : ""}${active ? " active" : ""}`}
                              key={`${event.label}-${index}`}
                            >
                              <span className="circle-node">
                                {done ? (
                                  <Icon name="check" />
                                ) : active && index === 2 ? (
                                  <Icon name="truck" />
                                ) : null}
                              </span>
                              <span className="node-label">{event.label}</span>
                              <time>{event.time}</time>
                            </li>
                          );
                        })}
                      </ol>
                    ) : (
                      <p style={{ margin: 0, fontSize: 12, color: "#64748b" }}>
                        Tracking timeline will be available once payment is confirmed.
                      </p>
                    )}
                  </section>
                </div>

                <div className="order-detail-stack">
                  <section className="detail-card" aria-label="Escrow receipt details">
                    <h2 className="detail-card-title">
                      <span className="detail-card-title-left">
                        <Icon name="shield" />
                        <span>Escrow Receipt &amp; Payout</span>
                      </span>
                    </h2>

                    <DetailEscrowBanner order={order} />

                    <div className="detail-kv-grid">
                      <div className="detail-kv-item">
                        <span>Escrow Status</span>
                        <strong>{formatPaymentStatus(escrowStatus)}</strong>
                      </div>
                      <div className="detail-kv-item">
                        <span>Gross Amount</span>
                        <strong>
                          {escrow ? formatPrice(escrow.grossAmount) : formatPrice(order.totalAmount)}
                        </strong>
                      </div>
                      <div className="detail-kv-item">
                        <span>Net Seller Payout</span>
                        <strong>{escrow ? formatPrice(escrow.netSellerPayout) : "--"}</strong>
                      </div>
                      <div className="detail-kv-item">
                        <span>Escrow Created</span>
                        <strong>{formatDateTime(escrow?.createdAt ?? order.createdAt)}</strong>
                      </div>
                      <div className="detail-kv-item">
                        <span>Auto-Release Due</span>
                        <strong>
                          {order.status === "disputed"
                            ? "On hold (Disputed)"
                            : formatDateTime(escrow?.payoutReleaseDue)}
                        </strong>
                      </div>
                      <div className="detail-kv-item">
                        <span>Released At</span>
                        <strong>{releasedAtLabel}</strong>
                      </div>
                    </div>
                  </section>

                  <section className="detail-card" aria-label="Shipping address">
                    <h2 className="detail-card-title">
                      <span className="detail-card-title-left">
                        <Icon name="pin" />
                        <span>Shipping Address</span>
                      </span>
                    </h2>

                    <div className="shipping-address-body">
                      <div className="shipping-address-name">{parsedAddress.recipient}</div>
                      {parsedAddress.phone && (
                        <div className="shipping-address-phone">{parsedAddress.phone}</div>
                      )}
                      {parsedAddress.lines.length > 0 ? (
                        parsedAddress.lines.map((line, index) => <div key={index}>{line}</div>)
                      ) : (
                        <div>No street address recorded.</div>
                      )}
                      {parsedAddress.notes && (
                        <div style={{ color: "#64748b", marginTop: 4 }}>
                          Note: {parsedAddress.notes}
                        </div>
                      )}
                    </div>
                  </section>

                  <section className="detail-card" aria-label="Order actions">
                    <h2 className="detail-card-title">
                      <span className="detail-card-title-left">
                        <Icon name="package" />
                        <span>Actions</span>
                      </span>
                    </h2>

                    <div className="detail-actions-bar">
                      {showMerchantActions && order.buyerId && (
                        <Link
                          className="btn-secondary"
                          href={`/chat?recipientId=${encodeURIComponent(order.buyerId)}`}
                        >
                          <Icon name="chat" />
                          <span>Contact Buyer</span>
                        </Link>
                      )}

                      {showBuyerActions && (
                        <Link
                          className="btn-secondary"
                          href={
                            order.sellerId
                              ? `/chat?recipientId=${encodeURIComponent(order.sellerId)}`
                              : "/chat"
                          }
                        >
                          <Icon name="chat" />
                          <span>Contact Seller</span>
                        </Link>
                      )}

                      {canShipOrder && (
                        <button
                          className="btn-primary"
                          type="button"
                          onClick={() => {
                            setShippingCarrier(order.shippingCarrier ?? "");
                            setTrackingNumber(order.trackingNumber ?? "");
                            setShowShipModal(true);
                          }}
                        >
                          <Icon name="truck" />
                          <span>Ship Order</span>
                        </button>
                      )}

                      {canRaiseDispute && (
                        <button
                          className="btn-outline"
                          type="button"
                          onClick={() => {
                            setDisputeReason("");
                            setShowDisputeModal(true);
                          }}
                        >
                          <Icon name="alert" />
                          <span>Raise Dispute</span>
                        </button>
                      )}

                      {canConfirmDelivery && (
                        <button
                          className="btn-primary"
                          type="button"
                          onClick={() => setShowConfirmModal(true)}
                        >
                          <Icon name="check" />
                          <span>Confirm Delivery</span>
                        </button>
                      )}

                      {showBuyerActions && order.status === "pending_payment" && (
                        <Link className="btn-primary" href="/checkout">
                          <span>Complete Payment</span>
                        </Link>
                      )}

                      {isCompleted && (
                        <span className="completed-note">
                          <Icon name="check" /> Payment released
                        </span>
                      )}

                      {!showBuyerActions && !showMerchantActions && !isCompleted && (
                        <span style={{ fontSize: 12, color: "#64748b" }}>
                          {isOrderBuyer
                            ? "Switch to Buyer mode to perform actions on this order."
                            : "Switch to Merchant mode to manage shipment for this order."}
                        </span>
                      )}
                    </div>
                  </section>
                </div>
              </div>
            </>
          )}
        </div>
      </main>

      {showConfirmModal && order && (
        <div
          className="orders-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !submitting) {
              setShowConfirmModal(false);
            }
          }}
        >
          <section
            className="orders-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="detail-confirm-title"
          >
            <button
              className="modal-close"
              type="button"
              aria-label="Close dialog"
              disabled={submitting}
              onClick={() => setShowConfirmModal(false)}
            >
              <Icon name="close" />
            </button>
            <span className="modal-icon confirm-modal-icon">
              <Icon name="shield" />
            </span>
            <h2 id="detail-confirm-title">Confirm you received this order?</h2>
            <p>
              Once confirmed, <strong>{formatPrice(order.totalAmount)}</strong> will be
              released immediately to the seller. This action cannot be undone.
            </p>
            <div className="modal-order-ref">Order #{order.orderNumber}</div>
            <div className="modal-actions">
              <button
                className="btn-modal-secondary"
                type="button"
                disabled={submitting}
                onClick={() => setShowConfirmModal(false)}
              >
                Not yet
              </button>
              <button
                className="btn-primary"
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirmDelivery()}
              >
                <Icon name="check" />{" "}
                {submitting ? "Releasing..." : "Yes, release payment"}
              </button>
            </div>
          </section>
        </div>
      )}

      {showDisputeModal && order && (
        <div
          className="orders-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !submitting) {
              setShowDisputeModal(false);
            }
          }}
        >
          <section
            className="orders-modal dispute-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="detail-dispute-title"
          >
            <button
              className="modal-close"
              type="button"
              aria-label="Close dialog"
              disabled={submitting}
              onClick={() => setShowDisputeModal(false)}
            >
              <Icon name="close" />
            </button>
            <span className="modal-icon dispute-modal-icon">
              <Icon name="alert" />
            </span>
            <h2 id="detail-dispute-title">Report an issue</h2>
            <p>
              Describe the issue with order #{order.orderNumber}. Escrow funds will
              remain safely on hold while our team reviews your report.
            </p>
            <form onSubmit={(event) => void handleSubmitDispute(event)}>
              <label htmlFor="detail-dispute-reason">What happened?</label>
              <textarea
                id="detail-dispute-reason"
                value={disputeReason}
                onChange={(event) => setDisputeReason(event.target.value)}
                placeholder="Example: The item arrived damaged or does not match the description..."
                minLength={DISPUTE_MIN_LENGTH}
                maxLength={DISPUTE_MAX_LENGTH}
                required
              />
              <span className="form-hint">
                Minimum {DISPUTE_MIN_LENGTH} characters · {disputeReason.length}/
                {DISPUTE_MAX_LENGTH}
              </span>
              <div className="modal-actions">
                <button
                  className="btn-modal-secondary"
                  type="button"
                  disabled={submitting}
                  onClick={() => setShowDisputeModal(false)}
                >
                  Cancel
                </button>
                <button
                  className="btn-primary"
                  type="submit"
                  disabled={disputeReason.trim().length < DISPUTE_MIN_LENGTH || submitting}
                >
                  {submitting ? "Submitting..." : "Submit dispute"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {showShipModal && order && (
        <div
          className="orders-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !submitting) {
              setShowShipModal(false);
            }
          }}
        >
          <section
            className="orders-modal dispute-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="detail-ship-title"
          >
            <button
              className="modal-close"
              type="button"
              aria-label="Close dialog"
              disabled={submitting}
              onClick={() => setShowShipModal(false)}
            >
              <Icon name="close" />
            </button>
            <span className="modal-icon confirm-modal-icon">
              <Icon name="truck" />
            </span>
            <h2 id="detail-ship-title">Update shipment tracking</h2>
            <p>
              Enter the courier name and tracking number for order #{order.orderNumber}.
            </p>
            <form onSubmit={(event) => void handleSubmitShipment(event)}>
              <label htmlFor="detail-shipping-carrier">Shipping carrier</label>
              <input
                id="detail-shipping-carrier"
                type="text"
                value={shippingCarrier}
                onChange={(event) => setShippingCarrier(event.target.value)}
                placeholder="e.g. J&T Express"
                maxLength={64}
                required
              />
              <label htmlFor="detail-tracking-number">Tracking number</label>
              <input
                id="detail-tracking-number"
                type="text"
                value={trackingNumber}
                onChange={(event) => setTrackingNumber(event.target.value)}
                placeholder="e.g. JT889210293"
                maxLength={128}
                required
              />
              <div className="modal-actions">
                <button
                  className="btn-modal-secondary"
                  type="button"
                  disabled={submitting}
                  onClick={() => setShowShipModal(false)}
                >
                  Cancel
                </button>
                <button
                  className="btn-primary"
                  type="submit"
                  disabled={!shippingCarrier.trim() || !trackingNumber.trim() || submitting}
                >
                  {submitting ? "Updating..." : "Mark as shipped"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {toast && (
        <div
          className={`orders-toast${toast.type === "error" ? " orders-toast-error" : ""}`}
          role="status"
        >
          <Icon name={toast.type === "error" ? "alert" : "check"} />
          {toast.message}
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setToast(null)}
          >
            <Icon name="close" />
          </button>
        </div>
      )}
    </>
  );
}

function OrderDetailFallback() {
  return (
    <main className="orders-page">
      <div className="orders-container">
        <div className="orders-empty-state">
          <span>
            <Icon name="clock" />
          </span>
          <h3>Loading order receipt...</h3>
          <p>Preparing order detail page.</p>
        </div>
      </div>
    </main>
  );
}

export default function OrderDetailPage() {
  return (
    <Suspense fallback={<OrderDetailFallback />}>
      <OrderDetailContent />
    </Suspense>
  );
}
