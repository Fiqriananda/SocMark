"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import { useAuth } from "../context/AuthContext";
import {
  ApiError,
  confirmOrderDelivery,
  fetchOrders,
  submitOrderDispute,
  updateOrderShipment,
  updateOrderStatus,
  type ApiOrder,
  type ApiOrderStatus,
  type ApiPaymentStatus,
  type ApiTrackingEvent,
} from "../lib/api";
import "./orders.css";

type OrderStatus =
  | "Pending Payment"
  | "In Escrow / Processing"
  | "Shipped"
  | "Completed"
  | "Disputed"
  | "Cancelled";

type Filter = "All" | OrderStatus;

type OrderItemView = {
  id: string;
  title: string;
  variant: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  imageUrl?: string;
};

type Order = {
  id: string;
  orderNumber: string;
  buyerId?: string;
  sellerId?: string;
  apiStatus: ApiOrderStatus;
  seller: string;
  items: OrderItemView[];
  total: number;
  date: string;
  status: OrderStatus;
  courier?: string;
  trackingNumber?: string;
  escrowStatus?: ApiPaymentStatus;
  payoutReleaseDue?: string;
  releasedAt?: string;
  currentStep: number;
  tracking: ApiTrackingEvent[];
};

type ToastState = {
  type: "success" | "error";
  message: string;
};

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

const FILTERS: { value: Filter; label: string; queryValue?: string }[] = [
  { value: "All", label: "All Orders" },
  { value: "Pending Payment", label: "Pending Payment", queryValue: "pending_payment" },
  { value: "In Escrow / Processing", label: "In Escrow", queryValue: "processing" },
  { value: "Shipped", label: "Shipped", queryValue: "shipped" },
  { value: "Completed", label: "Completed", queryValue: "completed" },
  { value: "Disputed", label: "Disputed", queryValue: "disputed" },
  { value: "Cancelled", label: "Cancelled", queryValue: "cancelled" },
];

const SINGLE_STATUS_QUERY: Partial<Record<Filter, ApiOrderStatus>> = {
  "Pending Payment": "pending_payment",
  Completed: "completed",
  Disputed: "disputed",
  Cancelled: "cancelled",
};

const EMPTY_COUNTS: Record<Filter, number> = {
  All: 0,
  "Pending Payment": 0,
  "In Escrow / Processing": 0,
  Shipped: 0,
  Completed: 0,
  Disputed: 0,
  Cancelled: 0,
};

const TOAST_AUTO_DISMISS_MS = 4500;
const DISPUTE_MIN_LENGTH = 10;
const DISPUTE_MAX_LENGTH = 1000;
const FILTER_CHANGE_EVENT = "socmark:ordersFilterChange";

function parseFilterFromQuery(raw: string | null): Filter {
  switch (raw) {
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
      return "Cancelled";
    default:
      return "All";
  }
}

function subscribeOrderFilter(callback: () => void) {
  window.addEventListener("popstate", callback);
  window.addEventListener(FILTER_CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener("popstate", callback);
    window.removeEventListener(FILTER_CHANGE_EVENT, callback);
  };
}

function getClientOrderFilter(): Filter {
  const params = new URLSearchParams(window.location.search);
  return parseFilterFromQuery(params.get("status"));
}

function getServerOrderFilter(): Filter {
  return "All";
}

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

function getStatusBadgeLabel(order: Order): string {
  switch (order.apiStatus) {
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
      return order.escrowStatus === "released_to_seller"
        ? "Completed (Escrow Released)"
        : "Completed";
    case "cancelled":
      return order.escrowStatus === "refunded"
        ? "Cancelled (Refunded)"
        : "Cancelled";
    case "disputed":
    default:
      return "Dispute in Review";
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
          imageUrl: item.imageUrl ?? undefined,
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
    buyerId: apiOrder.buyerId,
    sellerId: apiOrder.sellerId ?? undefined,
    apiStatus: apiOrder.status,
    seller: apiOrder.shop?.shopName ?? "SocMark Store",
    items,
    total: Number(apiOrder.totalAmount),
    date: formatOrderDate(apiOrder.createdAt),
    status: mapOrderStatus(apiOrder.status),
    courier: apiOrder.shippingCarrier ?? undefined,
    trackingNumber: apiOrder.trackingNumber ?? undefined,
    escrowStatus:
      apiOrder.escrowTransaction?.paymentStatus ??
      apiOrder.escrowStatus ??
      undefined,
    payoutReleaseDue: apiOrder.escrowTransaction?.payoutReleaseDue ?? undefined,
    releasedAt: apiOrder.escrowTransaction?.releasedAt ?? undefined,
    currentStep: apiOrder.tracking?.currentStep ?? 0,
    tracking: apiOrder.tracking?.events ?? [],
  };
}

function computeStatusCounts(allOrders: Order[]): Record<Filter, number> {
  const counts: Record<Filter, number> = { ...EMPTY_COUNTS, All: allOrders.length };
  for (const order of allOrders) {
    counts[order.status] = (counts[order.status] ?? 0) + 1;
  }
  return counts;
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

function OrderItemThumb({ imageUrl, title }: { imageUrl?: string; title: string }) {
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

function EscrowBanner({ order }: { order: Order }) {
  const isRefunded = order.escrowStatus === "refunded";
  const isReleased =
    order.escrowStatus === "released_to_seller" || order.apiStatus === "completed";
  const isPendingPayment =
    order.apiStatus === "pending_payment" || order.escrowStatus === "initiated";

  if (isRefunded) {
    return (
      <div className="escrow-order-banner cancelled-banner">
        <Icon name="shield" />
        <div>
          <p className="banner-title">
            Funds of <strong>{formatPrice(order.total)}</strong> have been refunded.
          </p>
          <p className="banner-note">
            The escrow refund for this order has been processed.
          </p>
        </div>
      </div>
    );
  }

  if (order.apiStatus === "cancelled") {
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

  if (order.apiStatus === "disputed") {
    return (
      <div className="escrow-order-banner dispute-banner">
        <Icon name="alert" />
        <div>
          <p className="banner-title">Dispute in review</p>
          <p className="banner-note">
            {formatPrice(order.total)} remains safely held in escrow while the
            SocMark team reviews your report.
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
          <p className="banner-title">Payment is waiting for you</p>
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
            Funds of <strong>{formatPrice(order.total)}</strong> have been released
            to the seller.
          </p>
          <p className="banner-note">
            {order.releasedAt
              ? `Released on ${formatOrderDate(order.releasedAt)}. Thank you for shopping on SocMark.`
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
          Funds of <strong>{formatPrice(order.total)}</strong> are held in SocMark
          Escrow.
        </p>
        <p className="banner-note">
          {order.payoutReleaseDue
            ? `Funds will automatically release to the seller on ${formatOrderDate(order.payoutReleaseDue)} if no dispute is raised.`
            : "Funds automatically release to the seller 48 hours after delivery if no dispute is raised."}
        </p>
      </div>
    </div>
  );
}

function OrderCard({
  order,
  expanded,
  isMerchantView,
  statusBusy,
  onToggleTracking,
  onConfirm,
  onDispute,
  onShip,
  onQuickStatus,
}: {
  order: Order;
  expanded: boolean;
  isMerchantView: boolean;
  statusBusy: boolean;
  onToggleTracking: (id: string) => void;
  onConfirm: (order: Order) => void;
  onDispute: (order: Order) => void;
  onShip: (order: Order) => void;
  onQuickStatus: (order: Order, nextStatus: ApiOrderStatus) => void;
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
  const canMarkProcessing = isMerchantView && order.apiStatus === "paid";
  const canMarkDelivered = isMerchantView && order.apiStatus === "shipped";
  const canMarkCompleted = isMerchantView && order.apiStatus === "delivered";
  const canCancelOrder =
    isMerchantView &&
    (order.apiStatus === "pending_payment" ||
      order.apiStatus === "paid" ||
      order.apiStatus === "processing");
  const isCompleted =
    order.status === "Completed" || order.escrowStatus === "released_to_seller";

  return (
    <article className="order-card">
      <header className="order-card-header">
        <div className="order-meta-left">
          <span className="order-package-icon">
            <Icon name="package" />
          </span>
          <Link
            className="order-id order-id-link"
            href={`/orders/${encodeURIComponent(order.id)}`}
          >
            Order #{order.orderNumber}
          </Link>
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
          {getStatusBadgeLabel(order)}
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
            <OrderItemThumb imageUrl={item.imageUrl} title={item.title} />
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

      <EscrowBanner order={order} />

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
          )}
        </section>
      )}

      <footer className="order-card-footer">
        <div className="total-amount-box">
          <span className="caption">Total Order</span>
          <strong>{formatPrice(order.total)}</strong>
        </div>
        <div className="order-action-buttons">
          <Link
            className="btn-secondary"
            href={`/orders/${encodeURIComponent(order.id)}`}
          >
            <Icon name="package" />
            <span>View Details</span>
          </Link>
          <Link
            className="btn-secondary"
            href={
              isMerchantView && order.buyerId
                ? `/chat?recipientId=${encodeURIComponent(order.buyerId)}`
                : !isMerchantView && order.sellerId
                  ? `/chat?recipientId=${encodeURIComponent(order.sellerId)}`
                  : "/chat"
            }
          >
            <Icon name="chat" />
            <span>{isMerchantView ? "Contact Buyer" : "Contact Seller"}</span>
          </Link>
          {canMarkProcessing && (
            <button
              className="btn-secondary"
              type="button"
              disabled={statusBusy}
              onClick={() => onQuickStatus(order, "processing")}
            >
              <span>Process Order</span>
            </button>
          )}
          {canShipOrder && (
            <button className="btn-primary" type="button" onClick={() => onShip(order)}>
              <Icon name="truck" />
              <span>Ship &amp; Add Tracking</span>
            </button>
          )}
          {canMarkDelivered && (
            <button
              className="btn-primary"
              type="button"
              disabled={statusBusy}
              onClick={() => onQuickStatus(order, "delivered")}
            >
              <Icon name="check" />
              <span>Mark Delivered</span>
            </button>
          )}
          {canMarkCompleted && (
            <button
              className="btn-primary"
              type="button"
              disabled={statusBusy}
              onClick={() => onQuickStatus(order, "completed")}
            >
              <Icon name="check" />
              <span>Mark Completed</span>
            </button>
          )}
          {canCancelOrder && (
            <button
              className="btn-outline"
              type="button"
              disabled={statusBusy}
              onClick={() => onQuickStatus(order, "cancelled")}
            >
              <span>Cancel Order</span>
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
  const { status: authStatus, activeRole, logout } = useAuth();
  const isMerchantView = activeRole === "merchant";

  const [orders, setOrders] = useState<Order[]>([]);
  const [statusCounts, setStatusCounts] = useState<Record<Filter, number>>(EMPTY_COUNTS);
  const [loadedKey, setLoadedKey] = useState<string>("");
  const [reloadToken, setReloadToken] = useState(0);
  const [errorMessage, setErrorMessage] = useState("");
  const activeFilter = useSyncExternalStore(
    subscribeOrderFilter,
    getClientOrderFilter,
    getServerOrderFilter,
  );
  const [expandedOrders, setExpandedOrders] = useState<Set<string>>(new Set());
  const [confirmationOrder, setConfirmationOrder] = useState<Order | null>(null);
  const [disputeOrder, setDisputeOrder] = useState<Order | null>(null);
  const [disputeReason, setDisputeReason] = useState("");
  const [shipOrder, setShipOrder] = useState<Order | null>(null);
  const [shippingCarrier, setShippingCarrier] = useState("");
  const [trackingNumber, setTrackingNumber] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  useEffect(() => {
    if (!confirmationOrder && !disputeOrder && !shipOrder) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting) {
        setConfirmationOrder(null);
        setDisputeOrder(null);
        setShipOrder(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmationOrder, disputeOrder, shipOrder, submitting]);

  const countsLoadedForRef = useRef<string>("");

  // Auto-dismiss toast notifications after a short delay.
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => {
      setToast(null);
    }, TOAST_AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const handleSelectFilter = useCallback((nextFilter: Filter) => {
    const url = new URL(window.location.href);
    const queryValue = FILTERS.find((item) => item.value === nextFilter)?.queryValue;
    if (queryValue) url.searchParams.set("status", queryValue);
    else url.searchParams.delete("status");
    window.history.replaceState(null, "", url.toString());
    window.dispatchEvent(new Event(FILTER_CHANGE_EVENT));
  }, []);

  const handleUnauthorized = useCallback(() => {
    setConfirmationOrder(null);
    setDisputeOrder(null);
    setShipOrder(null);
    setOrders([]);
    setStatusCounts(EMPTY_COUNTS);
    setErrorMessage("");
    logout();
    setToast({
      type: "error",
      message: "Your session has expired. Please sign in again.",
    });
  }, [logout]);

  const countsScopeKey = `${activeRole}:${reloadToken}`;
  const requestKey =
    authStatus === "authenticated" ? `${countsScopeKey}:${activeFilter}` : "";
  const loading =
    authStatus === "loading" ||
    (authStatus === "authenticated" && loadedKey !== requestKey);

  useEffect(() => {
    if (authStatus !== "authenticated") return;
    let cancelled = false;

    async function loadOrders() {
      try {
        const singleStatus = SINGLE_STATUS_QUERY[activeFilter];
        const needsCountsRefresh = countsLoadedForRef.current !== countsScopeKey;

        if (singleStatus) {
          const [filteredRes, allRes] = await Promise.all([
            fetchOrders({ status: singleStatus, limit: 50 }),
            needsCountsRefresh ? fetchOrders({ limit: 50 }) : Promise.resolve(null),
          ]);
          if (cancelled) return;

          const mappedFiltered = (filteredRes.data ?? []).map(mapApiOrder);
          setOrders(mappedFiltered);
          if (allRes) {
            setStatusCounts(computeStatusCounts((allRes.data ?? []).map(mapApiOrder)));
            countsLoadedForRef.current = countsScopeKey;
          }
          setErrorMessage("");
          const firstShipped = mappedFiltered.find((order) => order.status === "Shipped");
          setExpandedOrders(firstShipped ? new Set([firstShipped.id]) : new Set());
        } else {
          const allRes = await fetchOrders({ limit: 50 });
          if (cancelled) return;

          const mappedAll = (allRes.data ?? []).map(mapApiOrder);
          setStatusCounts(computeStatusCounts(mappedAll));
          countsLoadedForRef.current = countsScopeKey;

          const visible =
            activeFilter === "All"
              ? mappedAll
              : mappedAll.filter((order) => order.status === activeFilter);
          setOrders(visible);
          setErrorMessage("");
          const firstShipped = visible.find((order) => order.status === "Shipped");
          setExpandedOrders(firstShipped ? new Set([firstShipped.id]) : new Set());
        }
        if (typeof window !== "undefined") {
          const params = new URLSearchParams(window.location.search);
          if (params.get("checkout") === "success") {
            const ordersParam = params.get("orders");
            const countParam = params.get("count");
            setToast({
              type: "success",
              message: ordersParam
                ? `Payment confirmed! Escrow active for ${ordersParam}.`
                : `Payment confirmed! ${countParam ?? "Your"} order(s) are now secured in Escrow.`,
            });
          }
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) {
          handleUnauthorized();
          return;
        }
        setErrorMessage(
          err instanceof Error ? err.message : "Failed to load orders.",
        );
        setOrders([]);
      } finally {
        if (!cancelled) {
          setLoadedKey(requestKey);
        }
      }
    }

    void loadOrders();
    return () => {
      cancelled = true;
    };
  }, [
    authStatus,
    activeFilter,
    countsScopeKey,
    requestKey,
    handleUnauthorized,
  ]);

  function toggleTracking(id: string) {
    setExpandedOrders((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function applyUpdatedOrder(previousStatus: OrderStatus, updatedApiOrder: ApiOrder) {
    const mapped = mapApiOrder(updatedApiOrder);

    setOrders((current) => {
      if (activeFilter !== "All" && mapped.status !== activeFilter) {
        return current.filter((order) => order.id !== mapped.id);
      }
      return current.map((order) => (order.id === mapped.id ? mapped : order));
    });

    if (previousStatus !== mapped.status) {
      setStatusCounts((current) => ({
        ...current,
        [previousStatus]: Math.max(0, (current[previousStatus] ?? 0) - 1),
        [mapped.status]: (current[mapped.status] ?? 0) + 1,
      }));
    }
  }

  async function confirmDelivery() {
    if (!confirmationOrder || submitting) return;
    setSubmitting(true);
    try {
      const updated = await confirmOrderDelivery(confirmationOrder.id);
      applyUpdatedOrder(confirmationOrder.status, updated);
      setToast({
        type: "success",
        message: `Payment for order #${confirmationOrder.orderNumber} has been released.`,
      });
      setConfirmationOrder(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleUnauthorized();
        return;
      }
      setToast({
        type: "error",
        message:
          err instanceof Error ? err.message : "Failed to confirm delivery.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  const trimmedDisputeReason = disputeReason.trim();
  const isDisputeReasonValid =
    trimmedDisputeReason.length >= DISPUTE_MIN_LENGTH &&
    trimmedDisputeReason.length <= DISPUTE_MAX_LENGTH;

  async function submitDispute(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!disputeOrder || !isDisputeReasonValid || submitting) return;

    setSubmitting(true);
    try {
      const updated = await submitOrderDispute(disputeOrder.id, trimmedDisputeReason);
      applyUpdatedOrder(disputeOrder.status, updated);
      setToast({
        type: "success",
        message: `Dispute for order #${disputeOrder.orderNumber} has been submitted.`,
      });
      setDisputeOrder(null);
      setDisputeReason("");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleUnauthorized();
        return;
      }
      setToast({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to submit dispute.",
      });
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
      const updated = await updateOrderShipment(shipOrder.id, {
        shippingCarrier: shippingCarrier.trim(),
        trackingNumber: trackingNumber.trim(),
      });
      applyUpdatedOrder(shipOrder.status, updated);
      setToast({
        type: "success",
        message: `Tracking number updated for order #${shipOrder.orderNumber}.`,
      });
      setShipOrder(null);
      setShippingCarrier("");
      setTrackingNumber("");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleUnauthorized();
        return;
      }
      setToast({
        type: "error",
        message:
          err instanceof Error
            ? err.message
            : "Failed to update shipment tracking.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleMerchantQuickStatus(
    targetOrder: Order,
    nextStatus: ApiOrderStatus,
  ) {
    if (submitting) return;
    setSubmitting(true);
    try {
      const updated = await updateOrderStatus(targetOrder.id, { status: nextStatus });
      applyUpdatedOrder(targetOrder.status, updated);
      setToast({
        type: "success",
        message: `Order #${targetOrder.orderNumber} status updated to ${nextStatus}.`,
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleUnauthorized();
        return;
      }
      setToast({
        type: "error",
        message:
          err instanceof Error
            ? err.message
            : "Failed to update order status.",
      });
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
                ? "Manage your store order status updates, shipments, and escrow payouts."
                : "Track your order shipments and escrow payment releases."}
            </p>
            {isMerchantView && (
              <div style={{ marginTop: "0.75rem" }}>
                <Link
                  href="/merchant?tab=orders"
                  className="btn-secondary"
                  style={{ textDecoration: "none", display: "inline-flex" }}
                >
                  <span>Open Merchant Panel (Bulk Update)</span>
                </Link>
              </div>
            )}
          </header>

          <nav className="orders-tabs" aria-label="Filter orders">
            {FILTERS.map(({ value, label }) => {
              const count = statusCounts[value] ?? 0;
              return (
                <button
                  className={`tab-item${activeFilter === value ? " active" : ""}`}
                  type="button"
                  key={value}
                  aria-pressed={activeFilter === value}
                  onClick={() => handleSelectFilter(value)}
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
                {orders.length} {orders.length === 1 ? "order" : "orders"}
              </span>
            </div>

            {loading ? (
              <div className="orders-empty-state">
                <span>
                  <Icon name="clock" />
                </span>
                <h3>Loading orders...</h3>
                <p>Fetching your latest orders from the server.</p>
              </div>
            ) : authStatus === "guest" ? (
              <div className="orders-empty-state">
                <span>
                  <Icon name="package" />
                </span>
                <h3>Sign in to view your orders</h3>
                <p>Sign in to your SocMark account to view your order and escrow history.</p>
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
            ) : orders.length > 0 ? (
              <div className="orders-list">
                {orders.map((order) => (
                  <OrderCard
                    key={order.id}
                    order={order}
                    expanded={expandedOrders.has(order.id)}
                    isMerchantView={isMerchantView}
                    statusBusy={submitting}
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
                    onQuickStatus={(selectedOrder, nextStatus) =>
                      void handleMerchantQuickStatus(selectedOrder, nextStatus)
                    }
                  />
                ))}
              </div>
            ) : (
              <div className="orders-empty-state">
                <span>
                  <Icon name="package" />
                </span>
                <h3>{activeFilter === "All" ? "No orders yet" : "No orders in this category"}</h3>
                <p>
                  {activeFilter === "All"
                    ? "Start shopping from the product catalog or creator feed to see your orders here."
                    : "Orders with this status will appear here."}
                </p>
                {activeFilter === "All" ? (
                  <Link href="/products" className="btn-primary" style={{ textDecoration: "none" }}>
                    Explore Products
                  </Link>
                ) : (
                  <button type="button" onClick={() => handleSelectFilter("All")}>
                    View all orders
                  </button>
                )}
              </div>
            )}
          </section>
        </div>
      </main>

      {confirmationOrder && (
        <div
          className="orders-modal-backdrop"
          onMouseDown={(event) => {
            if (!submitting && event.target === event.currentTarget) {
              setConfirmationOrder(null);
            }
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
              disabled={submitting}
              onClick={() => setConfirmationOrder(null)}
            >
              <Icon name="close" />
            </button>
            <span className="modal-icon confirm-modal-icon">
              <Icon name="shield" />
            </span>
            <h2 id="confirm-title">Confirm you received this order?</h2>
            <p>
              Once confirmed, <strong>{formatPrice(confirmationOrder.total)}</strong>{" "}
              will be released immediately to the seller. This action cannot be undone.
            </p>
            <div className="modal-order-ref">Order #{confirmationOrder.orderNumber}</div>
            <div className="modal-actions">
              <button
                className="btn-modal-secondary"
                type="button"
                disabled={submitting}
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
            if (!submitting && event.target === event.currentTarget) {
              setDisputeOrder(null);
            }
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
              disabled={submitting}
              onClick={() => setDisputeOrder(null)}
            >
              <Icon name="close" />
            </button>
            <span className="modal-icon dispute-modal-icon">
              <Icon name="alert" />
            </span>
            <h2 id="dispute-title">Report an issue</h2>
            <p>
              Describe the issue with order #{disputeOrder.orderNumber}. Escrow funds
              will remain safely on hold while our team reviews your report.
            </p>
            <form onSubmit={(event) => void submitDispute(event)}>
              <label htmlFor="dispute-reason">What happened?</label>
              <textarea
                id="dispute-reason"
                value={disputeReason}
                onChange={(event) => setDisputeReason(event.target.value)}
                placeholder="Example: The item arrived damaged or does not match the description..."
                minLength={DISPUTE_MIN_LENGTH}
                maxLength={DISPUTE_MAX_LENGTH}
                disabled={submitting}
                required
              />
              <span className="form-hint">
                {DISPUTE_MIN_LENGTH}–{DISPUTE_MAX_LENGTH} characters ·{" "}
                {trimmedDisputeReason.length}/{DISPUTE_MAX_LENGTH}
              </span>
              <div className="modal-actions">
                <button
                  className="btn-modal-secondary"
                  type="button"
                  disabled={submitting}
                  onClick={() => setDisputeOrder(null)}
                >
                  Cancel
                </button>
                <button
                  className="btn-primary"
                  type="submit"
                  disabled={!isDisputeReasonValid || submitting}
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
            if (!submitting && event.target === event.currentTarget) {
              setShipOrder(null);
            }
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
              disabled={submitting}
              onClick={() => setShipOrder(null)}
            >
              <Icon name="close" />
            </button>
            <span className="modal-icon confirm-modal-icon">
              <Icon name="truck" />
            </span>
            <h2 id="ship-title">Update shipment tracking</h2>
            <p>
              Enter the courier name and tracking number for order #{shipOrder.orderNumber}.
            </p>
            <form onSubmit={(event) => void submitShipment(event)}>
              <label htmlFor="shipping-carrier">Shipping carrier</label>
              <input
                id="shipping-carrier"
                type="text"
                value={shippingCarrier}
                onChange={(event) => setShippingCarrier(event.target.value)}
                placeholder="e.g. J&T Express"
                maxLength={64}
                disabled={submitting}
                required
              />
              <label htmlFor="tracking-number">Tracking number</label>
              <input
                id="tracking-number"
                type="text"
                value={trackingNumber}
                onChange={(event) => setTrackingNumber(event.target.value)}
                placeholder="e.g. JT889210293"
                maxLength={128}
                disabled={submitting}
                required
              />
              <div className="modal-actions">
                <button
                  className="btn-modal-secondary"
                  type="button"
                  disabled={submitting}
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
        <div
          className={`orders-toast${toast.type === "error" ? " orders-toast-error" : ""}`}
          role={toast.type === "error" ? "alert" : "status"}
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
