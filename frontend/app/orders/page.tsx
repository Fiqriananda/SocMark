"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "../context/AuthContext";
import { apiFetch } from "../lib/api";
import "./orders.css";

type ApiOrderStatus =
  | "pending_payment"
  | "paid"
  | "processing"
  | "shipped"
  | "delivered"
  | "completed"
  | "disputed"
  | "cancelled";

type OrderStatus =
  | "Pending Payment"
  | "In Escrow / Processing"
  | "Shipped"
  | "Completed"
  | "Disputed"
  | "Cancelled";

type TrackingEvent = {
  label: string;
  time: string;
};

type ApiOrderItem = {
  id: string;
  productId: string;
  variantId?: string | null;
  itemTitle: string;
  variantTitle?: string | null;
  unitPrice: number;
  quantity: number;
  totalPrice: number;
  imageUrl?: string | null;
};

type ApiOrder = {
  id: string;
  orderNumber: string;
  status: ApiOrderStatus;
  subtotal: number;
  shippingFee: number;
  platformFee: number;
  taxAmount: number;
  totalAmount: number;
  shippingCarrier?: string | null;
  trackingNumber?: string | null;
  createdAt: string;
  updatedAt: string;
  shop?: {
    id: string;
    shopName: string;
    slug: string;
    logoUrl?: string | null;
  } | null;
  items: ApiOrderItem[];
  escrowTransaction?: {
    id: string;
    paymentStatus: string;
    grossAmount: number;
    netSellerPayout: number;
    payoutReleaseDue?: string | null;
    releasedAt?: string | null;
  } | null;
  escrowStatus?: string | null;
  tracking?: {
    currentStep: number;
    events: TrackingEvent[];
  };
};

type OrderItemView = {
  id: string;
  title: string;
  variant: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
};

type Order = {
  id: string;
  orderNumber: string;
  apiStatus: ApiOrderStatus;
  seller: string;
  items: OrderItemView[];
  total: number;
  date: string;
  status: OrderStatus;
  courier?: string;
  trackingNumber?: string;
  escrowStatus?: string;
  currentStep: number;
  tracking: TrackingEvent[];
};

type Filter = "All" | OrderStatus;
type IconName =
  | "package"
  | "shop"
  | "truck"
  | "shield"
  | "check"
  | "chat"
  | "alert"
  | "chevron"
  | "close"
  | "clock";

const FILTERS: { value: Filter; label: string }[] = [
  { value: "All", label: "All Orders" },
  { value: "Pending Payment", label: "Pending Payment" },
  { value: "In Escrow / Processing", label: "In Escrow" },
  { value: "Shipped", label: "Shipped" },
  { value: "Completed", label: "Completed" },
  { value: "Disputed", label: "Disputed" },
  { value: "Cancelled", label: "Cancelled" },
];

const STATUS_LABELS: Record<OrderStatus, string> = {
  "Pending Payment": "Pending Payment",
  "In Escrow / Processing": "Processing (Escrow Secured)",
  Shipped: "Shipped (Escrow Secured)",
  Completed: "Completed",
  Disputed: "Dispute in Review",
  Cancelled: "Cancelled / Refunded",
};

function mapOrderStatus(status: ApiOrderStatus): OrderStatus {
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

function formatOrderDate(value: string): string {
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

function mapApiOrder(apiOrder: ApiOrder): Order {
  const items: OrderItemView[] =
    apiOrder.items && apiOrder.items.length > 0
      ? apiOrder.items.map((item) => ({
          id: item.id,
          title: item.itemTitle,
          variant: item.variantTitle ?? "Standard",
          quantity: item.quantity,
          unitPrice: Number(item.unitPrice),
          totalPrice: Number(item.totalPrice),
        }))
      : [
          {
            id: apiOrder.id,
            title: "Order Item",
            variant: "Standard",
            quantity: 1,
            unitPrice: Number(apiOrder.totalAmount),
            totalPrice: Number(apiOrder.totalAmount),
          },
        ];

  return {
    id: apiOrder.id,
    orderNumber: apiOrder.orderNumber,
    apiStatus: apiOrder.status,
    seller: apiOrder.shop?.shopName ?? "SocMark Store",
    items,
    total: Number(apiOrder.totalAmount),
    date: formatOrderDate(apiOrder.createdAt),
    status: mapOrderStatus(apiOrder.status),
    courier: apiOrder.shippingCarrier ?? undefined,
    trackingNumber: apiOrder.trackingNumber ?? undefined,
    escrowStatus:
      apiOrder.escrowStatus ?? apiOrder.escrowTransaction?.paymentStatus ?? undefined,
    currentStep: apiOrder.tracking?.currentStep ?? 0,
    tracking: apiOrder.tracking?.events ?? [],
  };
}

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  const body = (await res.json().catch(() => null)) as
    | { message?: string | string[] }
    | null;
  if (!body?.message) return fallback;
  return Array.isArray(body.message) ? body.message.join(", ") : body.message;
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
    case "chevron":
      return (
        <svg {...common}>
          <path d="m6 9 6 6 6-6" />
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
  }
}

function formatPrice(price: number) {
  return `$${price.toFixed(2)}`;
}

function OrderCard({
  order,
  expanded,
  isMerchantView,
  onToggleTracking,
  onConfirm,
  onDispute,
  onShip,
}: {
  order: Order;
  expanded: boolean;
  isMerchantView: boolean;
  onToggleTracking: (id: string) => void;
  onConfirm: (order: Order) => void;
  onDispute: (order: Order) => void;
  onShip: (order: Order) => void;
}) {
  const canRaiseDispute =
    !isMerchantView &&
    (order.apiStatus === "paid" ||
      order.apiStatus === "processing" ||
      order.apiStatus === "shipped" ||
      order.apiStatus === "delivered");
  const canConfirmDelivery =
    !isMerchantView &&
    (order.apiStatus === "shipped" || order.apiStatus === "delivered");
  const canShipOrder =
    isMerchantView &&
    (order.apiStatus === "paid" || order.apiStatus === "processing");
  const isCompleted = order.status === "Completed";

  return (
    <article className="order-card">
      <header className="order-card-header">
        <div className="order-meta-left">
          <span className="order-package-icon">
            <Icon name="package" />
          </span>
          <span className="order-id">Order #{order.orderNumber}</span>
          <span className="order-date">{order.date}</span>
        </div>
        <span
          className={`order-status-badge status-${
            order.status === "In Escrow / Processing"
              ? "processing"
              : order.status.toLowerCase().replaceAll(" ", "-")
          }`}
        >
          {order.status === "Shipped" && <Icon name="truck" />}
          {order.status === "Pending Payment" && <Icon name="clock" />}
          {order.status === "Completed" && <Icon name="check" />}
          {order.status === "Disputed" && <Icon name="alert" />}
          {order.status === "Cancelled" && <Icon name="close" />}
          {STATUS_LABELS[order.status]}
        </span>
      </header>

      <div className="order-shop-tag">
        <Icon name="shop" />
        <span>
          Seller: <strong>{order.seller}</strong>
        </span>
      </div>

      <ul className="order-items-list">
        {order.items.map((item) => (
          <li className="order-item" key={item.id}>
            <div className="order-thumb" aria-hidden="true">
              <Icon name="package" />
            </div>
            <div className="order-item-info">
              <h2>{item.title}</h2>
              <p className="variant">{item.variant}</p>
              <p className="qty-price">
                {item.quantity} × {formatPrice(item.unitPrice)}
              </p>
            </div>
            <span className="item-total">{formatPrice(item.totalPrice)}</span>
          </li>
        ))}
      </ul>

      {order.status === "Pending Payment" ? (
        <div className="escrow-order-banner payment-pending-banner">
          <Icon name="clock" />
          <div>
            <p className="banner-title">Payment is waiting for you</p>
            <p className="banner-note">
              Selesaikan pembayaran agar dana Anda terlindungi oleh Escrow SocMark.
            </p>
          </div>
        </div>
      ) : order.status === "Disputed" ? (
        <div className="escrow-order-banner dispute-banner">
          <Icon name="alert" />
          <div>
            <p className="banner-title">Dispute sedang ditinjau</p>
            <p className="banner-note">
              Dana tetap aman di escrow hingga tim SocMark menyelesaikan laporan Anda.
            </p>
          </div>
        </div>
      ) : order.status === "Cancelled" ? (
        <div className="escrow-order-banner cancelled-banner">
          <Icon name="close" />
          <div>
            <p className="banner-title">
              {order.escrowStatus === "refunded" ? (
                <>
                  Pesanan dibatalkan — dana sebesar{" "}
                  <strong>{formatPrice(order.total)}</strong> telah dikembalikan.
                </>
              ) : (
                "Pesanan dibatalkan"
              )}
            </p>
            <p className="banner-note">
              {order.escrowStatus === "refunded"
                ? "Dana escrow telah di-refund ke metode pembayaran Anda."
                : "Pesanan ini telah dibatalkan dan tidak lagi diproses."}
            </p>
          </div>
        </div>
      ) : (
        <div className={`escrow-order-banner ${isCompleted ? "released-banner" : ""}`}>
          <Icon name="shield" />
          <div>
            <p className="banner-title">
              {isCompleted ? (
                <>
                  Dana sebesar <strong>{formatPrice(order.total)}</strong> telah
                  diteruskan ke penjual.
                </>
              ) : (
                <>
                  Dana sebesar <strong>{formatPrice(order.total)}</strong> berada di
                  Escrow SocMark.
                </>
              )}
            </p>
            <p className="banner-note">
              {isCompleted
                ? "Transaksi selesai. Terima kasih telah berbelanja di SocMark."
                : "Dana otomatis dilepas ke penjual dalam 48 jam setelah barang terkirim jika tidak ada komplain."}
            </p>
          </div>
        </div>
      )}

      {order.tracking.length > 0 && (
        <section
          className="tracking-timeline-box"
          aria-label={`Courier tracking for order ${order.orderNumber}`}
        >
          <button
            className="timeline-toggle"
            type="button"
            aria-expanded={expanded}
            onClick={() => onToggleTracking(order.id)}
          >
            <span>
              <strong>Courier Tracking</strong>
              <small>
                {order.courier && order.trackingNumber
                  ? `${order.courier} · Tracking: #${order.trackingNumber}`
                  : "Awaiting shipment tracking"}
              </small>
            </span>
            <span className="timeline-toggle-action">
              {expanded ? "Hide details" : "Show details"} <Icon name="chevron" />
            </span>
          </button>
          {expanded && (
            <ol className="stepper-track">
              {order.tracking.map((event, index) => {
                const done = index < order.currentStep || isCompleted;
                const active = index === order.currentStep && !isCompleted;
                return (
                  <li
                    className={`step-point${done ? " done" : ""}${active ? " active" : ""}`}
                    key={event.label}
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
          )}
        </section>
      )}

      <footer className="order-card-footer">
        <div className="total-amount-box">
          <span className="caption">Total Order</span>
          <strong>{formatPrice(order.total)}</strong>
        </div>
        <div className="order-action-buttons">
          <Link className="btn-secondary" href="/chat">
            <Icon name="chat" />
            <span>{isMerchantView ? "Contact Buyer" : "Contact Seller"}</span>
          </Link>
          {canShipOrder && (
            <button className="btn-primary" type="button" onClick={() => onShip(order)}>
              <Icon name="truck" />
              <span>Update Shipment Tracking</span>
            </button>
          )}
          {canRaiseDispute && (
            <button className="btn-outline" type="button" onClick={() => onDispute(order)}>
              <Icon name="alert" />
              <span>Raise Dispute</span>
            </button>
          )}
          {canConfirmDelivery && (
            <button className="btn-primary" type="button" onClick={() => onConfirm(order)}>
              <Icon name="check" />
              <span>Confirm Received & Release Payment</span>
            </button>
          )}
          {!isMerchantView && order.status === "Pending Payment" && (
            <Link className="btn-primary" href="/checkout">
              <span>Complete Payment</span>
            </Link>
          )}
          {isCompleted && (
            <span className="completed-note">
              <Icon name="check" /> Payment released
            </span>
          )}
        </div>
      </footer>
    </article>
  );
}

export default function OrdersPage() {
  const { status: authStatus, activeRole } = useAuth();
  const isMerchantView = activeRole === "merchant";

  const [orders, setOrders] = useState<Order[]>([]);
  const [loadedKey, setLoadedKey] = useState<string>("");
  const [reloadToken, setReloadToken] = useState(0);
  const [errorMessage, setErrorMessage] = useState("");
  const [activeFilter, setActiveFilter] = useState<Filter>("All");
  const [expandedOrders, setExpandedOrders] = useState<Set<string>>(new Set());
  const [confirmationOrder, setConfirmationOrder] = useState<Order | null>(null);
  const [disputeOrder, setDisputeOrder] = useState<Order | null>(null);
  const [disputeReason, setDisputeReason] = useState("");
  const [shipOrder, setShipOrder] = useState<Order | null>(null);
  const [shippingCarrier, setShippingCarrier] = useState("");
  const [trackingNumber, setTrackingNumber] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState("");

  const requestKey =
    authStatus === "authenticated" ? `${activeRole}:${reloadToken}` : "";
  const loading =
    authStatus === "loading" ||
    (authStatus === "authenticated" && loadedKey !== requestKey);

  useEffect(() => {
    if (authStatus !== "authenticated") return;
    let cancelled = false;

    async function fetchOrders() {
      try {
        const res = await apiFetch("/api/v1/orders?limit=50");
        if (!res.ok) {
          const msg = await readErrorMessage(res, "Gagal memuat daftar pesanan.");
          throw new Error(msg);
        }
        const payload = (await res.json()) as { data?: ApiOrder[] };
        if (cancelled) return;
        const mapped = (payload.data ?? []).map(mapApiOrder);
        setOrders(mapped);
        setErrorMessage("");
        const firstShipped = mapped.find((order) => order.status === "Shipped");
        setExpandedOrders(firstShipped ? new Set([firstShipped.id]) : new Set());
        if (typeof window !== "undefined") {
          const params = new URLSearchParams(window.location.search);
          if (params.get("checkout") === "success") {
            const ordersParam = params.get("orders");
            const countParam = params.get("count");
            setToast(
              ordersParam
                ? `Payment confirmed! Escrow active for ${ordersParam}.`
                : `Payment confirmed! ${countParam ?? "Your"} order(s) are now secured in Escrow.`,
            );
          }
        }
      } catch (err) {
        if (cancelled) return;
        setErrorMessage(
          err instanceof Error ? err.message : "Gagal memuat daftar pesanan.",
        );
        setOrders([]);
      } finally {
        if (!cancelled) {
          setLoadedKey(requestKey);
        }
      }
    }

    void fetchOrders();
    return () => {
      cancelled = true;
    };
  }, [authStatus, requestKey]);

  const visibleOrders =
    activeFilter === "All"
      ? orders
      : orders.filter((order) => order.status === activeFilter);

  function toggleTracking(id: string) {
    setExpandedOrders((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function replaceOrderInState(updatedApiOrder: ApiOrder) {
    const mapped = mapApiOrder(updatedApiOrder);
    setOrders((current) =>
      current.map((order) => (order.id === mapped.id ? mapped : order)),
    );
  }

  async function confirmDelivery() {
    if (!confirmationOrder || submitting) return;
    setSubmitting(true);
    try {
      const res = await apiFetch(
        `/api/v1/orders/${confirmationOrder.id}/confirm-delivery`,
        { method: "POST" },
      );
      if (!res.ok) {
        throw new Error(
          await readErrorMessage(res, "Gagal mengkonfirmasi pengiriman."),
        );
      }
      const updated = (await res.json()) as ApiOrder;
      replaceOrderInState(updated);
      setToast(
        `Payment for order #${confirmationOrder.orderNumber} has been released.`,
      );
      setConfirmationOrder(null);
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : "Gagal mengkonfirmasi pengiriman.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function submitDispute(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = disputeReason.trim();
    if (!disputeOrder || trimmed.length < 10 || submitting) return;

    setSubmitting(true);
    try {
      const res = await apiFetch(`/api/v1/orders/${disputeOrder.id}/dispute`, {
        method: "POST",
        body: JSON.stringify({ reason: trimmed }),
      });
      if (!res.ok) {
        throw new Error(await readErrorMessage(res, "Gagal mengirim dispute."));
      }
      const updated = (await res.json()) as ApiOrder;
      replaceOrderInState(updated);
      setToast(`Dispute for order #${disputeOrder.orderNumber} has been submitted.`);
      setDisputeOrder(null);
      setDisputeReason("");
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Gagal mengirim dispute.");
    } finally {
      setSubmitting(false);
    }
  }

  async function submitShipment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!shipOrder || !shippingCarrier.trim() || !trackingNumber.trim() || submitting) {
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch(`/api/v1/orders/${shipOrder.id}/ship`, {
        method: "PATCH",
        body: JSON.stringify({
          shippingCarrier: shippingCarrier.trim(),
          trackingNumber: trackingNumber.trim(),
        }),
      });
      if (!res.ok) {
        throw new Error(
          await readErrorMessage(res, "Gagal memperbarui informasi pengiriman."),
        );
      }
      const updated = (await res.json()) as ApiOrder;
      replaceOrderInState(updated);
      setToast(
        `Tracking number updated for order #${shipOrder.orderNumber}.`,
      );
      setShipOrder(null);
      setShippingCarrier("");
      setTrackingNumber("");
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : "Gagal memperbarui informasi pengiriman.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <main className="orders-page">
        <div className="orders-container">
          <header className="orders-header">
            <p className="orders-eyebrow">
              {isMerchantView ? "MERCHANT FULFILLMENT" : "YOUR SHOPPING ACTIVITY"}
            </p>
            <h1>
              {isMerchantView
                ? "Store Orders & Fulfillment"
                : "My Orders & Escrow Status"}
            </h1>
            <p>
              {isMerchantView
                ? "Kelola pengiriman pesanan toko Anda dan pantau status pelepasan escrow."
                : "Lacak status pengiriman dan pelepasan dana transaksi Anda."}
            </p>
          </header>

          <nav className="orders-tabs" aria-label="Filter orders">
            {FILTERS.map(({ value, label }) => {
              const count =
                value === "All"
                  ? orders.length
                  : orders.filter((order) => order.status === value).length;
              return (
                <button
                  className={`tab-item${activeFilter === value ? " active" : ""}`}
                  type="button"
                  key={value}
                  aria-pressed={activeFilter === value}
                  onClick={() => setActiveFilter(value)}
                >
                  {label}
                  <span>{count}</span>
                </button>
              );
            })}
          </nav>

          <section
            className="orders-list-section"
            aria-label={`${
              FILTERS.find((filter) => filter.value === activeFilter)?.label
            } orders`}
          >
            <div className="orders-results-heading">
              <h2>
                {activeFilter === "All"
                  ? "Order History"
                  : FILTERS.find((filter) => filter.value === activeFilter)?.label}
              </h2>
              <span>
                {visibleOrders.length}{" "}
                {visibleOrders.length === 1 ? "order" : "orders"}
              </span>
            </div>

            {loading ? (
              <div className="orders-empty-state">
                <span>
                  <Icon name="clock" />
                </span>
                <h3>Loading orders...</h3>
                <p>Sedang mengambil data pesanan terbaru dari server.</p>
              </div>
            ) : authStatus === "guest" ? (
              <div className="orders-empty-state">
                <span>
                  <Icon name="package" />
                </span>
                <h3>Sign in to view your orders</h3>
                <p>Masuk ke akun SocMark untuk melihat riwayat pesanan dan escrow.</p>
                <Link className="btn-primary" href="/login">
                  Sign in
                </Link>
              </div>
            ) : errorMessage ? (
              <div className="orders-empty-state">
                <span>
                  <Icon name="alert" />
                </span>
                <h3>Unable to load orders</h3>
                <p>{errorMessage}</p>
                <button type="button" onClick={() => setReloadToken((n) => n + 1)}>
                  Retry
                </button>
              </div>
            ) : visibleOrders.length > 0 ? (
              <div className="orders-list">
                {visibleOrders.map((order) => (
                  <OrderCard
                    key={order.id}
                    order={order}
                    expanded={expandedOrders.has(order.id)}
                    isMerchantView={isMerchantView}
                    onToggleTracking={toggleTracking}
                    onConfirm={setConfirmationOrder}
                    onDispute={(selectedOrder) => {
                      setDisputeOrder(selectedOrder);
                      setDisputeReason("");
                    }}
                    onShip={(selectedOrder) => {
                      setShipOrder(selectedOrder);
                      setShippingCarrier(selectedOrder.courier ?? "");
                      setTrackingNumber(selectedOrder.trackingNumber ?? "");
                    }}
                  />
                ))}
              </div>
            ) : (
              <div className="orders-empty-state">
                <span>
                  <Icon name="package" />
                </span>
                <h3>No orders in this category</h3>
                <p>Pesanan dengan status ini akan muncul di sini.</p>
                <button type="button" onClick={() => setActiveFilter("All")}>
                  View all orders
                </button>
              </div>
            )}
          </section>
        </div>
      </main>

      {confirmationOrder && (
        <div
          className="orders-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setConfirmationOrder(null);
          }}
        >
          <section
            className="orders-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-title"
          >
            <button
              className="modal-close"
              type="button"
              aria-label="Close dialog"
              onClick={() => setConfirmationOrder(null)}
            >
              <Icon name="close" />
            </button>
            <span className="modal-icon confirm-modal-icon">
              <Icon name="shield" />
            </span>
            <h2 id="confirm-title">Confirm you received this order?</h2>
            <p>
              Setelah dikonfirmasi, <strong>{formatPrice(confirmationOrder.total)}</strong>{" "}
              akan langsung diteruskan ke rekening penjual. Aksi ini tidak dapat
              dibatalkan.
            </p>
            <div className="modal-order-ref">Order #{confirmationOrder.orderNumber}</div>
            <div className="modal-actions">
              <button
                className="btn-modal-secondary"
                type="button"
                onClick={() => setConfirmationOrder(null)}
              >
                Not yet
              </button>
              <button
                className="btn-primary"
                type="button"
                disabled={submitting}
                onClick={() => void confirmDelivery()}
              >
                <Icon name="check" /> {submitting ? "Releasing..." : "Yes, release payment"}
              </button>
            </div>
          </section>
        </div>
      )}

      {disputeOrder && (
        <div
          className="orders-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDisputeOrder(null);
          }}
        >
          <section
            className="orders-modal dispute-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="dispute-title"
          >
            <button
              className="modal-close"
              type="button"
              aria-label="Close dialog"
              onClick={() => setDisputeOrder(null)}
            >
              <Icon name="close" />
            </button>
            <span className="modal-icon dispute-modal-icon">
              <Icon name="alert" />
            </span>
            <h2 id="dispute-title">Report an issue</h2>
            <p>
              Jelaskan masalah pada pesanan #{disputeOrder.orderNumber}. Dana escrow akan
              tetap aman saat tim kami meninjau laporan.
            </p>
            <form onSubmit={(event) => void submitDispute(event)}>
              <label htmlFor="dispute-reason">What happened?</label>
              <textarea
                id="dispute-reason"
                value={disputeReason}
                onChange={(event) => setDisputeReason(event.target.value)}
                placeholder="Contoh: barang yang diterima rusak atau tidak sesuai deskripsi..."
                minLength={10}
                maxLength={1000}
                required
              />
              <span className="form-hint">
                Minimum 10 characters · {disputeReason.length}/1000
              </span>
              <div className="modal-actions">
                <button
                  className="btn-modal-secondary"
                  type="button"
                  onClick={() => setDisputeOrder(null)}
                >
                  Cancel
                </button>
                <button
                  className="btn-primary"
                  type="submit"
                  disabled={disputeReason.trim().length < 10 || submitting}
                >
                  {submitting ? "Submitting..." : "Submit dispute"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {shipOrder && (
        <div
          className="orders-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setShipOrder(null);
          }}
        >
          <section
            className="orders-modal dispute-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ship-title"
          >
            <button
              className="modal-close"
              type="button"
              aria-label="Close dialog"
              onClick={() => setShipOrder(null)}
            >
              <Icon name="close" />
            </button>
            <span className="modal-icon confirm-modal-icon">
              <Icon name="truck" />
            </span>
            <h2 id="ship-title">Update shipment tracking</h2>
            <p>
              Masukkan nama kurir dan nomor resi untuk pesanan #{shipOrder.orderNumber}.
            </p>
            <form onSubmit={(event) => void submitShipment(event)}>
              <label htmlFor="shipping-carrier">Shipping carrier</label>
              <input
                id="shipping-carrier"
                type="text"
                value={shippingCarrier}
                onChange={(event) => setShippingCarrier(event.target.value)}
                placeholder="Contoh: J&T Express"
                maxLength={64}
                required
              />
              <label htmlFor="tracking-number">Tracking number</label>
              <input
                id="tracking-number"
                type="text"
                value={trackingNumber}
                onChange={(event) => setTrackingNumber(event.target.value)}
                placeholder="Contoh: JT889210293"
                maxLength={128}
                required
              />
              <div className="modal-actions">
                <button
                  className="btn-modal-secondary"
                  type="button"
                  onClick={() => setShipOrder(null)}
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
        <div className="orders-toast" role="status">
          <Icon name="check" />
          {toast}
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setToast("")}
          >
            <Icon name="close" />
          </button>
        </div>
      )}
    </>
  );
}
