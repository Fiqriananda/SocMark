"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Fragment,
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
  aiBotSellerAssist,
  archiveMerchantProduct,
  bulkUpdateOrderStatus,
  createMerchantProduct,
  fetchMerchantDashboard,
  updateMerchantProduct,
  updateMerchantShop,
  updateOrderStatus,
  type ApiOrderStatus,
  type MerchantDashboardDto,
  type MerchantDashboardOrderDto,
  type MerchantDashboardProductDto,
  type MerchantRevenueTrendPoint,
} from "../lib/api";
import { FALLBACK_IMAGE, formatTimeAgo } from "../lib/feedApi";
import { decodeJwt, readStorage, STORAGE_KEYS } from "../lib/session";
import "./merchant.css";

type MerchantSection =
  | "dashboard"
  | "orders"
  | "products"
  | "add-product"
  | "social"
  | "settings";

type OrderFilter =
  | "all"
  | "pending_payment"
  | "paid"
  | "processing"
  | "shipped"
  | "delivered"
  | "completed"
  | "disputed"
  | "cancelled";

type ProductFilter = "all" | "active" | "draft" | "out_of_stock" | "archived";

const CARRIER_PRESETS = [
  "JNE Express",
  "J&T Express",
  "SiCepat",
  "AnterAja",
  "Pos Indonesia",
  "GoSend / GrabExpress",
];

const CONDITION_OPTIONS: Array<{
  value: "brand_new" | "like_new" | "good" | "fair";
  label: string;
}> = [
  { value: "brand_new", label: "Baru (Brand New)" },
  { value: "like_new", label: "Seperti Baru (Like New)" },
  { value: "good", label: "Baik (Good)" },
  { value: "fair", label: "Layak Pakai (Fair)" },
];

const NEXT_STATUS_BY_CURRENT: Record<ApiOrderStatus, ApiOrderStatus[]> = {
  pending_payment: ["cancelled"],
  paid: ["processing", "shipped", "cancelled"],
  processing: ["shipped", "cancelled"],
  shipped: ["delivered"],
  delivered: ["completed"],
  completed: [],
  disputed: [],
  cancelled: [],
};

const BULK_STATUS_OPTIONS: Array<{ value: ApiOrderStatus; label: string }> = [
  { value: "processing", label: "Diproses (Processing)" },
  { value: "shipped", label: "Dikirim (Shipped)" },
  { value: "delivered", label: "Tiba (Delivered)" },
  { value: "completed", label: "Selesai (Completed)" },
  { value: "cancelled", label: "Dibatalkan (Cancelled)" },
];

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

function formatMoney(value: number): string {
  return usd.format(Number.isFinite(value) ? value : 0);
}

function formatCompactMoney(value: number): string {
  if (!Number.isFinite(value) || value === 0) return "$0";
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1000) return `$${(value / 1000).toFixed(1)}k`;
  return `$${Math.round(value)}`;
}

function optimizeImageUrl(src: string | null | undefined): string {
  if (!src || !src.trim()) return FALLBACK_IMAGE;
  const trimmed = src.trim();
  if (trimmed.includes("images.unsplash.com/") && !trimmed.includes("?")) {
    return `${trimmed}?auto=format&fit=crop&w=480&q=80`;
  }
  return trimmed;
}

function sanitizeSlugTyping(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+/, "");
}

function finalizeSlug(value: string): string {
  return sanitizeSlugTyping(value).replace(/-+$/g, "");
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

function productStatusLabel(status: string): string {
  switch (status) {
    case "active":
      return "Aktif";
    case "draft":
      return "Draft";
    case "out_of_stock":
      return "Stok Habis";
    case "archived":
      return "Arsip";
    default:
      return status;
  }
}

function parseSection(tab: string | null): MerchantSection {
  if (
    tab === "dashboard" ||
    tab === "orders" ||
    tab === "products" ||
    tab === "add-product" ||
    tab === "social" ||
    tab === "settings"
  ) {
    return tab;
  }
  return "dashboard";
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
  const [failed, setFailed] = useState(false);
  const resolved = !failed ? optimizeImageUrl(src) : FALLBACK_IMAGE;
  return (
    <img
      src={resolved}
      alt={alt}
      className={className}
      onError={() => setFailed(true)}
    />
  );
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

function RevenueAreaChart({ series }: { series: MerchantRevenueTrendPoint[] }) {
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
    <div className="mp-chart-wrap">
      <svg
        className="mp-chart-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Grafik tren pendapatan 7 hari terakhir"
      >
        <defs>
          <linearGradient id="mpRevGrad" x1="0" y1="0" x2="0" y2="1">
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

        {areaPath && <path d={areaPath} fill="url(#mpRevGrad)" />}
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
              <title>{`${pt.label}: ${formatMoney(pt.revenue)} (${pt.orders} pesanan)`}</title>
            </circle>
          </g>
        ))}
      </svg>

      <div className="mp-chart-axis">
        {points.map((pt) => (
          <span key={pt.date} className="mp-chart-day">
            {pt.label}
          </span>
        ))}
      </div>
    </div>
  );
}

function MerchantWorkspaceInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { status, user, activeRole, isSwitchingRole, switchRole } = useAuth();

  const urlSection = parseSection(searchParams.get("tab"));
  const [section, setSection] = useState<MerchantSection>(urlSection);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState("");
  const [copiedSlug, setCopiedSlug] = useState(false);

  const [data, setData] = useState<MerchantDashboardDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [error, setError] = useState("");
  const [banner, setBanner] = useState<{
    text: string;
    tone: "success" | "error";
  } | null>(null);

  const [orderFilter, setOrderFilter] = useState<OrderFilter>("all");
  const [orderSearch, setOrderSearch] = useState("");
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [bulkStatus, setBulkStatus] = useState<ApiOrderStatus>("processing");
  const [bulkCarrier, setBulkCarrier] = useState("JNE Express");
  const [bulkTracking, setBulkTracking] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);

  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [editOrderStatus, setEditOrderStatus] =
    useState<ApiOrderStatus>("processing");
  const [editCarrier, setEditCarrier] = useState("JNE Express");
  const [editTracking, setEditTracking] = useState("");
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);

  const [productFilter, setProductFilter] = useState<ProductFilter>("all");
  const [productSearch, setProductSearch] = useState("");
  const [productActionId, setProductActionId] = useState<string | null>(null);

  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [prodName, setProdName] = useState("");
  const [prodDesc, setProdDesc] = useState("");
  const [prodPrice, setProdPrice] = useState("");
  const [prodStock, setProdStock] = useState("25");
  const [prodSku, setProdSku] = useState("");
  const [prodCategoryId, setProdCategoryId] = useState("");
  const [prodCondition, setProdCondition] = useState<
    "brand_new" | "like_new" | "good" | "fair"
  >("brand_new");
  const [prodStatus, setProdStatus] = useState<
    "active" | "draft" | "archived" | "out_of_stock"
  >("active");
  const [prodImagesText, setProdImagesText] = useState("");
  const [prodSaving, setProdSaving] = useState(false);
  const [prodAiDrafting, setProdAiDrafting] = useState(false);
  const [prodFormError, setProdFormError] = useState("");

  const [shopNameInput, setShopNameInput] = useState("");
  const [shopSlugInput, setShopSlugInput] = useState("");
  const [shopDescInput, setShopDescInput] = useState("");
  const [shopLogoInput, setShopLogoInput] = useState("");
  const [shopBannerInput, setShopBannerInput] = useState("");
  const [shopSaving, setShopSaving] = useState(false);
  const [shopFormError, setShopFormError] = useState("");

  const hasMerchantRole = Boolean(user?.roles.includes("merchant"));
  const hasCreatorRole = Boolean(user?.roles.includes("creator"));
  const token = readStorage(STORAGE_KEYS.token);
  const claims = token
    ? decodeJwt<{ role?: string; roles?: string[] }>(token)
    : null;
  const hasAdminRole =
    claims?.role === "admin" ||
    (Array.isArray(claims?.roles) && claims.roles.includes("ADMIN"));
  const isMerchantActive =
    status === "authenticated" && activeRole === "merchant";

  const navigateSection = useCallback(
    (next: MerchantSection) => {
      setSection(next);
      setDrawerOpen(false);
      router.replace(`/merchant?tab=${next}`, { scroll: false });
    },
    [router],
  );

  const triggerReload = useCallback(() => {
    setLoading(true);
    setError("");
    setReloadNonce((n) => n + 1);
  }, []);

  const refreshDashboardNow = useCallback(async () => {
    try {
      const payload = await fetchMerchantDashboard();
      setData(payload);
      setError("");
      if (payload.shop) {
        setShopNameInput(payload.shop.shopName);
        setShopSlugInput(payload.shop.slug);
        setShopDescInput(payload.shop.description ?? "");
        setShopLogoInput(payload.shop.logoUrl ?? "");
        setShopBannerInput(payload.shop.bannerUrl ?? "");
      }
    } catch {
      triggerReload();
    }
  }, [triggerReload]);

  useEffect(() => {
    if (!isMerchantActive) return;
    let cancelled = false;
    (async () => {
      try {
        const payload = await fetchMerchantDashboard();
        if (cancelled) return;
        setData(payload);
        setError("");
        if (payload.shop) {
          setShopNameInput(payload.shop.shopName);
          setShopSlugInput(payload.shop.slug);
          setShopDescInput(payload.shop.description ?? "");
          setShopLogoInput(payload.shop.logoUrl ?? "");
          setShopBannerInput(payload.shop.bannerUrl ?? "");
        }
      } catch (caught) {
        if (cancelled) return;
        setError(
          caught instanceof Error
            ? caught.message
            : "Gagal memuat data Merchant Panel.",
        );
        setData(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isMerchantActive, reloadNonce]);

  const orderStatusCounts = useMemo(() => {
    const list = data?.recentOrders ?? [];
    const counts: Record<OrderFilter, number> = {
      all: list.length,
      pending_payment: 0,
      paid: 0,
      processing: 0,
      shipped: 0,
      delivered: 0,
      completed: 0,
      disputed: 0,
      cancelled: 0,
    };
    for (const o of list) {
      if (o.status in counts) {
        counts[o.status as OrderFilter] += 1;
      }
    }
    return counts;
  }, [data]);

  const filteredOrders = useMemo(() => {
    const list = data?.recentOrders ?? [];
    const q = orderSearch.trim().toLowerCase();
    return list.filter((order) => {
      if (orderFilter !== "all" && order.status !== orderFilter) return false;
      if (!q) return true;
      return (
        order.orderNumber.toLowerCase().includes(q) ||
        order.buyerName.toLowerCase().includes(q) ||
        order.buyerUsername.toLowerCase().includes(q) ||
        order.firstItemTitle.toLowerCase().includes(q)
      );
    });
  }, [data, orderFilter, orderSearch]);

  const filteredProducts = useMemo(() => {
    const list = data?.products ?? [];
    const q = productSearch.trim().toLowerCase();
    return list.filter((product) => {
      if (productFilter === "out_of_stock") {
        const isZero =
          product.status === "out_of_stock" ||
          (product.status === "active" &&
            product.totalStock !== null &&
            product.totalStock <= 0);
        if (!isZero) return false;
      } else if (productFilter !== "all" && product.status !== productFilter) {
        return false;
      }
      if (!q) return true;
      return (
        product.title.toLowerCase().includes(q) ||
        product.categoryName.toLowerCase().includes(q) ||
        (product.primarySku ?? "").toLowerCase().includes(q)
      );
    });
  }, [data, productFilter, productSearch]);

  const parsedProductImages = useMemo(() => {
    return prodImagesText
      .split(/\n|,/)
      .map((item) => item.trim())
      .filter((item) => /^https?:\/\//i.test(item))
      .slice(0, 6);
  }, [prodImagesText]);

  const actionableOrderIds = useMemo(() => {
    return filteredOrders
      .filter((o) => (NEXT_STATUS_BY_CURRENT[o.status] ?? []).length > 0)
      .map((o) => o.id);
  }, [filteredOrders]);

  const openAddProductView = useCallback(() => {
    setEditingProductId(null);
    setProdName("");
    setProdDesc("");
    setProdPrice("");
    setProdStock("25");
    setProdSku("");
    setProdCategoryId("");
    setProdCondition("brand_new");
    setProdStatus("active");
    setProdImagesText("");
    setProdFormError("");
    navigateSection("add-product");
  }, [navigateSection]);

  const openEditProductView = useCallback(
    (product: MerchantDashboardProductDto) => {
      setEditingProductId(product.id);
      setProdName(product.title);
      setProdDesc(product.description);
      setProdPrice(String(product.basePrice));
      setProdStock(
        product.totalStock !== null ? String(product.totalStock) : "0",
      );
      setProdSku(product.primarySku ?? "");
      setProdCategoryId(product.categoryId ? String(product.categoryId) : "");
      setProdCondition(product.condition ?? "brand_new");
      setProdStatus(product.status);
      setProdImagesText((product.images ?? []).join("\n"));
      setProdFormError("");
      navigateSection("add-product");
    },
    [navigateSection],
  );

  const openOrderEditor = (order: MerchantDashboardOrderDto) => {
    if (expandedOrderId === order.id) {
      setExpandedOrderId(null);
      return;
    }
    const allowed = NEXT_STATUS_BY_CURRENT[order.status] ?? [];
    setExpandedOrderId(order.id);
    setEditOrderStatus(allowed[0] ?? order.status);
    setEditCarrier(order.shippingCarrier || "JNE Express");
    setEditTracking(order.trackingNumber || "");
  };

  const handleSingleOrderUpdate = async (order: MerchantDashboardOrderDto) => {
    if (editOrderStatus === "shipped" && !editTracking.trim()) {
      setBanner({
        tone: "error",
        text: "Masukkan nomor resi pengiriman sebelum menandai pesanan sebagai Dikirim.",
      });
      return;
    }
    setUpdatingOrderId(order.id);
    setBanner(null);
    try {
      await updateOrderStatus(order.id, {
        status: editOrderStatus,
        ...(editOrderStatus === "shipped"
          ? {
              shippingCarrier: editCarrier.trim() || "JNE Express",
              trackingNumber: editTracking.trim(),
            }
          : {}),
      });
      setExpandedOrderId(null);
      setSelectedOrderIds((prev) => prev.filter((id) => id !== order.id));
      await refreshDashboardNow();
      setBanner({
        tone: "success",
        text: `Status pesanan ${order.orderNumber} diperbarui menjadi ${orderStatusLabel(editOrderStatus)}.`,
      });
    } catch (caught) {
      setBanner({
        tone: "error",
        text:
          caught instanceof Error
            ? caught.message
            : "Gagal memperbarui status pesanan.",
      });
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleBulkOrderUpdate = async () => {
    if (selectedOrderIds.length === 0) return;
    if (bulkStatus === "shipped" && !bulkTracking.trim()) {
      setBanner({
        tone: "error",
        text: "Isi nomor resi batch untuk memperbarui massal ke status Dikirim.",
      });
      return;
    }
    setBulkBusy(true);
    setBanner(null);
    try {
      const res = await bulkUpdateOrderStatus({
        orderIds: selectedOrderIds,
        status: bulkStatus,
        ...(bulkStatus === "shipped"
          ? {
              shippingCarrier: bulkCarrier.trim() || "JNE Express",
              trackingNumber: bulkTracking.trim(),
            }
          : {}),
      });
      setSelectedOrderIds([]);
      setBulkTracking("");
      await refreshDashboardNow();
      if (res.failedCount > 0 && res.updatedCount === 0) {
        const firstErr =
          res.results.find((r) => !r.ok)?.error ||
          "Transisi status tidak valid untuk pesanan terpilih.";
        setBanner({ tone: "error", text: firstErr });
      } else if (res.failedCount > 0) {
        setBanner({
          tone: "success",
          text: `${res.updatedCount} pesanan diperbarui ke ${orderStatusLabel(bulkStatus)}, ${res.failedCount} dilewati karena transisi status tidak sesuai.`,
        });
      } else {
        setBanner({
          tone: "success",
          text: `${res.updatedCount} pesanan berhasil diperbarui ke ${orderStatusLabel(bulkStatus)}.`,
        });
      }
    } catch (caught) {
      setBanner({
        tone: "error",
        text:
          caught instanceof Error
            ? caught.message
            : "Gagal memperbarui status pesanan secara massal.",
      });
    } finally {
      setBulkBusy(false);
    }
  };

  const handleToggleOrderSelect = (orderId: string) => {
    setSelectedOrderIds((prev) =>
      prev.includes(orderId)
        ? prev.filter((id) => id !== orderId)
        : [...prev, orderId],
    );
  };

  const handleToggleSelectAllOrders = () => {
    const allSelected =
      actionableOrderIds.length > 0 &&
      actionableOrderIds.every((id) => selectedOrderIds.includes(id));
    if (allSelected) {
      setSelectedOrderIds([]);
    } else {
      setSelectedOrderIds(actionableOrderIds);
    }
  };

  const handleAiDraftProduct = async () => {
    if (!prodName.trim()) {
      setProdFormError(
        "Isi nama produk terlebih dahulu agar AI dapat menyusun deskripsi.",
      );
      return;
    }
    setProdAiDrafting(true);
    setProdFormError("");
    try {
      const res = await aiBotSellerAssist({
        mode: "product_description",
        productTitle: prodName.trim(),
        targetPrice: Number(prodPrice) > 0 ? Number(prodPrice) : undefined,
        prompt: `Buatkan deskripsi produk yang menarik, singkat, dan persuasif dalam Bahasa Indonesia untuk produk "${prodName.trim()}". Sertakan keunggulan utama dan tips perawatan.`,
      });
      if (res.draft?.trim()) {
        setProdDesc(res.draft.trim());
      }
    } catch (caught) {
      setProdFormError(
        caught instanceof Error
          ? caught.message
          : "Asisten AI sedang tidak tersedia.",
      );
    } finally {
      setProdAiDrafting(false);
    }
  };

  const handleSaveProduct = async (e: FormEvent) => {
    e.preventDefault();
    setProdFormError("");
    const priceNum = Number(prodPrice);
    const stockNum = Number(prodStock);
    if (prodName.trim().length < 2) {
      setProdFormError("Nama produk minimal 2 karakter.");
      return;
    }
    if (!Number.isFinite(priceNum) || priceNum <= 0) {
      setProdFormError("Harga produk harus lebih besar dari 0.");
      return;
    }
    if (!Number.isInteger(stockNum) || stockNum < 0) {
      setProdFormError("Stok harus berupa angka bulat minimal 0.");
      return;
    }
    if (prodDesc.trim().length < 5) {
      setProdFormError("Deskripsi produk minimal 5 karakter.");
      return;
    }

    setProdSaving(true);
    setBanner(null);
    try {
      const payload = {
        name: prodName.trim(),
        description: prodDesc.trim(),
        basePrice: priceNum,
        categoryId: prodCategoryId ? Number(prodCategoryId) : null,
        status: prodStatus,
        condition: prodCondition,
        stock: stockNum,
        sku: prodSku.trim() || undefined,
        images: parsedProductImages,
      };
      if (editingProductId) {
        await updateMerchantProduct(editingProductId, payload);
      } else {
        await createMerchantProduct(payload);
      }
      await refreshDashboardNow();
      setBanner({
        tone: "success",
        text: editingProductId
          ? `Produk "${payload.name}" berhasil diperbarui.`
          : `Produk "${payload.name}" berhasil ditambahkan ke katalog toko.`,
      });
      setEditingProductId(null);
      navigateSection("products");
    } catch (caught) {
      setProdFormError(
        caught instanceof Error ? caught.message : "Gagal menyimpan produk.",
      );
    } finally {
      setProdSaving(false);
    }
  };

  const handleQuickProductStatus = async (
    product: MerchantDashboardProductDto,
    nextStatus: "active" | "draft" | "archived",
  ) => {
    setProductActionId(product.id);
    setBanner(null);
    try {
      if (nextStatus === "archived") {
        await archiveMerchantProduct(product.id);
      } else {
        await updateMerchantProduct(product.id, { status: nextStatus });
      }
      await refreshDashboardNow();
      setBanner({
        tone: "success",
        text: `Status "${product.title}" diubah menjadi ${productStatusLabel(nextStatus)}.`,
      });
    } catch (caught) {
      setBanner({
        tone: "error",
        text:
          caught instanceof Error
            ? caught.message
            : "Gagal mengubah status produk.",
      });
    } finally {
      setProductActionId(null);
    }
  };

  const handleSaveShopSettings = async (e: FormEvent) => {
    e.preventDefault();
    setShopFormError("");
    const cleanedSlug = finalizeSlug(shopSlugInput);
    if (shopNameInput.trim().length < 2) {
      setShopFormError("Nama toko minimal 2 karakter.");
      return;
    }
    if (cleanedSlug.length < 2) {
      setShopFormError(
        "Slug toko minimal 2 karakter (huruf kecil, angka, tanda hubung).",
      );
      return;
    }

    setShopSaving(true);
    setBanner(null);
    try {
      await updateMerchantShop({
        shopName: shopNameInput.trim(),
        slug: cleanedSlug,
        description: shopDescInput.trim() || null,
        logoUrl: shopLogoInput.trim() || null,
        bannerUrl: shopBannerInput.trim() || null,
      });
      await refreshDashboardNow();
      setBanner({
        tone: "success",
        text: "Pengaturan profil toko berhasil disimpan.",
      });
    } catch (caught) {
      setShopFormError(
        caught instanceof Error
          ? caught.message
          : "Gagal menyimpan pengaturan toko.",
      );
    } finally {
      setShopSaving(false);
    }
  };

  if (status === "loading") {
    return (
      <div className="mp-gate-shell">
        <div className="mp-gate-card">
          <h1>Memuat Seller Center...</h1>
          <p>Menyiapkan data pesanan, inventaris, dan analitik toko Anda.</p>
        </div>
      </div>
    );
  }

  if (status !== "authenticated" || !user) {
    return (
      <div className="mp-gate-shell">
        <div className="mp-gate-card">
          <h1>Masuk ke Seller Center</h1>
          <p>
            Masuk dengan akun Merchant untuk mengelola pesanan, memperbarui
            status pengiriman, mengatur katalog produk, dan memantau pendapatan.
          </p>
          <div className="mp-gate-actions">
            <Link href="/login?next=/merchant" className="mp-btn-primary">
              Masuk ke Akun
            </Link>
            <Link href="/feed" className="mp-btn-outline">
              Kembali ke SocMark
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!hasMerchantRole) {
    return (
      <div className="mp-gate-shell">
        <div className="mp-gate-card">
          <h1>Buka Toko di SocMark</h1>
          <p>
            Akun Anda belum memiliki akses Merchant. Ajukan verifikasi KYC
            Merchant untuk membuka Seller Center, menambahkan produk, dan
            menautkan katalog di feed.
          </p>
          <div className="mp-gate-actions">
            <Link href="/onboarding?tab=merchant" className="mp-btn-primary">
              Ajukan KYC Merchant
            </Link>
            <Link href="/feed" className="mp-btn-outline">
              Kembali ke SocMark
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!isMerchantActive) {
    return (
      <div className="mp-gate-shell">
        <div className="mp-gate-card">
          <h1>Beralih ke Mode Merchant</h1>
          <p>
            Akun Anda terdaftar sebagai Merchant, namun sesi aktif saat ini
            berada pada mode lain. Aktifkan mode Merchant untuk membuka Seller
            Center.
          </p>
          <div className="mp-gate-actions">
            <button
              type="button"
              className="mp-btn-primary"
              disabled={isSwitchingRole}
              onClick={() => void switchRole("merchant")}
            >
              {isSwitchingRole ? "Mengaktifkan..." : "Beralih ke Merchant Panel"}
            </button>
            <Link href="/feed" className="mp-btn-outline">
              Kembali ke SocMark
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const shop = data?.shop ?? null;
  const stats = data?.stats ?? null;
  const revenueTrend = data?.revenueTrend ?? [];
  const sevenDayRevenue = revenueTrend.reduce((acc, pt) => acc + pt.revenue, 0);
  const sevenDayOrders = revenueTrend.reduce((acc, pt) => acc + pt.orders, 0);
  const completionRate =
    stats && stats.totalOrders > 0
      ? Math.round((stats.completedCount / stats.totalOrders) * 100)
      : 0;
  const activeRatio =
    stats && stats.totalProducts > 0
      ? Math.round((stats.activeProducts / stats.totalProducts) * 100)
      : 0;

  const pipelineRows: Array<{
    key: OrderFilter;
    label: string;
    count: number;
    color: string;
    segClass: string;
  }> = stats
    ? [
        {
          key: "paid",
          label: "Dibayar (Perlu Proses)",
          count: orderStatusCounts.paid,
          color: "#007a87",
          segClass: "paid",
        },
        {
          key: "processing",
          label: "Sedang Diproses",
          count: orderStatusCounts.processing,
          color: "#f59e0b",
          segClass: "processing",
        },
        {
          key: "shipped",
          label: "Dalam Pengiriman",
          count: orderStatusCounts.shipped,
          color: "#0ea5e9",
          segClass: "shipped",
        },
        {
          key: "completed",
          label: "Selesai & Cair",
          count: orderStatusCounts.completed,
          color: "#10b981",
          segClass: "completed",
        },
        {
          key: "disputed",
          label: "Sengketa",
          count: orderStatusCounts.disputed,
          color: "#e11d48",
          segClass: "disputed",
        },
        {
          key: "cancelled",
          label: "Dibatalkan",
          count: orderStatusCounts.cancelled,
          color: "#94a3b8",
          segClass: "cancelled",
        },
      ]
    : [];

  const pipelineTotal = Math.max(
    1,
    pipelineRows.reduce((acc, r) => acc + r.count, 0),
  );

  const storefrontPath = shop?.slug
    ? `/products?shop=${encodeURIComponent(shop.slug)}`
    : "/products";

  const renderNavContent = (isDrawer = false) => (
    <>
      <div className="mp-brand-bar">
        <Link href="/feed" className="mp-brand-link">
          <span className="mp-brand-mark" aria-hidden="true">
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
            className="mp-drawer-close"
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
          <span className="mp-brand-tag">Seller</span>
        )}
      </div>

      <div className="mp-store-card">
        <div className="mp-store-top">
          {shop?.logoUrl ? (
            <img
              src={optimizeImageUrl(shop.logoUrl)}
              alt={shop.shopName}
              className="mp-store-avatar"
            />
          ) : (
            <span className="mp-store-avatar" aria-hidden="true">
              {(shop?.shopName || user.displayName || "S")
                .charAt(0)
                .toUpperCase()}
            </span>
          )}
          <div className="mp-store-meta">
            <span className="mp-store-name">
              {shop?.shopName || "Seller Center"}
            </span>
            <span className="mp-store-slug">
              <span className="mp-live-dot" aria-hidden="true" />
              <span>@{shop?.slug || user.username}</span>
            </span>
          </div>
        </div>
        <Link href={storefrontPath} className="mp-visit-store-btn">
          <span>Kunjungi Toko</span>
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

      <nav className="mp-nav-sections" aria-label="Menu Merchant">
        <div className="mp-nav-group">
          <span className="mp-nav-label">Utama</span>
          <button
            type="button"
            className={`mp-nav-item ${section === "dashboard" ? "active" : ""}`}
            onClick={() => navigateSection("dashboard")}
          >
            <span className="mp-nav-left">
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
              <span>Dashboard</span>
            </span>
          </button>
        </div>

        <div className="mp-nav-group">
          <span className="mp-nav-label">Operasional</span>
          <button
            type="button"
            className={`mp-nav-item ${section === "orders" ? "active" : ""}`}
            onClick={() => navigateSection("orders")}
          >
            <span className="mp-nav-left">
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
                <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
                <path d="m3.3 7 8.7 5 8.7-5M12 22V12" />
              </svg>
              <span>Pesanan</span>
            </span>
            {stats && (
              <span
                className={`mp-nav-count ${stats.pendingShipmentCount > 0 ? "alert" : ""}`}
              >
                {stats.pendingShipmentCount > 0
                  ? stats.pendingShipmentCount
                  : stats.totalOrders}
              </span>
            )}
          </button>

          <button
            type="button"
            className={`mp-nav-item ${section === "products" ? "active" : ""}`}
            onClick={() => navigateSection("products")}
          >
            <span className="mp-nav-left">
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
              <span>Semua Produk</span>
            </span>
            {stats && <span className="mp-nav-count">{stats.totalProducts}</span>}
          </button>

          <button
            type="button"
            className={`mp-nav-item ${section === "add-product" ? "active" : ""}`}
            onClick={openAddProductView}
          >
            <span className="mp-nav-left">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="9" />
                <path d="M12 8v8M8 12h8" />
              </svg>
              <span>Tambah Produk</span>
            </span>
          </button>
        </div>

        <div className="mp-nav-group">
          <span className="mp-nav-label">Toko</span>
          <button
            type="button"
            className={`mp-nav-item ${section === "social" ? "active" : ""}`}
            onClick={() => navigateSection("social")}
          >
            <span className="mp-nav-left">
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
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              </svg>
              <span>Konten &amp; Chat</span>
            </span>
            {data && (
              <span className="mp-nav-count">{data.recentChats.length}</span>
            )}
          </button>

          <button
            type="button"
            className={`mp-nav-item ${section === "settings" ? "active" : ""}`}
            onClick={() => navigateSection("settings")}
          >
            <span className="mp-nav-left">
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
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
              </svg>
              <span>Pengaturan Toko</span>
            </span>
          </button>
        </div>
      </nav>

      <div className="mp-rail-footer">
        {hasAdminRole && (
          <Link href="/admin" className="mp-rail-link">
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
        {hasCreatorRole && (
          <Link href="/creator" className="mp-rail-link">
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
        )}
        <Link href="/feed" className="mp-rail-link">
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
    <div className="mp-app">
      <aside className="mp-rail" aria-label="Navigasi Seller Center">
        {renderNavContent()}
      </aside>

      {drawerOpen && (
        <>
          <div
            className="mp-drawer-backdrop"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="mp-drawer" aria-label="Menu Mobile Seller Center">
            {renderNavContent(true)}
          </aside>
        </>
      )}

      <div className="mp-main-col">
        <header className="mp-topbar">
          <div className="mp-topbar-left">
            <button
              type="button"
              className="mp-menu-btn"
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
            <span className="mp-mobile-brand-title">
              {shop?.shopName || "Seller Center"}
            </span>
            <form
              className="mp-global-search"
              onSubmit={(e) => {
                e.preventDefault();
                const term = quickQuery.trim();
                if (!term) return;
                if (section === "orders") {
                  setOrderSearch(term);
                } else {
                  setProductSearch(term);
                  navigateSection("products");
                }
              }}
            >
              <span className="mp-global-search-icon" aria-hidden="true">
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
                className="mp-global-search-input"
                placeholder={`Cari produk atau pesanan di ${shop?.shopName || "toko"}...`}
                aria-label="Pencarian cepat Seller Center"
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
              />
            </form>
          </div>

          <div className="mp-topbar-right">
            <button
              type="button"
              className="mp-icon-pill"
              aria-label="Pesanan perlu diproses"
              title="Pesanan perlu diproses"
              onClick={() => {
                setOrderFilter("paid");
                navigateSection("orders");
              }}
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
              {stats && stats.pendingShipmentCount > 0 && (
                <span className="mp-bell-badge">
                  {stats.pendingShipmentCount}
                </span>
              )}
            </button>

            <button
              type="button"
              className="mp-icon-pill"
              onClick={triggerReload}
              disabled={loading}
              aria-label="Muat ulang data"
              title="Muat ulang data"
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
              className="mp-btn-primary"
              onClick={openAddProductView}
            >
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
              <span className="mp-cta-full">Tambah Produk</span>
              <span className="mp-cta-short">Produk</span>
            </button>
          </div>
        </header>

        <nav className="mp-mobile-tabs" aria-label="Tab cepat mobile">
          <button
            type="button"
            className={`mp-mobile-tab ${section === "dashboard" ? "active" : ""}`}
            onClick={() => navigateSection("dashboard")}
          >
            Dashboard
          </button>
          <button
            type="button"
            className={`mp-mobile-tab ${section === "orders" ? "active" : ""}`}
            onClick={() => navigateSection("orders")}
          >
            Pesanan
          </button>
          <button
            type="button"
            className={`mp-mobile-tab ${section === "products" ? "active" : ""}`}
            onClick={() => navigateSection("products")}
          >
            Produk
          </button>
          <button
            type="button"
            className={`mp-mobile-tab ${section === "add-product" ? "active" : ""}`}
            onClick={openAddProductView}
          >
            Tambah
          </button>
          <button
            type="button"
            className={`mp-mobile-tab ${section === "social" ? "active" : ""}`}
            onClick={() => navigateSection("social")}
          >
            Sosial
          </button>
          <button
            type="button"
            className={`mp-mobile-tab ${section === "settings" ? "active" : ""}`}
            onClick={() => navigateSection("settings")}
          >
            Toko
          </button>
        </nav>

        <main className="mp-canvas">
          {banner && (
            <div className={`mp-status-banner ${banner.tone}`} role="status">
              <span>{banner.text}</span>
              <button
                type="button"
                className="mp-banner-close"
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

          {error && (
            <div className="mp-status-banner error" role="alert">
              <span>{error}</span>
              <button
                type="button"
                className="mp-btn-outline"
                onClick={triggerReload}
              >
                Coba Lagi
              </button>
            </div>
          )}

          {loading && !data && (
            <div className="mp-card">
              <p className="mp-empty">Memuat data toko Anda...</p>
            </div>
          )}

          {!loading && data && !shop && (
            <div className="mp-card">
              <div className="mp-empty">
                <h2 className="mp-card-title">Profil Toko Belum Tersedia</h2>
                <p>
                  Lengkapi verifikasi KYC Merchant agar toko Anda aktif di
                  marketplace.
                </p>
                <Link
                  href="/onboarding?tab=merchant"
                  className="mp-btn-primary"
                >
                  Buka Onboarding Merchant
                </Link>
              </div>
            </div>
          )}

          {data && shop && stats && section === "dashboard" && (
            <>
              <div className="mp-page-head">
                <div className="mp-page-copy">
                  <h1 className="mp-page-title">
                    Selamat datang, {shop.shopName}
                  </h1>
                  <p className="mp-page-sub">
                    Ringkasan penjualan, pesanan masuk, dan performa inventaris
                    toko Anda.
                  </p>
                </div>
                <div className="mp-actions-row">
                  <div className="mp-store-link-pill">
                    <Link href={storefrontPath} className="mp-store-link-text">
                      /products?shop={shop.slug}
                    </Link>
                    <button
                      type="button"
                      className="mp-copy-btn"
                      onClick={() => {
                        if (typeof navigator !== "undefined" && navigator.clipboard) {
                          void navigator.clipboard.writeText(
                            `${window.location.origin}${storefrontPath}`,
                          );
                        }
                        setCopiedSlug(true);
                        window.setTimeout(() => setCopiedSlug(false), 1800);
                      }}
                    >
                      {copiedSlug ? "Tersalin" : "Salin Link"}
                    </button>
                  </div>
                </div>
              </div>

              <section className="mp-kpi-grid" aria-label="Ringkasan KPI toko">
                <article className="mp-kpi-card">
                  <div className="mp-kpi-body">
                    <span className="mp-kpi-label">Total Penjualan Cair</span>
                    <strong className="mp-kpi-value">
                      {formatMoney(stats.totalRevenue)}
                    </strong>
                    <div className="mp-kpi-meta">
                      <span className="mp-kpi-delta positive">
                        {completionRate}% selesai
                      </span>
                      <span className="mp-kpi-sub">
                        Escrow {formatMoney(stats.escrowHeldAmount)}
                      </span>
                    </div>
                  </div>
                  <span className="mp-kpi-medallion" aria-hidden="true">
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

                <article className="mp-kpi-card">
                  <div className="mp-kpi-body">
                    <span className="mp-kpi-label">Pesanan Perlu Proses</span>
                    <strong className="mp-kpi-value">
                      {stats.pendingShipmentCount}
                    </strong>
                    <div className="mp-kpi-meta">
                      <span
                        className={`mp-kpi-delta ${stats.pendingShipmentCount > 0 ? "warn" : ""}`}
                      >
                        {stats.totalOrders} total
                      </span>
                      <span className="mp-kpi-sub">
                        {stats.shippedCount} dikirim
                      </span>
                    </div>
                  </div>
                  <span className="mp-kpi-medallion" aria-hidden="true">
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
                      <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
                      <path d="m3.3 7 8.7 5 8.7-5M12 22V12" />
                    </svg>
                  </span>
                </article>

                <article className="mp-kpi-card">
                  <div className="mp-kpi-body">
                    <span className="mp-kpi-label">Produk Aktif</span>
                    <strong className="mp-kpi-value">
                      {stats.activeProducts}
                    </strong>
                    <div className="mp-kpi-meta">
                      <span className="mp-kpi-delta">{activeRatio}% aktif</span>
                      <span className="mp-kpi-sub">
                        {stats.lowStockCount} stok menipis
                      </span>
                    </div>
                  </div>
                  <span className="mp-kpi-medallion" aria-hidden="true">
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
                      <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
                      <line x1="3" y1="6" x2="21" y2="6" />
                      <path d="M16 10a4 4 0 0 1-8 0" />
                    </svg>
                  </span>
                </article>

                <article className="mp-kpi-card">
                  <div className="mp-kpi-body">
                    <span className="mp-kpi-label">Rating &amp; Feed</span>
                    <strong className="mp-kpi-value">
                      {shop.ratingAvg.toFixed(1)}
                    </strong>
                    <div className="mp-kpi-meta">
                      <span className="mp-kpi-delta positive">
                        {stats.tagClicks} klik pin
                      </span>
                      <span className="mp-kpi-sub">
                        {shop.reviewCount} ulasan
                      </span>
                    </div>
                  </div>
                  <span className="mp-kpi-medallion" aria-hidden="true">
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
                      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                    </svg>
                  </span>
                </article>
              </section>

              <section
                className="mp-analytics-grid"
                aria-label="Analitik penjualan dan status pesanan"
              >
                <article className="mp-card">
                  <div className="mp-card-head">
                    <div>
                      <h2 className="mp-card-title">Tren Pendapatan</h2>
                      <div className="mp-chart-headline">
                        <strong className="mp-chart-total">
                          {formatMoney(sevenDayRevenue)}
                        </strong>
                        <span className="mp-card-caption">
                          {sevenDayOrders} pesanan aktif
                        </span>
                      </div>
                    </div>
                    <span className="mp-period-tag">7 hari terakhir</span>
                  </div>
                  <RevenueAreaChart series={revenueTrend} />
                </article>

                <article className="mp-card">
                  <div className="mp-card-head">
                    <div>
                      <h2 className="mp-card-title">Pemenuhan Pesanan</h2>
                      <p className="mp-card-caption">
                        Klik status untuk langsung memfilter daftar
                      </p>
                    </div>
                    <button
                      type="button"
                      className="mp-card-link"
                      onClick={() => {
                        setOrderFilter("all");
                        navigateSection("orders");
                      }}
                    >
                      Lihat semua
                    </button>
                  </div>

                  <div className="mp-stacked-bar" aria-hidden="true">
                    {pipelineRows.map((row) =>
                      row.count > 0 ? (
                        <div
                          key={row.key}
                          className={`mp-stacked-seg ${row.segClass}`}
                          style={{
                            width: `${(row.count / pipelineTotal) * 100}%`,
                          }}
                        />
                      ) : null,
                    )}
                  </div>

                  <div className="mp-pipeline-list">
                    {pipelineRows.map((row) => (
                      <button
                        key={row.key}
                        type="button"
                        className="mp-pipe-row"
                        onClick={() => {
                          setOrderFilter(row.key);
                          navigateSection("orders");
                        }}
                      >
                        <span className="mp-pipe-left">
                          <span
                            className="mp-pipe-dot"
                            style={{ backgroundColor: row.color }}
                            aria-hidden="true"
                          />
                          <span>{row.label}</span>
                        </span>
                        <span className="mp-pipe-right">
                          <strong>{row.count}</strong>
                          <span className="mp-pipe-pct">
                            {Math.round((row.count / pipelineTotal) * 100)}%
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                </article>
              </section>

              <div className="mp-overview-grid">
                <section className="mp-card flush" aria-label="Pesanan terbaru">
                  <div className="mp-card-head padded">
                    <div>
                      <h2 className="mp-card-title">Pesanan Terbaru</h2>
                      <p className="mp-card-caption">
                        Pesanan masuk yang perlu dipantau dan ditindaklanjuti
                      </p>
                    </div>
                    <button
                      type="button"
                      className="mp-card-link"
                      onClick={() => navigateSection("orders")}
                    >
                      Semua ({data.recentOrders.length})
                    </button>
                  </div>

                  {data.recentOrders.length === 0 ? (
                    <div className="mp-empty">
                      Belum ada pesanan masuk untuk toko ini.
                    </div>
                  ) : (
                    <div className="mp-table-scroll">
                      <table className="mp-table">
                        <thead>
                          <tr>
                            <th>Pesanan</th>
                            <th>Status</th>
                            <th className="num">Payout</th>
                            <th className="num">Aksi</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.recentOrders.slice(0, 6).map((order) => {
                            const canUpdate =
                              (NEXT_STATUS_BY_CURRENT[order.status] ?? [])
                                .length > 0;
                            return (
                              <tr key={order.id}>
                                <td className="mp-cell-primary">
                                  <div className="mp-item-cell">
                                    <SafeThumb
                                      src={order.firstItemImage}
                                      alt={order.firstItemTitle}
                                      className="mp-thumb"
                                    />
                                    <div className="mp-item-copy">
                                      <span
                                        className="mp-item-title"
                                        title={order.firstItemTitle}
                                      >
                                        {order.orderNumber} ·{" "}
                                        {order.firstItemTitle}
                                      </span>
                                      <span className="mp-item-sub">
                                        @{order.buyerUsername} ·{" "}
                                        {order.itemCount} item ·{" "}
                                        {formatTimeAgo(order.createdAt)}
                                      </span>
                                    </div>
                                  </div>
                                </td>
                                <td data-label="Status">
                                  <span className={`mp-badge ${order.status}`}>
                                    {orderStatusLabel(order.status)}
                                  </span>
                                </td>
                                <td className="num" data-label="Payout">
                                  <span className="mp-money emerald">
                                    {formatMoney(order.netSellerPayout)}
                                  </span>
                                </td>
                                <td className="mp-cell-actions">
                                  <div className="mp-row-actions">
                                    {canUpdate ? (
                                      <button
                                        type="button"
                                        className="mp-act-btn solid"
                                        onClick={() => {
                                          setOrderFilter("all");
                                          navigateSection("orders");
                                          openOrderEditor(order);
                                        }}
                                      >
                                        Proses
                                      </button>
                                    ) : (
                                      <Link
                                        href={`/chat?recipientId=${encodeURIComponent(order.buyerId)}`}
                                        className="mp-act-btn"
                                      >
                                        Chat
                                      </Link>
                                    )}
                                    <Link
                                      href={`/orders/${encodeURIComponent(order.id)}`}
                                      className="mp-act-btn"
                                    >
                                      Detail
                                    </Link>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                <div className="mp-stack">
                  <section
                    className="mp-card"
                    aria-label="Peringatan stok menipis"
                  >
                    <div className="mp-card-head">
                      <div>
                        <h2 className="mp-card-title">Stok Menipis</h2>
                        <p className="mp-card-caption">
                          Varian aktif dengan sisa 5 unit atau kurang
                        </p>
                      </div>
                      <span
                        className={`mp-badge ${data.lowStockVariants.length > 0 ? "out_of_stock" : "active"}`}
                      >
                        {data.lowStockVariants.length} item
                      </span>
                    </div>

                    {data.lowStockVariants.length === 0 ? (
                      <p className="mp-card-caption">
                        Semua varian produk berada pada level stok aman.
                      </p>
                    ) : (
                      <div className="mp-compact-list">
                        {data.lowStockVariants.slice(0, 5).map((v) => (
                          <div key={v.variantId} className="mp-compact-row">
                            <div className="mp-item-cell">
                              <SafeThumb
                                src={v.thumbnail}
                                alt={v.productTitle}
                                className="mp-thumb"
                              />
                              <div className="mp-item-copy">
                                <span
                                  className="mp-item-title"
                                  title={v.productTitle}
                                >
                                  {v.productTitle}
                                </span>
                                <span className="mp-item-sub">
                                  {v.variantName}
                                  {v.sku ? ` · ${v.sku}` : ""}
                                </span>
                              </div>
                            </div>
                            <span className="mp-stock-pill low">
                              Sisa {v.stock}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  <section className="mp-card" aria-label="Etalase terbaru">
                    <div className="mp-card-head">
                      <div>
                        <h2 className="mp-card-title">Etalase Terbaru</h2>
                        <p className="mp-card-caption">
                          Akses cepat edit harga &amp; stok
                        </p>
                      </div>
                      <button
                        type="button"
                        className="mp-card-link"
                        onClick={() => navigateSection("products")}
                      >
                        Semua produk
                      </button>
                    </div>

                    {data.products.length === 0 ? (
                      <p className="mp-card-caption">
                        Belum ada produk di etalase Anda.
                      </p>
                    ) : (
                      <div className="mp-compact-list">
                        {data.products.slice(0, 4).map((product) => (
                          <div key={product.id} className="mp-compact-row">
                            <div className="mp-item-cell">
                              <SafeThumb
                                src={product.thumbnail}
                                alt={product.title}
                                className="mp-thumb"
                              />
                              <div className="mp-item-copy">
                                <span
                                  className="mp-item-title"
                                  title={product.title}
                                >
                                  {product.title}
                                </span>
                                <span className="mp-item-sub">
                                  {formatMoney(product.basePrice)} · Stok{" "}
                                  {product.totalStock === null
                                    ? "Tersedia"
                                    : product.totalStock}
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              className="mp-act-btn"
                              onClick={() => openEditProductView(product)}
                            >
                              Edit
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              </div>
            </>
          )}

          {data && shop && stats && section === "orders" && (
            <>
              <div className="mp-page-head">
                <div className="mp-page-copy">
                  <h1 className="mp-page-title">Manajemen Pesanan</h1>
                  <p className="mp-page-sub">
                    Filter berdasarkan status, perbarui status satuan maupun
                    massal secara inline, dan kelola pengiriman.
                  </p>
                </div>
                <div className="mp-actions-row">
                  <Link href="/orders" className="mp-btn-outline">
                    Tracking Lengkap
                  </Link>
                </div>
              </div>

              <section className="mp-card flush">
                <div className="mp-toolbar">
                  <div
                    className="mp-filter-strip"
                    role="tablist"
                    aria-label="Filter status pesanan"
                  >
                    {(
                      [
                        "all",
                        "paid",
                        "processing",
                        "shipped",
                        "delivered",
                        "completed",
                        "pending_payment",
                        "disputed",
                        "cancelled",
                      ] as OrderFilter[]
                    ).map((key) => (
                      <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={orderFilter === key}
                        className={`mp-filter-pill ${orderFilter === key ? "active" : ""}`}
                        onClick={() => {
                          setOrderFilter(key);
                          setSelectedOrderIds([]);
                        }}
                      >
                        <span>
                          {key === "all" ? "Semua" : orderStatusLabel(key)}
                        </span>
                        <span className="mp-filter-count">
                          {orderStatusCounts[key]}
                        </span>
                      </button>
                    ))}
                  </div>

                  <div className="mp-toolbar-row">
                    <input
                      type="search"
                      className="mp-search-input"
                      placeholder="Cari nomor pesanan, pembeli, atau produk..."
                      value={orderSearch}
                      onChange={(e) => setOrderSearch(e.target.value)}
                      aria-label="Cari pesanan"
                    />
                    {actionableOrderIds.length > 0 && (
                      <button
                        type="button"
                        className="mp-btn-outline"
                        onClick={handleToggleSelectAllOrders}
                      >
                        {actionableOrderIds.every((id) =>
                          selectedOrderIds.includes(id),
                        )
                          ? "Batal Pilih"
                          : `Pilih Semua (${actionableOrderIds.length})`}
                      </button>
                    )}
                  </div>
                </div>

                {selectedOrderIds.length > 0 && (
                  <div
                    className="mp-bulk-bar"
                    role="region"
                    aria-label="Aksi massal pesanan"
                  >
                    <span className="mp-bulk-info">
                      {selectedOrderIds.length} pesanan dipilih
                    </span>
                    <div className="mp-bulk-controls">
                      <select
                        className="mp-select"
                        aria-label="Status massal"
                        value={bulkStatus}
                        onChange={(e) =>
                          setBulkStatus(e.target.value as ApiOrderStatus)
                        }
                        style={{ width: "auto" }}
                      >
                        {BULK_STATUS_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>

                      {bulkStatus === "shipped" && (
                        <>
                          <select
                            className="mp-select"
                            aria-label="Kurir massal"
                            value={bulkCarrier}
                            onChange={(e) => setBulkCarrier(e.target.value)}
                            style={{ width: "auto" }}
                          >
                            {CARRIER_PRESETS.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            className="mp-input"
                            aria-label="Nomor resi massal"
                            placeholder="Nomor resi..."
                            value={bulkTracking}
                            onChange={(e) => setBulkTracking(e.target.value)}
                            style={{ width: 170 }}
                          />
                        </>
                      )}

                      <button
                        type="button"
                        className="mp-btn-primary"
                        disabled={bulkBusy}
                        onClick={() => void handleBulkOrderUpdate()}
                      >
                        {bulkBusy ? "Memproses..." : "Terapkan Massal"}
                      </button>
                    </div>
                  </div>
                )}

                {filteredOrders.length === 0 ? (
                  <div className="mp-empty">
                    Tidak ada pesanan yang cocok dengan filter saat ini.
                  </div>
                ) : (
                  <div className="mp-table-scroll">
                    <table className="mp-table">
                      <thead>
                        <tr>
                          <th style={{ width: 40 }} />
                          <th>Pesanan &amp; Produk</th>
                          <th>Pembeli</th>
                          <th>Status</th>
                          <th className="num">Payout</th>
                          <th className="num">Aksi</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredOrders.map((order) => {
                          const allowedNext =
                            NEXT_STATUS_BY_CURRENT[order.status] ?? [];
                          const canUpdate = allowedNext.length > 0;
                          const isSelected = selectedOrderIds.includes(
                            order.id,
                          );
                          const isExpanded = expandedOrderId === order.id;

                          return (
                            <Fragment key={order.id}>
                              <tr className={isSelected ? "selected" : ""}>
                                <td className="mp-cell-check">
                                  <input
                                    type="checkbox"
                                    className="mp-checkbox"
                                    aria-label={`Pilih pesanan ${order.orderNumber}`}
                                    disabled={!canUpdate}
                                    checked={isSelected}
                                    onChange={() =>
                                      handleToggleOrderSelect(order.id)
                                    }
                                  />
                                </td>
                                <td className="mp-cell-primary">
                                  <div className="mp-item-cell">
                                    <SafeThumb
                                      src={order.firstItemImage}
                                      alt={order.firstItemTitle}
                                      className="mp-thumb"
                                    />
                                    <div className="mp-item-copy">
                                      <span
                                        className="mp-item-title"
                                        title={`${order.orderNumber} - ${order.firstItemTitle}`}
                                      >
                                        {order.orderNumber} ·{" "}
                                        {order.firstItemTitle}
                                      </span>
                                      <span className="mp-item-sub">
                                        {order.itemCount} item ·{" "}
                                        {formatTimeAgo(order.createdAt)}
                                        {order.trackingNumber
                                          ? ` · ${order.shippingCarrier || "Kurir"}: ${order.trackingNumber}`
                                          : ""}
                                      </span>
                                    </div>
                                  </div>
                                </td>
                                <td data-label="Pembeli">
                                  <div className="mp-item-copy">
                                    <span className="mp-item-title">
                                      {order.buyerName}
                                    </span>
                                    <span className="mp-item-sub">
                                      @{order.buyerUsername}
                                    </span>
                                  </div>
                                </td>
                                <td data-label="Status">
                                  <span className={`mp-badge ${order.status}`}>
                                    {orderStatusLabel(order.status)}
                                  </span>
                                </td>
                                <td className="num" data-label="Payout">
                                  <span className="mp-money emerald">
                                    {formatMoney(order.netSellerPayout)}
                                  </span>
                                </td>
                                <td className="mp-cell-actions">
                                  <div className="mp-row-actions">
                                    {canUpdate && (
                                      <button
                                        type="button"
                                        className={`mp-act-btn ${isExpanded ? "" : "solid"}`}
                                        onClick={() => openOrderEditor(order)}
                                      >
                                        {isExpanded ? "Tutup" : "Ubah Status"}
                                      </button>
                                    )}
                                    <Link
                                      href={`/orders/${encodeURIComponent(order.id)}`}
                                      className="mp-act-btn"
                                    >
                                      Detail
                                    </Link>
                                    <Link
                                      href={`/chat?recipientId=${encodeURIComponent(order.buyerId)}`}
                                      className="mp-act-btn"
                                    >
                                      Chat
                                    </Link>
                                  </div>
                                </td>
                              </tr>

                              {isExpanded && canUpdate && (
                                <tr
                                  key={`${order.id}-editor`}
                                  className="mp-editor-row"
                                >
                                  <td colSpan={6}>
                                    <div className="mp-inline-editor">
                                      <div className="mp-inline-grid">
                                        <div className="mp-field">
                                          <label
                                            htmlFor={`status-${order.id}`}
                                            className="mp-label"
                                          >
                                            Status Pesanan Berikutnya
                                          </label>
                                          <select
                                            id={`status-${order.id}`}
                                            className="mp-select"
                                            value={editOrderStatus}
                                            onChange={(e) =>
                                              setEditOrderStatus(
                                                e.target
                                                  .value as ApiOrderStatus,
                                              )
                                            }
                                          >
                                            {allowedNext.map((st) => (
                                              <option key={st} value={st}>
                                                {orderStatusLabel(st)}
                                              </option>
                                            ))}
                                          </select>
                                        </div>

                                        {editOrderStatus === "shipped" && (
                                          <>
                                            <div className="mp-field">
                                              <label
                                                htmlFor={`carrier-${order.id}`}
                                                className="mp-label"
                                              >
                                                Kurir Pengiriman
                                              </label>
                                              <select
                                                id={`carrier-${order.id}`}
                                                className="mp-select"
                                                value={editCarrier}
                                                onChange={(e) =>
                                                  setEditCarrier(e.target.value)
                                                }
                                              >
                                                {CARRIER_PRESETS.map((c) => (
                                                  <option key={c} value={c}>
                                                    {c}
                                                  </option>
                                                ))}
                                              </select>
                                            </div>
                                            <div className="mp-field">
                                              <label
                                                htmlFor={`resi-${order.id}`}
                                                className="mp-label"
                                              >
                                                Nomor Resi
                                              </label>
                                              <input
                                                id={`resi-${order.id}`}
                                                type="text"
                                                className="mp-input"
                                                placeholder="Contoh: JNE-88912345"
                                                value={editTracking}
                                                onChange={(e) =>
                                                  setEditTracking(
                                                    e.target.value,
                                                  )
                                                }
                                              />
                                            </div>
                                          </>
                                        )}
                                      </div>

                                      <div className="mp-inline-foot">
                                        {editOrderStatus === "cancelled" ? (
                                          <span className="mp-inline-warn">
                                            Pembatalan akan mengembalikan stok
                                            dan menandai escrow sebagai refund.
                                          </span>
                                        ) : (
                                          <span className="mp-inline-hint">
                                            Perubahan status langsung terlihat
                                            pada pelacakan pesanan pembeli.
                                          </span>
                                        )}
                                        <div className="mp-actions-row">
                                          <button
                                            type="button"
                                            className="mp-btn-outline"
                                            onClick={() =>
                                              setExpandedOrderId(null)
                                            }
                                          >
                                            Batal
                                          </button>
                                          <button
                                            type="button"
                                            className="mp-btn-primary"
                                            disabled={
                                              updatingOrderId === order.id
                                            }
                                            onClick={() =>
                                              void handleSingleOrderUpdate(
                                                order,
                                              )
                                            }
                                          >
                                            {updatingOrderId === order.id
                                              ? "Menyimpan..."
                                              : "Simpan Status"}
                                          </button>
                                        </div>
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
              </section>
            </>
          )}

          {data && shop && stats && section === "products" && (
            <>
              <div className="mp-page-head">
                <div className="mp-page-copy">
                  <h1 className="mp-page-title">Semua Produk Toko</h1>
                  <p className="mp-page-sub">
                    Kelola harga, stok, SKU, dan status publikasi etalase{" "}
                    {shop.shopName}.
                  </p>
                </div>
                <button
                  type="button"
                  className="mp-btn-primary"
                  onClick={openAddProductView}
                >
                  Tambah Produk Baru
                </button>
              </div>

              <section className="mp-card flush">
                <div className="mp-toolbar">
                  <div
                    className="mp-filter-strip"
                    role="tablist"
                    aria-label="Filter status produk"
                  >
                    {(
                      [
                        {
                          key: "all",
                          label: "Semua",
                          count: stats.totalProducts,
                        },
                        {
                          key: "active",
                          label: "Aktif",
                          count: stats.activeProducts,
                        },
                        {
                          key: "draft",
                          label: "Draft",
                          count: stats.draftProducts,
                        },
                        {
                          key: "out_of_stock",
                          label: "Stok Habis",
                          count: stats.outOfStockProducts,
                        },
                        {
                          key: "archived",
                          label: "Arsip",
                          count: stats.archivedProducts,
                        },
                      ] as Array<{
                        key: ProductFilter;
                        label: string;
                        count: number;
                      }>
                    ).map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        role="tab"
                        aria-selected={productFilter === item.key}
                        className={`mp-filter-pill ${productFilter === item.key ? "active" : ""}`}
                        onClick={() => setProductFilter(item.key)}
                      >
                        <span>{item.label}</span>
                        <span className="mp-filter-count">{item.count}</span>
                      </button>
                    ))}
                  </div>

                  <input
                    type="search"
                    className="mp-search-input"
                    placeholder="Cari nama produk, kategori, atau SKU..."
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    aria-label="Cari produk toko"
                  />
                </div>

                {filteredProducts.length === 0 ? (
                  <div className="mp-empty">
                    <p>Tidak ada produk pada kategori ini.</p>
                    <button
                      type="button"
                      className="mp-btn-primary"
                      onClick={openAddProductView}
                    >
                      Tambah Produk
                    </button>
                  </div>
                ) : (
                  <div className="mp-table-scroll">
                    <table className="mp-table">
                      <thead>
                        <tr>
                          <th>Produk &amp; SKU</th>
                          <th>Kategori</th>
                          <th className="num">Harga</th>
                          <th>Inventaris</th>
                          <th>Status</th>
                          <th className="num">Aksi</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredProducts.map((product) => {
                          const busy = productActionId === product.id;
                          const isLow =
                            product.totalStock !== null &&
                            product.totalStock <= 5;
                          return (
                            <tr key={product.id}>
                              <td className="mp-cell-primary">
                                <div className="mp-item-cell">
                                  <SafeThumb
                                    src={product.thumbnail}
                                    alt={product.title}
                                    className="mp-thumb"
                                  />
                                  <div className="mp-item-copy">
                                    <span
                                      className="mp-item-title"
                                      title={product.title}
                                    >
                                      {product.title}
                                    </span>
                                    <span className="mp-item-sub">
                                      {product.primarySku && (
                                        <span className="mp-sku-chip">
                                          {product.primarySku}
                                        </span>
                                      )}
                                      Terjual {product.soldUnits} unit
                                    </span>
                                  </div>
                                </div>
                              </td>
                              <td data-label="Kategori">
                                <span className="mp-item-sub">
                                  {product.categoryName}
                                </span>
                              </td>
                              <td className="num" data-label="Harga">
                                <span className="mp-money">
                                  {formatMoney(product.basePrice)}
                                </span>
                              </td>
                              <td data-label="Inventaris">
                                <span
                                  className={`mp-stock-pill ${isLow ? "low" : ""}`}
                                >
                                  {product.totalStock === null
                                    ? "Tersedia"
                                    : `${product.totalStock} unit`}
                                </span>
                              </td>
                              <td data-label="Status">
                                <span className={`mp-badge ${product.status}`}>
                                  {productStatusLabel(product.status)}
                                </span>
                              </td>
                              <td className="mp-cell-actions">
                                <div className="mp-row-actions">
                                  <button
                                    type="button"
                                    className="mp-act-btn solid"
                                    onClick={() => openEditProductView(product)}
                                  >
                                    Edit
                                  </button>
                                  {product.status === "active" ? (
                                    <button
                                      type="button"
                                      className="mp-act-btn"
                                      disabled={busy}
                                      onClick={() =>
                                        void handleQuickProductStatus(
                                          product,
                                          "draft",
                                        )
                                      }
                                    >
                                      Draft
                                    </button>
                                  ) : product.status === "draft" ? (
                                    <button
                                      type="button"
                                      className="mp-act-btn"
                                      disabled={busy}
                                      onClick={() =>
                                        void handleQuickProductStatus(
                                          product,
                                          "active",
                                        )
                                      }
                                    >
                                      Aktifkan
                                    </button>
                                  ) : null}
                                  {product.status !== "archived" && (
                                    <button
                                      type="button"
                                      className="mp-act-btn danger"
                                      disabled={busy}
                                      onClick={() =>
                                        void handleQuickProductStatus(
                                          product,
                                          "archived",
                                        )
                                      }
                                    >
                                      Arsip
                                    </button>
                                  )}
                                  {product.status === "active" && (
                                    <Link
                                      href={`/products/${encodeURIComponent(product.id)}`}
                                      className="mp-act-btn"
                                    >
                                      Lihat
                                    </Link>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}

          {data && shop && section === "add-product" && (
            <>
              <div className="mp-page-head">
                <div className="mp-page-copy">
                  <h1 className="mp-page-title">
                    {editingProductId ? "Edit Produk" : "Tambah Produk Baru"}
                  </h1>
                  <p className="mp-page-sub">
                    Lengkapi informasi katalog, harga, stok, dan galeri gambar.
                  </p>
                </div>
                <button
                  type="button"
                  className="mp-btn-outline"
                  onClick={() => {
                    setEditingProductId(null);
                    navigateSection("products");
                  }}
                >
                  Kembali ke Daftar Produk
                </button>
              </div>

              <div className="mp-form-layout">
                <section className="mp-card">
                  {prodFormError && (
                    <div className="mp-status-banner error" role="alert">
                      <span>{prodFormError}</span>
                    </div>
                  )}

                  <form className="mp-form" onSubmit={handleSaveProduct}>
                    <div className="mp-field">
                      <label htmlFor="mp-prod-name" className="mp-label">
                        Nama Produk
                      </label>
                      <input
                        id="mp-prod-name"
                        type="text"
                        className="mp-input"
                        placeholder="Contoh: Jaket Denim Heavyweight Vintage"
                        value={prodName}
                        onChange={(e) => setProdName(e.target.value)}
                        required
                        disabled={prodSaving}
                      />
                    </div>

                    <div className="mp-field-row-3">
                      <div className="mp-field">
                        <label htmlFor="mp-prod-price" className="mp-label">
                          Harga (USD)
                        </label>
                        <input
                          id="mp-prod-price"
                          type="number"
                          step="0.01"
                          min="0.01"
                          className="mp-input"
                          placeholder="49.90"
                          value={prodPrice}
                          onChange={(e) => setProdPrice(e.target.value)}
                          required
                          disabled={prodSaving}
                        />
                      </div>

                      <div className="mp-field">
                        <label htmlFor="mp-prod-stock" className="mp-label">
                          Stok Awal
                        </label>
                        <input
                          id="mp-prod-stock"
                          type="number"
                          min="0"
                          step="1"
                          className="mp-input"
                          value={prodStock}
                          onChange={(e) => setProdStock(e.target.value)}
                          required
                          disabled={prodSaving}
                        />
                      </div>

                      <div className="mp-field">
                        <label htmlFor="mp-prod-sku" className="mp-label">
                          SKU (opsional)
                        </label>
                        <input
                          id="mp-prod-sku"
                          type="text"
                          className="mp-input"
                          placeholder="JKT-DNM-01"
                          value={prodSku}
                          onChange={(e) => setProdSku(e.target.value)}
                          disabled={prodSaving}
                        />
                      </div>
                    </div>

                    <div className="mp-field-row-3">
                      <div className="mp-field">
                        <label htmlFor="mp-prod-cat" className="mp-label">
                          Kategori
                        </label>
                        <select
                          id="mp-prod-cat"
                          className="mp-select"
                          value={prodCategoryId}
                          onChange={(e) => setProdCategoryId(e.target.value)}
                          disabled={prodSaving}
                        >
                          <option value="">Tanpa Kategori</option>
                          {data.categories.map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {cat.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="mp-field">
                        <label htmlFor="mp-prod-cond" className="mp-label">
                          Kondisi
                        </label>
                        <select
                          id="mp-prod-cond"
                          className="mp-select"
                          value={prodCondition}
                          onChange={(e) =>
                            setProdCondition(
                              e.target.value as
                                | "brand_new"
                                | "like_new"
                                | "good"
                                | "fair",
                            )
                          }
                          disabled={prodSaving}
                        >
                          {CONDITION_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="mp-field">
                        <label htmlFor="mp-prod-status" className="mp-label">
                          Status Publikasi
                        </label>
                        <select
                          id="mp-prod-status"
                          className="mp-select"
                          value={prodStatus}
                          onChange={(e) =>
                            setProdStatus(
                              e.target.value as
                                | "active"
                                | "draft"
                                | "archived"
                                | "out_of_stock",
                            )
                          }
                          disabled={prodSaving}
                        >
                          <option value="active">Aktif (Tayang)</option>
                          <option value="draft">Draft (Disimpan)</option>
                          <option value="out_of_stock">Stok Habis</option>
                          <option value="archived">Diarsipkan</option>
                        </select>
                      </div>
                    </div>

                    <div className="mp-field">
                      <div className="mp-label-row">
                        <label htmlFor="mp-prod-desc" className="mp-label">
                          Deskripsi Produk
                        </label>
                        <button
                          type="button"
                          className="mp-act-btn"
                          disabled={prodAiDrafting || prodSaving}
                          onClick={() => void handleAiDraftProduct()}
                        >
                          {prodAiDrafting
                            ? "Menyusun..."
                            : "Buat Deskripsi dengan AI"}
                        </button>
                      </div>
                      <textarea
                        id="mp-prod-desc"
                        className="mp-textarea"
                        placeholder="Jelaskan bahan, ukuran, keunggulan produk, dan panduan perawatan..."
                        value={prodDesc}
                        onChange={(e) => setProdDesc(e.target.value)}
                        required
                        disabled={prodSaving}
                      />
                    </div>

                    <div className="mp-field">
                      <label htmlFor="mp-prod-images" className="mp-label">
                        URL Gambar Produk (pisahkan dengan baris baru, maks. 6)
                      </label>
                      <textarea
                        id="mp-prod-images"
                        className="mp-textarea"
                        style={{ minHeight: 76 }}
                        placeholder="https://images.unsplash.com/..."
                        value={prodImagesText}
                        onChange={(e) => setProdImagesText(e.target.value)}
                        disabled={prodSaving}
                      />
                      {parsedProductImages.length > 0 && (
                        <div className="mp-img-preview-row">
                          {parsedProductImages.map((url, idx) => (
                            <SafeThumb
                              key={`${url}-${idx}`}
                              src={url}
                              alt={`Pratinjau ${idx + 1}`}
                              className="mp-img-preview"
                            />
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="mp-actions-row">
                      <button
                        type="submit"
                        className="mp-btn-primary"
                        disabled={prodSaving}
                      >
                        {prodSaving
                          ? "Menyimpan..."
                          : editingProductId
                            ? "Simpan Perubahan"
                            : "Publikasikan Produk"}
                      </button>
                      <button
                        type="button"
                        className="mp-btn-outline"
                        disabled={prodSaving}
                        onClick={() => {
                          setEditingProductId(null);
                          navigateSection("products");
                        }}
                      >
                        Batal
                      </button>
                    </div>
                  </form>
                </section>

                <div className="mp-stack">
                  <section className="mp-card">
                    <h2 className="mp-card-title">Pratinjau Katalog</h2>
                    <div className="mp-live-product-card">
                      {parsedProductImages[0] ? (
                        <SafeThumb
                          src={parsedProductImages[0]}
                          alt={prodName || "Pratinjau produk"}
                          className="mp-live-product-img"
                        />
                      ) : (
                        <div className="mp-live-product-placeholder">
                          <svg
                            width="28"
                            height="28"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.7"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <rect x="3" y="3" width="18" height="18" rx="3" />
                            <circle cx="9" cy="9" r="2" />
                            <path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21" />
                          </svg>
                          <span>Tambahkan URL gambar untuk pratinjau</span>
                        </div>
                      )}
                      <div className="mp-live-product-body">
                        <span className="mp-item-title">
                          {prodName.trim() || "Nama produk tampil di sini"}
                        </span>
                        <span className="mp-item-sub">
                          {shop.shopName} · Stok {prodStock || "0"}
                        </span>
                        <span className="mp-money">
                          {formatMoney(Number(prodPrice) || 0)}
                        </span>
                      </div>
                    </div>
                  </section>

                  <section className="mp-card">
                    <h2 className="mp-card-title">Standar Listing</h2>
                    <p className="mp-card-caption">
                      Produk berstatus Aktif dapat langsung ditautkan pada
                      postingan feed oleh Merchant maupun Creator Affiliate
                      SocMark.
                    </p>
                    <p className="mp-card-caption">
                      Gunakan SKU terstruktur dan minimal satu gambar tajam agar
                      konversi klik pin optimal.
                    </p>
                  </section>
                </div>
              </div>
            </>
          )}

          {data && shop && stats && section === "social" && (
            <>
              <div className="mp-page-head">
                <div className="mp-page-copy">
                  <h1 className="mp-page-title">Konten Feed &amp; Chat</h1>
                  <p className="mp-page-sub">
                    Pantau performa konten shoppable dan percakapan pembeli.
                  </p>
                </div>
                <div className="mp-actions-row">
                  <Link href="/feed" className="mp-btn-primary">
                    Buat Postingan
                  </Link>
                  <Link href="/chat" className="mp-btn-outline">
                    Buka Chat
                  </Link>
                </div>
              </div>

              <div className="mp-overview-grid">
                <section className="mp-card">
                  <div className="mp-card-head">
                    <div>
                      <h2 className="mp-card-title">Postingan Feed Toko</h2>
                      <p className="mp-card-caption">
                        {stats.totalPostLikes} suka · {stats.totalPostComments}{" "}
                        komentar · {stats.tagClicks} klik pin
                      </p>
                    </div>
                    <Link href="/feed" className="mp-card-link">
                      Buka Feed
                    </Link>
                  </div>

                  {data.recentPosts.length === 0 ? (
                    <div className="mp-empty">
                      Belum ada postingan feed. Buat postingan baru dan tautkan
                      produk toko Anda.
                    </div>
                  ) : (
                    <div className="mp-compact-list">
                      {data.recentPosts.map((post) => (
                        <div key={post.id} className="mp-compact-row">
                          <div className="mp-item-cell">
                            <SafeThumb
                              src={post.thumbnailUrl}
                              alt="Thumbnail postingan"
                              className="mp-thumb"
                            />
                            <div className="mp-item-copy">
                              <span
                                className="mp-item-title"
                                title={post.caption}
                              >
                                {post.caption || "Postingan media"}
                              </span>
                              <span className="mp-item-sub">
                                {post.likesCount} suka · {post.commentsCount}{" "}
                                komentar · {post.taggedProductsCount} pin produk
                              </span>
                            </div>
                          </div>
                          <Link
                            href={`/posts/${encodeURIComponent(post.id)}`}
                            className="mp-act-btn"
                          >
                            Detail
                          </Link>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="mp-card">
                  <div className="mp-card-head">
                    <div>
                      <h2 className="mp-card-title">Pesan &amp; Nego Terbaru</h2>
                      <p className="mp-card-caption">
                        Percakapan langsung dengan pembeli
                      </p>
                    </div>
                    <Link href="/chat" className="mp-card-link">
                      Semua chat
                    </Link>
                  </div>

                  {data.recentChats.length === 0 ? (
                    <div className="mp-empty">
                      Belum ada percakapan dari pembeli.
                    </div>
                  ) : (
                    <div className="mp-compact-list">
                      {data.recentChats.map((chat) => (
                        <div key={chat.id} className="mp-compact-row">
                          <div className="mp-item-cell">
                            <Avatar
                              avatarUrl={chat.partnerAvatarUrl}
                              label={chat.partnerName}
                              className="mp-thumb"
                            />
                            <div className="mp-item-copy">
                              <span className="mp-item-title">
                                {chat.partnerName}
                              </span>
                              <span className="mp-item-sub">
                                {chat.isOffer && chat.offerAmount !== null
                                  ? `Penawaran ${formatMoney(chat.offerAmount)} (${chat.offerStatus || "pending"})`
                                  : chat.lastMessage ||
                                    chat.productTitle ||
                                    `@${chat.partnerUsername}`}
                              </span>
                            </div>
                          </div>
                          <Link
                            href={`/chat?conversationId=${encodeURIComponent(chat.id)}`}
                            className="mp-act-btn"
                          >
                            Balas
                          </Link>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </>
          )}

          {data && shop && stats && section === "settings" && (
            <>
              <div className="mp-page-head">
                <div className="mp-page-copy">
                  <h1 className="mp-page-title">Pengaturan Toko</h1>
                  <p className="mp-page-sub">
                    Perbarui identitas, URL etalase, logo, dan banner toko{" "}
                    {shop.shopName}.
                  </p>
                </div>
              </div>

              <div className="mp-form-layout">
                <section className="mp-card">
                  <div className="mp-store-preview">
                    {shopBannerInput.trim() && (
                      <img
                        src={optimizeImageUrl(shopBannerInput)}
                        alt="Banner toko"
                        className="mp-store-preview-banner"
                      />
                    )}
                    <div className="mp-store-preview-overlay">
                      {shopLogoInput.trim() ? (
                        <img
                          src={optimizeImageUrl(shopLogoInput)}
                          alt={shopNameInput}
                          className="mp-store-preview-logo"
                        />
                      ) : (
                        <span className="mp-store-preview-logo">
                          {(shopNameInput || "S").charAt(0).toUpperCase()}
                        </span>
                      )}
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 16 }}>
                          {shopNameInput || "Nama Toko"}
                        </div>
                        <div style={{ fontSize: 12.5, opacity: 0.85 }}>
                          socmark.id/products?shop=
                          {finalizeSlug(shopSlugInput) || "toko"}
                        </div>
                      </div>
                    </div>
                  </div>

                  {shopFormError && (
                    <div className="mp-status-banner error" role="alert">
                      <span>{shopFormError}</span>
                    </div>
                  )}

                  <form className="mp-form" onSubmit={handleSaveShopSettings}>
                    <div className="mp-field-row">
                      <div className="mp-field">
                        <label htmlFor="mp-shop-name" className="mp-label">
                          Nama Toko
                        </label>
                        <input
                          id="mp-shop-name"
                          type="text"
                          className="mp-input"
                          value={shopNameInput}
                          onChange={(e) => setShopNameInput(e.target.value)}
                          required
                          disabled={shopSaving}
                        />
                      </div>

                      <div className="mp-field">
                        <label htmlFor="mp-shop-slug" className="mp-label">
                          Slug URL Toko
                        </label>
                        <div className="mp-slug-box">
                          <span className="mp-slug-prefix">
                            /products?shop=
                          </span>
                          <input
                            id="mp-shop-slug"
                            type="text"
                            className="mp-slug-input"
                            value={shopSlugInput}
                            onChange={(e) =>
                              setShopSlugInput(
                                sanitizeSlugTyping(e.target.value),
                              )
                            }
                            onBlur={() =>
                              setShopSlugInput((prev) => finalizeSlug(prev))
                            }
                            required
                            disabled={shopSaving}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="mp-field">
                      <label htmlFor="mp-shop-desc" className="mp-label">
                        Deskripsi Toko
                      </label>
                      <textarea
                        id="mp-shop-desc"
                        className="mp-textarea"
                        placeholder="Ceritakan konsep brand, jam operasional, dan kebijakan pengiriman..."
                        value={shopDescInput}
                        onChange={(e) => setShopDescInput(e.target.value)}
                        disabled={shopSaving}
                      />
                    </div>

                    <div className="mp-field-row">
                      <div className="mp-field">
                        <label htmlFor="mp-shop-logo" className="mp-label">
                          URL Logo Toko (opsional)
                        </label>
                        <input
                          id="mp-shop-logo"
                          type="url"
                          className="mp-input"
                          placeholder="https://..."
                          value={shopLogoInput}
                          onChange={(e) => setShopLogoInput(e.target.value)}
                          disabled={shopSaving}
                        />
                      </div>

                      <div className="mp-field">
                        <label htmlFor="mp-shop-banner" className="mp-label">
                          URL Banner Toko (opsional)
                        </label>
                        <input
                          id="mp-shop-banner"
                          type="url"
                          className="mp-input"
                          placeholder="https://..."
                          value={shopBannerInput}
                          onChange={(e) => setShopBannerInput(e.target.value)}
                          disabled={shopSaving}
                        />
                      </div>
                    </div>

                    <div className="mp-actions-row">
                      <button
                        type="submit"
                        className="mp-btn-primary"
                        disabled={shopSaving}
                      >
                        {shopSaving ? "Menyimpan..." : "Simpan Pengaturan"}
                      </button>
                      <button
                        type="button"
                        className="mp-btn-outline"
                        disabled={shopSaving}
                        onClick={() => {
                          setShopNameInput(shop.shopName);
                          setShopSlugInput(shop.slug);
                          setShopDescInput(shop.description ?? "");
                          setShopLogoInput(shop.logoUrl ?? "");
                          setShopBannerInput(shop.bannerUrl ?? "");
                          setShopFormError("");
                        }}
                      >
                        Reset
                      </button>
                    </div>
                  </form>
                </section>

                <div className="mp-stack">
                  <section className="mp-card">
                    <h2 className="mp-card-title">Status Operasional</h2>
                    <div>
                      <div className="mp-summary-row">
                        <span>Status Toko</span>
                        <span className="mp-badge active">Terverifikasi</span>
                      </div>
                      <div className="mp-summary-row">
                        <span>Rating Toko</span>
                        <strong>
                          {shop.ratingAvg.toFixed(1)} ({shop.reviewCount} ulasan)
                        </strong>
                      </div>
                      <div className="mp-summary-row">
                        <span>Total Katalog</span>
                        <strong>{stats.totalProducts} produk</strong>
                      </div>
                      <div className="mp-summary-row">
                        <span>Proteksi Escrow</span>
                        <strong>Aktif</strong>
                      </div>
                    </div>
                  </section>

                  <section className="mp-card">
                    <h2 className="mp-card-title">Pengaturan Akun</h2>
                    <Link
                      href="/profile?tab=settings"
                      className="mp-btn-outline"
                    >
                      Edit Profil &amp; Keamanan
                    </Link>
                    <Link
                      href="/onboarding?tab=merchant"
                      className="mp-btn-outline"
                    >
                      Status KYC &amp; Peran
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

export default function MerchantPanelPage() {
  return (
    <Suspense
      fallback={
        <div className="mp-gate-shell">
          <div className="mp-gate-card">
            <h1>Memuat Seller Center...</h1>
          </div>
        </div>
      }
    >
      <MerchantWorkspaceInner />
    </Suspense>
  );
}
