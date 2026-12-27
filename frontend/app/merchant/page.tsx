"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import Footer from "../components/Footer";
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
} from "../lib/api";
import { FALLBACK_IMAGE, formatTimeAgo } from "../lib/feedApi";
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
    case "archived":
      return "Arsip";
    case "out_of_stock":
      return "Stok Habis";
    default:
      return status;
  }
}

function parseSection(param: string | null): MerchantSection {
  if (
    param === "dashboard" ||
    param === "orders" ||
    param === "products" ||
    param === "add-product" ||
    param === "social" ||
    param === "settings"
  ) {
    return param;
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
  const resolved =
    !failed && src && !src.includes("storage.socmark.id") ? src : FALLBACK_IMAGE;
  return (
    <img
      src={resolved}
      alt={alt}
      className={className}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

function MerchantWorkspaceInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { status, user, activeRole, isSwitchingRole, switchRole } = useAuth();

  const urlSection = parseSection(searchParams.get("tab"));
  const [section, setSection] = useState<MerchantSection>(urlSection);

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
  const isMerchantActive =
    status === "authenticated" && activeRole === "merchant";

  const navigateSection = useCallback(
    (next: MerchantSection) => {
      setSection(next);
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
    for (const order of list) {
      if (order.status in counts) {
        counts[order.status as OrderFilter] += 1;
      }
    }
    return counts;
  }, [data]);

  const filteredOrders = useMemo(() => {
    const list = data?.recentOrders ?? [];
    const q = orderSearch.trim().toLowerCase();
    return list.filter((order) => {
      if (orderFilter !== "all" && order.status !== orderFilter) {
        return false;
      }
      if (!q) return true;
      return (
        order.orderNumber.toLowerCase().includes(q) ||
        order.buyerName.toLowerCase().includes(q) ||
        order.buyerUsername.toLowerCase().includes(q) ||
        order.firstItemTitle.toLowerCase().includes(q)
      );
    });
  }, [data, orderFilter, orderSearch]);

  const selectableFilteredOrderIds = useMemo(
    () =>
      filteredOrders
        .filter((o) => NEXT_STATUS_BY_CURRENT[o.status].length > 0)
        .map((o) => o.id),
    [filteredOrders],
  );

  const filteredProducts = useMemo(() => {
    const list = data?.products ?? [];
    const q = productSearch.trim().toLowerCase();
    return list.filter((product) => {
      if (productFilter !== "all" && product.status !== productFilter) {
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

  const openOrderStatusEditor = (order: MerchantDashboardOrderDto) => {
    if (expandedOrderId === order.id) {
      setExpandedOrderId(null);
      return;
    }
    const allowed = NEXT_STATUS_BY_CURRENT[order.status];
    setExpandedOrderId(order.id);
    setEditOrderStatus(allowed[0] ?? order.status);
    setEditCarrier(order.shippingCarrier || "JNE Express");
    setEditTracking(order.trackingNumber || "");
  };

  const handleSaveSingleOrderStatus = async (
    order: MerchantDashboardOrderDto,
  ) => {
    if (updatingOrderId) return;
    const cleanCarrier = editCarrier.trim();
    const cleanTracking = editTracking.trim();
    if (editOrderStatus === "shipped" && (!cleanCarrier || !cleanTracking)) {
      setBanner({
        text: "Nama kurir dan nomor resi wajib diisi saat menandai pesanan Dikirim.",
        tone: "error",
      });
      return;
    }

    setUpdatingOrderId(order.id);
    try {
      await updateOrderStatus(order.id, {
        status: editOrderStatus,
        ...(editOrderStatus === "shipped"
          ? { shippingCarrier: cleanCarrier, trackingNumber: cleanTracking }
          : {}),
      });
      setExpandedOrderId(null);
      await refreshDashboardNow();
      setBanner({
        text: `Status pesanan ${order.orderNumber} diperbarui menjadi ${orderStatusLabel(editOrderStatus)}.`,
        tone: "success",
      });
    } catch (caught) {
      setBanner({
        text:
          caught instanceof Error
            ? caught.message
            : "Gagal memperbarui status pesanan.",
        tone: "error",
      });
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const toggleSelectOrder = (orderId: string) => {
    setSelectedOrderIds((prev) =>
      prev.includes(orderId)
        ? prev.filter((id) => id !== orderId)
        : [...prev, orderId],
    );
  };

  const toggleSelectAllFiltered = () => {
    const allSelected =
      selectableFilteredOrderIds.length > 0 &&
      selectableFilteredOrderIds.every((id) => selectedOrderIds.includes(id));
    if (allSelected) {
      setSelectedOrderIds([]);
    } else {
      setSelectedOrderIds(selectableFilteredOrderIds);
    }
  };

  const handleBulkStatusApply = async () => {
    if (selectedOrderIds.length === 0 || bulkBusy) return;
    if (
      bulkStatus === "shipped" &&
      (!bulkCarrier.trim() || !bulkTracking.trim())
    ) {
      setBanner({
        text: "Isi kurir dan nomor resi untuk pembaruan massal ke status Dikirim.",
        tone: "error",
      });
      return;
    }

    setBulkBusy(true);
    try {
      const res = await bulkUpdateOrderStatus({
        orderIds: selectedOrderIds,
        status: bulkStatus,
        ...(bulkStatus === "shipped"
          ? {
              shippingCarrier: bulkCarrier.trim(),
              trackingNumber: bulkTracking.trim(),
            }
          : {}),
      });
      setSelectedOrderIds([]);
      await refreshDashboardNow();
      setBanner({
        text:
          res.failedCount > 0
            ? `${res.updatedCount} pesanan diperbarui ke ${orderStatusLabel(bulkStatus)}, ${res.failedCount} dilewati karena transisi tidak valid.`
            : `${res.updatedCount} pesanan berhasil diperbarui ke ${orderStatusLabel(bulkStatus)}.`,
        tone: res.updatedCount > 0 ? "success" : "error",
      });
    } catch (caught) {
      setBanner({
        text:
          caught instanceof Error
            ? caught.message
            : "Gagal memperbarui status pesanan massal.",
        tone: "error",
      });
    } finally {
      setBulkBusy(false);
    }
  };

  const openAddProductView = () => {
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
  };

  const openEditProductView = (product: MerchantDashboardProductDto) => {
    setEditingProductId(product.id);
    setProdName(product.title);
    setProdDesc(product.description);
    setProdPrice(String(product.basePrice));
    setProdStock(
      product.totalStock !== null ? String(product.totalStock) : "0",
    );
    setProdSku(product.primarySku ?? "");
    setProdCategoryId(product.categoryId ? String(product.categoryId) : "");
    setProdCondition(product.condition || "brand_new");
    setProdStatus(product.status || "active");
    setProdImagesText((product.images ?? []).join("\n"));
    setProdFormError("");
    navigateSection("add-product");
  };

  const handleDraftProductDescription = async () => {
    if (!prodName.trim() || prodAiDrafting) return;
    setProdAiDrafting(true);
    setProdFormError("");
    try {
      const res = await aiBotSellerAssist({
        mode: "product_description",
        productTitle: prodName.trim(),
        prompt:
          prodDesc.trim() ||
          `Buat deskripsi marketplace yang jelas dan menarik untuk ${prodName.trim()}.`,
      });
      setProdDesc(res.draft);
    } catch (caught) {
      setProdFormError(
        caught instanceof Error
          ? caught.message
          : "Gagal membuat draf deskripsi AI.",
      );
    } finally {
      setProdAiDrafting(false);
    }
  };

  const parsedProductImages = useMemo(
    () =>
      prodImagesText
        .split(/[\n,]+/)
        .map((url) => url.trim())
        .filter((url) => /^https?:\/\//i.test(url)),
    [prodImagesText],
  );

  const handleSaveProduct = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (prodSaving) return;

    const cleanName = prodName.trim();
    const cleanDesc = prodDesc.trim();
    const parsedPrice = Number(prodPrice);
    const parsedStock =
      prodStock.trim() === "" ? undefined : Math.floor(Number(prodStock));

    if (!cleanName || !cleanDesc) {
      setProdFormError("Nama produk dan deskripsi wajib diisi.");
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0.01) {
      setProdFormError("Harga dasar harus lebih besar dari 0.");
      return;
    }
    if (
      parsedStock !== undefined &&
      (!Number.isFinite(parsedStock) || parsedStock < 0)
    ) {
      setProdFormError("Jumlah stok harus berupa angka 0 atau lebih.");
      return;
    }

    const rawLines = prodImagesText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const invalidUrl = rawLines.find((u) => !/^https?:\/\//i.test(u));
    if (invalidUrl) {
      setProdFormError("Setiap URL gambar harus diawali http:// atau https://.");
      return;
    }

    setProdSaving(true);
    setProdFormError("");
    try {
      const payload = {
        name: cleanName,
        description: cleanDesc,
        basePrice: parsedPrice,
        status: prodStatus,
        condition: prodCondition,
        ...(prodCategoryId ? { categoryId: Number(prodCategoryId) } : {}),
        ...(parsedStock !== undefined ? { stock: parsedStock } : {}),
        ...(prodSku.trim() ? { sku: prodSku.trim() } : {}),
        ...(rawLines.length > 0 ? { images: rawLines } : {}),
      };

      if (editingProductId) {
        await updateMerchantProduct(editingProductId, payload);
        await refreshDashboardNow();
        setBanner({
          text: `Produk "${cleanName}" berhasil diperbarui.`,
          tone: "success",
        });
      } else {
        await createMerchantProduct(payload);
        await refreshDashboardNow();
        setBanner({
          text:
            prodStatus === "draft"
              ? `Produk "${cleanName}" disimpan sebagai draft.`
              : `Produk "${cleanName}" berhasil dipublikasikan ke toko.`,
          tone: "success",
        });
      }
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

  const handleToggleProductActive = async (
    product: MerchantDashboardProductDto,
  ) => {
    if (productActionId) return;
    const nextStatus = product.status === "active" ? "draft" : "active";
    setProductActionId(product.id);
    try {
      await updateMerchantProduct(product.id, { status: nextStatus });
      await refreshDashboardNow();
      setBanner({
        text: `Status "${product.title}" diubah menjadi ${productStatusLabel(nextStatus)}.`,
        tone: "success",
      });
    } catch (caught) {
      setBanner({
        text:
          caught instanceof Error
            ? caught.message
            : "Gagal mengubah status produk.",
        tone: "error",
      });
    } finally {
      setProductActionId(null);
    }
  };

  const handleArchiveProduct = async (product: MerchantDashboardProductDto) => {
    if (productActionId) return;
    setProductActionId(product.id);
    try {
      await archiveMerchantProduct(product.id);
      await refreshDashboardNow();
      setBanner({
        text: `Produk "${product.title}" berhasil diarsipkan.`,
        tone: "success",
      });
    } catch (caught) {
      setBanner({
        text:
          caught instanceof Error
            ? caught.message
            : "Gagal mengarsipkan produk.",
        tone: "error",
      });
    } finally {
      setProductActionId(null);
    }
  };

  const handleSaveShopSettings = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (shopSaving) return;

    const cleanName = shopNameInput.trim();
    const cleanSlug = finalizeSlug(shopSlugInput);
    if (cleanName.length < 2) {
      setShopFormError("Nama toko minimal 2 karakter.");
      return;
    }
    if (cleanSlug.length < 2) {
      setShopFormError(
        "Slug toko minimal 2 karakter (huruf kecil, angka, tanda hubung).",
      );
      return;
    }

    setShopSaving(true);
    setShopFormError("");
    try {
      const updated = await updateMerchantShop({
        shopName: cleanName,
        slug: cleanSlug,
        description: shopDescInput.trim() || null,
        logoUrl: shopLogoInput.trim() || null,
        bannerUrl: shopBannerInput.trim() || null,
      });
      setShopSlugInput(updated.slug);
      await refreshDashboardNow();
      setBanner({
        text: `Pengaturan toko "${updated.shopName}" berhasil disimpan.`,
        tone: "success",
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
      <div className="mp-shell">
        <main className="mp-gate-wrap">
          <div className="mp-gate-card">
            <h1>Memuat Merchant Panel...</h1>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  if (status !== "authenticated" || !user) {
    return (
      <div className="mp-shell">
        <main className="mp-gate-wrap">
          <section className="mp-gate-card">
            <h1>Masuk ke Merchant Panel</h1>
            <p>
              Masuk dengan akun Merchant terverifikasi untuk mengelola dashboard
              toko, produk, update status pesanan, dan pengaturan toko.
            </p>
            <div className="mp-gate-actions">
              <Link href="/login?next=/merchant" className="mp-btn-primary">
                Masuk Sekarang
              </Link>
              <Link href="/feed" className="mp-btn-outline">
                Kembali ke Feed
              </Link>
            </div>
          </section>
        </main>
        <Footer />
      </div>
    );
  }

  if (!isMerchantActive) {
    return (
      <div className="mp-shell">
        <main className="mp-gate-wrap">
          <section className="mp-gate-card">
            <h1>
              {hasMerchantRole
                ? "Aktifkan Mode Merchant Store"
                : "Akses Khusus Akun Merchant"}
            </h1>
            <p>
              {hasMerchantRole
                ? "Akun Anda memiliki izin Merchant. Beralih ke mode Merchant Store untuk membuka workspace pengelolaan toko."
                : "Merchant Panel tersedia bagi akun yang telah disetujui KYC Merchant oleh admin."}
            </p>
            <div className="mp-gate-actions">
              {hasMerchantRole ? (
                <button
                  type="button"
                  className="mp-btn-primary"
                  disabled={isSwitchingRole}
                  onClick={() => void switchRole("merchant")}
                >
                  {isSwitchingRole
                    ? "Mengaktifkan..."
                    : "Beralih ke Merchant Store"}
                </button>
              ) : (
                <Link
                  href="/onboarding?tab=merchant"
                  className="mp-btn-primary"
                >
                  Daftar Merchant (KYC)
                </Link>
              )}
              <Link href="/feed" className="mp-btn-outline">
                Kembali ke Feed
              </Link>
            </div>
          </section>
        </main>
        <Footer />
      </div>
    );
  }

  const shop = data?.shop ?? null;
  const stats = data?.stats ?? null;
  const categories = data?.categories ?? [];

  return (
    <div className="mp-shell">
      <div className="mp-workspace">
        <aside className="mp-sidebar" aria-label="Navigasi Merchant Panel">
          <div className="mp-side-brand">
            {shop?.logoUrl ? (
              <img
                src={shop.logoUrl}
                alt={shop.shopName}
                className="mp-store-avatar"
              />
            ) : (
              <span className="mp-store-avatar" aria-hidden="true">
                {(shop?.shopName || user.displayName || "M")
                  .charAt(0)
                  .toUpperCase()}
              </span>
            )}
            <div className="mp-side-brand-meta">
              <span className="mp-side-shop-name">
                {shop?.shopName || "Merchant Workspace"}
              </span>
              <span className="mp-side-shop-slug">
                @{shop?.slug || user.username}
              </span>
            </div>
          </div>

          <nav className="mp-nav-list" aria-label="Menu Merchant">
            <button
              type="button"
              className={`mp-nav-item ${section === "dashboard" ? "active" : ""}`}
              onClick={() => navigateSection("dashboard")}
            >
              <span className="mp-nav-left">
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="3" y="3" width="7" height="9" rx="1" />
                  <rect x="14" y="3" width="7" height="5" rx="1" />
                  <rect x="14" y="12" width="7" height="9" rx="1" />
                  <rect x="3" y="16" width="7" height="5" rx="1" />
                </svg>
                <span>Dashboard</span>
              </span>
            </button>

            <button
              type="button"
              className={`mp-nav-item ${section === "orders" ? "active" : ""}`}
              onClick={() => navigateSection("orders")}
            >
              <span className="mp-nav-left">
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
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
                  className={`mp-nav-badge ${stats.pendingShipmentCount > 0 ? "alert" : ""}`}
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
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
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
              {stats && (
                <span className="mp-nav-badge">{stats.totalProducts}</span>
              )}
            </button>

            <button
              type="button"
              className={`mp-nav-item ${section === "add-product" ? "active" : ""}`}
              onClick={openAddProductView}
            >
              <span className="mp-nav-left">
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.3"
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

            <button
              type="button"
              className={`mp-nav-item ${section === "social" ? "active" : ""}`}
              onClick={() => navigateSection("social")}
            >
              <span className="mp-nav-left">
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
                <span>Konten &amp; Chat</span>
              </span>
            </button>

            <button
              type="button"
              className={`mp-nav-item ${section === "settings" ? "active" : ""}`}
              onClick={() => navigateSection("settings")}
            >
              <span className="mp-nav-left">
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                </svg>
                <span>Pengaturan Toko</span>
              </span>
            </button>
          </nav>

          <div className="mp-side-footer">
            <Link href="/feed" className="mp-side-link">
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 5v14M5 12h14" />
              </svg>
              <span>Posting ke Feed</span>
            </Link>
            <Link href="/products" className="mp-side-link">
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                <polyline points="15 3 21 3 21 9" />
                <line x1="10" y1="14" x2="21" y2="3" />
              </svg>
              <span>Lihat Katalog Publik</span>
            </Link>
          </div>
        </aside>

        <main className="mp-content">
          {banner && (
            <div
              className={`mp-status-banner ${banner.tone}`}
              role={banner.tone === "error" ? "alert" : "status"}
            >
              <span>{banner.text}</span>
              <button
                type="button"
                className="mp-banner-close"
                aria-label="Tutup pemberitahuan"
                onClick={() => setBanner(null)}
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </div>
          )}

          {error && (
            <div className="mp-status-banner error" role="alert">
              <span>{error}</span>
            </div>
          )}

          {loading && !data && (
            <div className="mp-panel-card">
              <p className="mp-empty">
                Memuat dashboard toko, pesanan, produk, dan pengaturan...
              </p>
            </div>
          )}

          {!loading && data && !shop && (
            <div className="mp-gate-card">
              <h1>Toko Belum Terdaftar</h1>
              <p>
                Akun Merchant Anda belum terhubung dengan data toko di database.
                Pastikan pengajuan Merchant KYC telah disetujui admin.
              </p>
              <Link href="/onboarding?tab=merchant" className="mp-btn-primary">
                Cek Status KYC
              </Link>
            </div>
          )}

          {data && shop && stats && section === "dashboard" && (
            <>
              <section className="mp-hero-banner" aria-label="Ringkasan toko">
                <div className="mp-hero-copy">
                  <span className="mp-hero-kicker">Merchant Workspace</span>
                  <h1 className="mp-hero-title">
                    Selamat datang kembali, {shop.shopName}
                  </h1>
                  <p className="mp-hero-sub">
                    Kelola katalog produk, perbarui status pesanan pelanggan,
                    pantau pencairan escrow, dan atur identitas toko dari satu
                    tempat.
                  </p>
                </div>
                <div className="mp-hero-actions">
                  <button
                    type="button"
                    className="mp-btn-primary"
                    onClick={openAddProductView}
                  >
                    <svg
                      width="15"
                      height="15"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      aria-hidden="true"
                    >
                      <path d="M12 5v14M5 12h14" />
                    </svg>
                    <span>Tambah Produk</span>
                  </button>
                  <button
                    type="button"
                    className="mp-btn-ghost-light"
                    onClick={() => navigateSection("orders")}
                  >
                    Kelola Pesanan
                  </button>
                  <button
                    type="button"
                    className="mp-btn-ghost-light"
                    onClick={triggerReload}
                    disabled={loading}
                  >
                    Refresh
                  </button>
                </div>
              </section>

              <section className="mp-kpi-grid" aria-label="Statistik utama toko">
                <article className="mp-kpi-card">
                  <div className="mp-kpi-top">
                    <span className="mp-kpi-label">Pendapatan Cair</span>
                    <span className="mp-kpi-icon emerald" aria-hidden="true">
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <line x1="12" y1="1" x2="12" y2="23" />
                        <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
                      </svg>
                    </span>
                  </div>
                  <strong className="mp-kpi-value">
                    {formatMoney(stats.totalRevenue)}
                  </strong>
                  <span className="mp-kpi-sub">
                    {stats.completedCount} pesanan selesai &amp; escrow cair
                  </span>
                </article>

                <article className="mp-kpi-card">
                  <div className="mp-kpi-top">
                    <span className="mp-kpi-label">Dana di Escrow</span>
                    <span className="mp-kpi-icon orange" aria-hidden="true">
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                      </svg>
                    </span>
                  </div>
                  <strong className="mp-kpi-value">
                    {formatMoney(stats.escrowHeldAmount)}
                  </strong>
                  <span className="mp-kpi-sub">
                    Menunggu pengiriman atau konfirmasi pembeli
                  </span>
                </article>

                <article
                  className={`mp-kpi-card ${stats.pendingShipmentCount > 0 ? "alert" : ""}`}
                >
                  <div className="mp-kpi-top">
                    <span className="mp-kpi-label">Perlu Diproses / Kirim</span>
                    <span className="mp-kpi-icon orange" aria-hidden="true">
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <rect x="1" y="3" width="15" height="13" />
                        <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
                        <circle cx="5.5" cy="18.5" r="2.5" />
                        <circle cx="18.5" cy="18.5" r="2.5" />
                      </svg>
                    </span>
                  </div>
                  <strong className="mp-kpi-value">
                    {stats.pendingShipmentCount}
                  </strong>
                  <span className="mp-kpi-sub">
                    Dari total {stats.totalOrders} pesanan toko
                  </span>
                </article>

                <article className="mp-kpi-card">
                  <div className="mp-kpi-top">
                    <span className="mp-kpi-label">Produk Aktif</span>
                    <span className="mp-kpi-icon blue" aria-hidden="true">
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
                        <line x1="3" y1="6" x2="21" y2="6" />
                        <path d="M16 10a4 4 0 0 1-8 0" />
                      </svg>
                    </span>
                  </div>
                  <strong className="mp-kpi-value">
                    {stats.activeProducts} / {stats.totalProducts}
                  </strong>
                  <span className="mp-kpi-sub">
                    {stats.draftProducts} draft, {stats.lowStockCount} stok
                    menipis
                  </span>
                </article>

                <article className="mp-kpi-card">
                  <div className="mp-kpi-top">
                    <span className="mp-kpi-label">Konversi Feed</span>
                    <span className="mp-kpi-icon" aria-hidden="true">
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
                        <line x1="7" y1="7" x2="7.01" y2="7" />
                      </svg>
                    </span>
                  </div>
                  <strong className="mp-kpi-value">{stats.tagClicks}</strong>
                  <span className="mp-kpi-sub">
                    {stats.quickCartAdds} tambah keranjang dari postingan
                  </span>
                </article>

                <article className="mp-kpi-card">
                  <div className="mp-kpi-top">
                    <span className="mp-kpi-label">Rating &amp; Interaksi</span>
                    <span className="mp-kpi-icon" aria-hidden="true">
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="#f59e0b"
                        stroke="#f59e0b"
                        strokeWidth="1.5"
                      >
                        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                      </svg>
                    </span>
                  </div>
                  <strong className="mp-kpi-value">
                    {shop.ratingAvg.toFixed(1)}
                  </strong>
                  <span className="mp-kpi-sub">
                    {shop.reviewCount} ulasan, {stats.totalPostLikes} suka
                  </span>
                </article>
              </section>

              <section
                className="mp-panel-card"
                aria-label="Alur status pesanan"
              >
                <div className="mp-panel-head">
                  <h2 className="mp-panel-title">Alur Pesanan Toko</h2>
                  <button
                    type="button"
                    className="mp-panel-link"
                    onClick={() => {
                      setOrderFilter("all");
                      navigateSection("orders");
                    }}
                  >
                    Buka halaman pesanan
                  </button>
                </div>
                <div className="mp-pipeline-grid">
                  {(
                    [
                      ["pending_payment", "Belum Bayar", stats.pendingPaymentCount],
                      ["paid", "Dibayar", orderStatusCounts.paid],
                      ["processing", "Diproses", orderStatusCounts.processing],
                      ["shipped", "Dikirim", orderStatusCounts.shipped],
                      ["completed", "Selesai", stats.completedCount],
                      ["cancelled", "Dibatalkan", stats.cancelledCount],
                    ] as Array<[OrderFilter, string, number]>
                  ).map(([filterKey, label, count]) => (
                    <button
                      key={filterKey}
                      type="button"
                      className="mp-pipe-btn"
                      onClick={() => {
                        setOrderFilter(filterKey);
                        navigateSection("orders");
                      }}
                    >
                      <span className="mp-pipe-count">{count}</span>
                      <span className="mp-pipe-label">{label}</span>
                    </button>
                  ))}
                </div>
              </section>

              <div className="mp-overview-grid">
                <section
                  className="mp-panel-card"
                  aria-label="Log pesanan terbaru"
                >
                  <div className="mp-panel-head">
                    <h2 className="mp-panel-title">Log Pesanan Terbaru</h2>
                    <button
                      type="button"
                      className="mp-panel-link"
                      onClick={() => navigateSection("orders")}
                    >
                      Lihat semua ({data.recentOrders.length})
                    </button>
                  </div>
                  {data.recentOrders.length === 0 ? (
                    <p className="mp-empty">
                      Belum ada pesanan masuk untuk toko ini.
                    </p>
                  ) : (
                    <div className="mp-list">
                      {data.recentOrders.slice(0, 6).map((order) => {
                        const canUpdate =
                          NEXT_STATUS_BY_CURRENT[order.status].length > 0;
                        return (
                          <div key={order.id} className="mp-row-card">
                            <SafeThumb
                              src={order.firstItemImage}
                              alt={order.firstItemTitle}
                              className="mp-thumb"
                            />
                            <div className="mp-row-body">
                              <span className="mp-row-title">
                                {order.orderNumber} ({order.itemCount} item)
                              </span>
                              <span className="mp-row-sub">
                                {order.firstItemTitle} - @{order.buyerUsername}{" "}
                                ({formatTimeAgo(order.createdAt)})
                              </span>
                            </div>
                            <div className="mp-row-right">
                              <span className="mp-price-strong">
                                {formatMoney(order.netSellerPayout)}
                              </span>
                              <span
                                className={`mp-status-badge ${order.status}`}
                              >
                                {orderStatusLabel(order.status)}
                              </span>
                              {canUpdate && (
                                <button
                                  type="button"
                                  className="mp-mini-btn"
                                  onClick={() => {
                                    navigateSection("orders");
                                    setOrderFilter("all");
                                    openOrderStatusEditor(order);
                                  }}
                                >
                                  Ubah Status
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                <div className="mp-stack">
                  <section
                    className="mp-panel-card"
                    aria-label="Peringatan stok rendah"
                  >
                    <div className="mp-panel-head">
                      <h2 className="mp-panel-title">Stok Menipis</h2>
                      <span className="mp-nav-badge">
                        {data.lowStockVariants.length}
                      </span>
                    </div>
                    {data.lowStockVariants.length === 0 ? (
                      <p className="mp-empty">Semua stok produk aman.</p>
                    ) : (
                      <div className="mp-list">
                        {data.lowStockVariants.slice(0, 5).map((item) => (
                          <div key={item.variantId} className="mp-row-card">
                            <SafeThumb
                              src={item.thumbnail}
                              alt={item.productTitle}
                              className="mp-thumb"
                            />
                            <div className="mp-row-body">
                              <span className="mp-row-title">
                                {item.productTitle}
                              </span>
                              <span className="mp-row-sub">
                                {item.variantName}
                                {item.sku ? ` (${item.sku})` : ""}
                              </span>
                            </div>
                            <span className="mp-stock-low">
                              Sisa {item.stock}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  <section
                    className="mp-panel-card"
                    aria-label="Produk terbaru"
                  >
                    <div className="mp-panel-head">
                      <h2 className="mp-panel-title">Produk Terbaru</h2>
                      <button
                        type="button"
                        className="mp-panel-link"
                        onClick={() => navigateSection("products")}
                      >
                        Kelola produk
                      </button>
                    </div>
                    {data.products.length === 0 ? (
                      <p className="mp-empty">
                        Belum ada produk di etalase Anda.
                      </p>
                    ) : (
                      <div className="mp-list">
                        {data.products.slice(0, 4).map((product) => (
                          <div key={product.id} className="mp-row-card">
                            <SafeThumb
                              src={product.thumbnail}
                              alt={product.title}
                              className="mp-thumb"
                            />
                            <div className="mp-row-body">
                              <span className="mp-row-title">
                                {product.title}
                              </span>
                              <span className="mp-row-sub">
                                {formatMoney(product.basePrice)} - Stok{" "}
                                {product.totalStock === null
                                  ? "Tersedia"
                                  : product.totalStock}
                              </span>
                            </div>
                            <button
                              type="button"
                              className="mp-mini-btn subtle"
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
              <header className="mp-page-head">
                <div>
                  <h1 className="mp-page-title">Manajemen Pesanan</h1>
                  <p className="mp-page-sub">
                    Filter pesanan berdasarkan status, perbarui status pesanan
                    satuan atau massal, dan masukkan nomor resi pengiriman.
                  </p>
                </div>
                <div className="mp-hero-actions">
                  <Link href="/orders" className="mp-btn-outline">
                    Tampilan Tracking Lengkap
                  </Link>
                  <button
                    type="button"
                    className="mp-btn-dark"
                    onClick={triggerReload}
                    disabled={loading}
                  >
                    Muat Ulang
                  </button>
                </div>
              </header>

              <section className="mp-panel-card" aria-label="Daftar pesanan toko">
                <div className="mp-filter-strip" role="tablist">
                  {(
                    [
                      ["all", "Semua"],
                      ["paid", "Dibayar"],
                      ["processing", "Diproses"],
                      ["shipped", "Dikirim"],
                      ["delivered", "Tiba"],
                      ["completed", "Selesai"],
                      ["pending_payment", "Belum Bayar"],
                      ["disputed", "Sengketa"],
                      ["cancelled", "Dibatalkan"],
                    ] as Array<[OrderFilter, string]>
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={orderFilter === key}
                      className={`mp-filter-pill ${orderFilter === key ? "active" : ""}`}
                      onClick={() => setOrderFilter(key)}
                    >
                      <span>{label}</span>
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
                    placeholder="Cari nomor pesanan, nama pembeli, atau judul produk..."
                    value={orderSearch}
                    onChange={(e) => setOrderSearch(e.target.value)}
                    aria-label="Cari pesanan toko"
                  />
                  {selectableFilteredOrderIds.length > 0 && (
                    <button
                      type="button"
                      className="mp-btn-outline"
                      onClick={toggleSelectAllFiltered}
                    >
                      {selectableFilteredOrderIds.every((id) =>
                        selectedOrderIds.includes(id),
                      )
                        ? "Batalkan Pilihan"
                        : `Pilih Semua (${selectableFilteredOrderIds.length})`}
                    </button>
                  )}
                </div>

                {selectedOrderIds.length > 0 && (
                  <div className="mp-bulk-bar" role="region" aria-label="Ubah status pesanan massal">
                    <span className="mp-bulk-info">
                      {selectedOrderIds.length} pesanan dipilih
                    </span>
                    <div className="mp-bulk-controls">
                      <select
                        className="mp-select"
                        style={{ width: "auto", minWidth: "180px" }}
                        value={bulkStatus}
                        onChange={(e) =>
                          setBulkStatus(e.target.value as ApiOrderStatus)
                        }
                        aria-label="Status massal"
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
                            style={{ width: "auto", minWidth: "150px" }}
                            value={bulkCarrier}
                            onChange={(e) => setBulkCarrier(e.target.value)}
                            aria-label="Kurir massal"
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
                            style={{ width: "170px" }}
                            placeholder="Nomor resi"
                            value={bulkTracking}
                            onChange={(e) => setBulkTracking(e.target.value)}
                            aria-label="Nomor resi massal"
                          />
                        </>
                      )}

                      <button
                        type="button"
                        className="mp-btn-primary"
                        disabled={bulkBusy}
                        onClick={() => void handleBulkStatusApply()}
                      >
                        {bulkBusy ? "Memperbarui..." : "Terapkan Massal"}
                      </button>
                      <button
                        type="button"
                        className="mp-btn-outline"
                        onClick={() => setSelectedOrderIds([])}
                      >
                        Batal
                      </button>
                    </div>
                  </div>
                )}

                {filteredOrders.length === 0 ? (
                  <p className="mp-empty">
                    Tidak ada pesanan yang cocok dengan filter saat ini.
                  </p>
                ) : (
                  <div className="mp-list">
                    {filteredOrders.map((order) => {
                      const nextOptions = NEXT_STATUS_BY_CURRENT[order.status];
                      const canUpdate = nextOptions.length > 0;
                      const isExpanded = expandedOrderId === order.id;
                      const isSelected = selectedOrderIds.includes(order.id);
                      const isBusy = updatingOrderId === order.id;

                      return (
                        <article
                          key={order.id}
                          className={`mp-order-card ${isSelected ? "selected" : ""}`}
                        >
                          <div className="mp-order-main">
                            <input
                              type="checkbox"
                              className="mp-checkbox"
                              checked={isSelected}
                              disabled={!canUpdate}
                              onChange={() => toggleSelectOrder(order.id)}
                              aria-label={`Pilih pesanan ${order.orderNumber}`}
                            />
                            <SafeThumb
                              src={order.firstItemImage}
                              alt={order.firstItemTitle}
                              className="mp-thumb"
                            />
                            <div className="mp-row-body">
                              <span className="mp-row-title">
                                {order.orderNumber} - {order.firstItemTitle} (
                                {order.itemCount} item)
                              </span>
                              <span className="mp-row-sub">
                                Pembeli: {order.buyerName} (@
                                {order.buyerUsername}) -{" "}
                                {formatTimeAgo(order.createdAt)}
                                {order.shippingCarrier && order.trackingNumber
                                  ? ` - Resi ${order.shippingCarrier}: ${order.trackingNumber}`
                                  : ""}
                              </span>
                            </div>
                            <div className="mp-row-right">
                              <span className="mp-price-strong">
                                {formatMoney(order.netSellerPayout)}
                              </span>
                              <span
                                className={`mp-status-badge ${order.status}`}
                              >
                                {orderStatusLabel(order.status)}
                              </span>
                              {canUpdate && (
                                <button
                                  type="button"
                                  className="mp-mini-btn"
                                  aria-expanded={isExpanded}
                                  onClick={() => openOrderStatusEditor(order)}
                                >
                                  {isExpanded ? "Tutup" : "Ubah Status"}
                                </button>
                              )}
                              <Link
                                href={`/chat?recipientId=${encodeURIComponent(order.buyerId)}`}
                                className="mp-mini-btn subtle"
                              >
                                Chat
                              </Link>
                            </div>
                          </div>

                          {isExpanded && canUpdate && (
                            <div
                              className="mp-inline-editor"
                              role="region"
                              aria-label={`Ubah status pesanan ${order.orderNumber}`}
                            >
                              <div className="mp-inline-editor-grid">
                                <div className="mp-field">
                                  <label
                                    htmlFor={`status-select-${order.id}`}
                                    className="mp-label"
                                  >
                                    Status Pesanan Berikutnya
                                  </label>
                                  <select
                                    id={`status-select-${order.id}`}
                                    className="mp-select"
                                    value={editOrderStatus}
                                    onChange={(e) =>
                                      setEditOrderStatus(
                                        e.target.value as ApiOrderStatus,
                                      )
                                    }
                                    disabled={isBusy}
                                  >
                                    {nextOptions.map((statusOption) => (
                                      <option
                                        key={statusOption}
                                        value={statusOption}
                                      >
                                        {orderStatusLabel(statusOption)}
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
                                        disabled={isBusy}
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
                                        htmlFor={`tracking-${order.id}`}
                                        className="mp-label"
                                      >
                                        Nomor Resi
                                      </label>
                                      <input
                                        id={`tracking-${order.id}`}
                                        type="text"
                                        className="mp-input"
                                        placeholder="Contoh: JNE882910382"
                                        value={editTracking}
                                        onChange={(e) =>
                                          setEditTracking(e.target.value)
                                        }
                                        disabled={isBusy}
                                      />
                                    </div>
                                  </>
                                )}
                              </div>

                              <div className="mp-inline-editor-actions">
                                {editOrderStatus === "cancelled" ? (
                                  <span className="mp-inline-warn">
                                    Membatalkan pesanan akan mengembalikan stok
                                    produk dan menandai dana escrow sebagai
                                    refund.
                                  </span>
                                ) : editOrderStatus === "completed" ? (
                                  <span className="mp-inline-hint">
                                    Menandai selesai akan mencairkan dana escrow
                                    ke saldo toko Anda.
                                  </span>
                                ) : (
                                  <span className="mp-inline-hint">
                                    Perubahan status langsung terlihat pada
                                    timeline pelacakan pembeli.
                                  </span>
                                )}
                                <div className="mp-hero-actions">
                                  <button
                                    type="button"
                                    className="mp-btn-outline"
                                    onClick={() => setExpandedOrderId(null)}
                                    disabled={isBusy}
                                  >
                                    Batal
                                  </button>
                                  <button
                                    type="button"
                                    className="mp-btn-primary"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleSaveSingleOrderStatus(order)
                                    }
                                  >
                                    {isBusy ? "Menyimpan..." : "Simpan Status"}
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}

          {data && shop && stats && section === "products" && (
            <>
              <header className="mp-page-head">
                <div>
                  <h1 className="mp-page-title">Semua Produk Toko</h1>
                  <p className="mp-page-sub">
                    Tambah, edit harga &amp; stok, aktifkan atau arsipkan produk
                    etalase {shop.shopName}.
                  </p>
                </div>
                <button
                  type="button"
                  className="mp-btn-primary"
                  onClick={openAddProductView}
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    aria-hidden="true"
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                  <span>Tambah Produk Baru</span>
                </button>
              </header>

              <section className="mp-panel-card" aria-label="Katalog produk toko">
                <div className="mp-filter-strip" role="tablist">
                  {(
                    [
                      ["all", "Semua", stats.totalProducts],
                      ["active", "Aktif", stats.activeProducts],
                      ["draft", "Draft", stats.draftProducts],
                      ["out_of_stock", "Stok Habis", stats.outOfStockProducts],
                      ["archived", "Arsip", stats.archivedProducts],
                    ] as Array<[ProductFilter, string, number]>
                  ).map(([key, label, count]) => (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={productFilter === key}
                      className={`mp-filter-pill ${productFilter === key ? "active" : ""}`}
                      onClick={() => setProductFilter(key)}
                    >
                      <span>{label}</span>
                      <span className="mp-filter-count">{count}</span>
                    </button>
                  ))}
                </div>

                <div className="mp-toolbar-row">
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
                  <p className="mp-empty">
                    Belum ada produk yang cocok. Klik Tambah Produk Baru untuk
                    mulai berjualan.
                  </p>
                ) : (
                  <div className="mp-list">
                    {filteredProducts.map((product) => {
                      const lowStock =
                        product.totalStock !== null && product.totalStock <= 5;
                      const isBusy = productActionId === product.id;
                      return (
                        <article key={product.id} className="mp-row-card">
                          <SafeThumb
                            src={product.thumbnail}
                            alt={product.title}
                            className="mp-thumb"
                          />
                          <div className="mp-row-body">
                            <span className="mp-row-title">{product.title}</span>
                            <span className="mp-row-sub">
                              {product.categoryName}
                              {product.primarySku
                                ? ` - SKU ${product.primarySku}`
                                : ""}{" "}
                              - Terjual {product.soldUnits} -{" "}
                              <span className={lowStock ? "mp-stock-low" : ""}>
                                Stok{" "}
                                {product.totalStock === null
                                  ? "Tersedia"
                                  : product.totalStock}
                              </span>
                            </span>
                          </div>
                          <div className="mp-row-right">
                            <span className="mp-price-strong">
                              {formatMoney(product.basePrice)}
                            </span>
                            <span
                              className={`mp-status-badge ${product.status}`}
                            >
                              {productStatusLabel(product.status)}
                            </span>
                            <button
                              type="button"
                              className="mp-mini-btn"
                              onClick={() => openEditProductView(product)}
                            >
                              Edit
                            </button>
                            {product.status !== "archived" && (
                              <button
                                type="button"
                                className="mp-mini-btn subtle"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleToggleProductActive(product)
                                }
                              >
                                {product.status === "active"
                                  ? "Jadikan Draft"
                                  : "Aktifkan"}
                              </button>
                            )}
                            {product.status !== "archived" && (
                              <button
                                type="button"
                                className="mp-mini-btn danger"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleArchiveProduct(product)
                                }
                              >
                                Arsipkan
                              </button>
                            )}
                            {product.status === "active" && (
                              <Link
                                href={`/products/${encodeURIComponent(product.id)}`}
                                className="mp-mini-btn subtle"
                              >
                                Lihat
                              </Link>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}

          {data && shop && stats && section === "add-product" && (
            <>
              <header className="mp-page-head">
                <div>
                  <h1 className="mp-page-title">
                    {editingProductId ? "Edit Produk" : "Tambah Produk Baru"}
                  </h1>
                  <p className="mp-page-sub">
                    Lengkapi informasi produk, harga, stok, kategori, dan foto
                    etalase dalam satu halaman kerja.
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
              </header>

              <form
                className="mp-form"
                onSubmit={(e) => void handleSaveProduct(e)}
                noValidate
              >
                {prodFormError && (
                  <div className="mp-status-banner error" role="alert">
                    <span>{prodFormError}</span>
                  </div>
                )}

                <div className="mp-form-layout">
                  <div className="mp-stack">
                    <section className="mp-panel-card">
                      <h2 className="mp-panel-title">Informasi Umum Produk</h2>

                      <div className="mp-field">
                        <label htmlFor="mp-prod-name" className="mp-label">
                          Nama Produk
                        </label>
                        <input
                          id="mp-prod-name"
                          type="text"
                          className="mp-input"
                          placeholder="Contoh: Jaket Denim Oversized Premium"
                          maxLength={160}
                          value={prodName}
                          onChange={(e) => setProdName(e.target.value)}
                          disabled={prodSaving}
                          required
                        />
                      </div>

                      <div className="mp-field">
                        <div className="mp-label-row">
                          <label htmlFor="mp-prod-desc" className="mp-label">
                            Deskripsi Produk
                          </label>
                          <button
                            type="button"
                            className="mp-mini-btn subtle"
                            disabled={
                              !prodName.trim() || prodAiDrafting || prodSaving
                            }
                            onClick={() => void handleDraftProductDescription()}
                          >
                            {prodAiDrafting
                              ? "Menyusun AI..."
                              : "Buat Deskripsi dengan AI"}
                          </button>
                        </div>
                        <textarea
                          id="mp-prod-desc"
                          className="mp-textarea"
                          placeholder="Jelaskan bahan, ukuran, keunggulan, dan detail pengiriman produk..."
                          value={prodDesc}
                          onChange={(e) => setProdDesc(e.target.value)}
                          disabled={prodSaving}
                          required
                        />
                      </div>
                    </section>

                    <section className="mp-panel-card">
                      <h2 className="mp-panel-title">
                        Harga, Stok &amp; Inventaris
                      </h2>

                      <div className="mp-field-row-3">
                        <div className="mp-field">
                          <label htmlFor="mp-prod-price" className="mp-label">
                            Harga Dasar (USD)
                          </label>
                          <input
                            id="mp-prod-price"
                            type="number"
                            className="mp-input"
                            min="0.01"
                            step="0.01"
                            placeholder="49.99"
                            value={prodPrice}
                            onChange={(e) => setProdPrice(e.target.value)}
                            disabled={prodSaving}
                            required
                          />
                        </div>

                        <div className="mp-field">
                          <label htmlFor="mp-prod-stock" className="mp-label">
                            Stok Tersedia
                          </label>
                          <input
                            id="mp-prod-stock"
                            type="number"
                            className="mp-input"
                            min="0"
                            step="1"
                            placeholder="25"
                            value={prodStock}
                            onChange={(e) => setProdStock(e.target.value)}
                            disabled={prodSaving}
                          />
                        </div>

                        <div className="mp-field">
                          <label htmlFor="mp-prod-sku" className="mp-label">
                            Kode SKU (opsional)
                          </label>
                          <input
                            id="mp-prod-sku"
                            type="text"
                            className="mp-input"
                            placeholder="SM-DNM-001"
                            maxLength={64}
                            value={prodSku}
                            onChange={(e) => setProdSku(e.target.value)}
                            disabled={prodSaving}
                          />
                        </div>
                      </div>

                      <div className="mp-field">
                        <label htmlFor="mp-prod-condition" className="mp-label">
                          Kondisi Barang
                        </label>
                        <select
                          id="mp-prod-condition"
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
                    </section>

                    <section className="mp-panel-card">
                      <h2 className="mp-panel-title">Foto Produk</h2>
                      <div className="mp-field">
                        <label htmlFor="mp-prod-images" className="mp-label">
                          URL Gambar Produk (pisahkan baris baru untuk multi
                          foto)
                        </label>
                        <textarea
                          id="mp-prod-images"
                          className="mp-textarea"
                          placeholder="https://images.unsplash.com/photo-..."
                          value={prodImagesText}
                          onChange={(e) => setProdImagesText(e.target.value)}
                          disabled={prodSaving}
                        />
                      </div>
                      {parsedProductImages.length > 0 && (
                        <div className="mp-img-preview-row">
                          {parsedProductImages.slice(0, 6).map((url, idx) => (
                            <SafeThumb
                              key={`${url}-${idx}`}
                              src={url}
                              alt={`Pratinjau foto ${idx + 1}`}
                              className="mp-img-preview"
                            />
                          ))}
                        </div>
                      )}
                    </section>
                  </div>

                  <div className="mp-stack">
                    <section className="mp-panel-card">
                      <h2 className="mp-panel-title">Publikasi &amp; Kategori</h2>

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
                          <option value="active">
                            Aktif (Tampil di katalog)
                          </option>
                          <option value="draft">Draft (Disembunyikan)</option>
                          <option value="out_of_stock">Stok Habis</option>
                          <option value="archived">Arsip</option>
                        </select>
                      </div>

                      <div className="mp-field">
                        <label htmlFor="mp-prod-category" className="mp-label">
                          Kategori Produk
                        </label>
                        <select
                          id="mp-prod-category"
                          className="mp-select"
                          value={prodCategoryId}
                          onChange={(e) => setProdCategoryId(e.target.value)}
                          disabled={prodSaving}
                        >
                          <option value="">Tanpa Kategori</option>
                          {categories.map((cat) => (
                            <option key={cat.id} value={String(cat.id)}>
                              {cat.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </section>

                    <section className="mp-panel-card">
                      <h2 className="mp-panel-title">Ringkasan</h2>
                      <div>
                        <div className="mp-summary-row">
                          <span>Toko</span>
                          <strong>{shop.shopName}</strong>
                        </div>
                        <div className="mp-summary-row">
                          <span>Harga</span>
                          <strong>
                            {prodPrice && Number(prodPrice) > 0
                              ? formatMoney(Number(prodPrice))
                              : "$0.00"}
                          </strong>
                        </div>
                        <div className="mp-summary-row">
                          <span>Stok</span>
                          <strong>{prodStock || "0"} unit</strong>
                        </div>
                        <div className="mp-summary-row">
                          <span>Status</span>
                          <strong>{productStatusLabel(prodStatus)}</strong>
                        </div>
                      </div>

                      <button
                        type="submit"
                        className="mp-btn-primary"
                        disabled={prodSaving}
                      >
                        {prodSaving
                          ? "Menyimpan..."
                          : editingProductId
                            ? "Simpan Perubahan Produk"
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
                    </section>
                  </div>
                </div>
              </form>
            </>
          )}

          {data && shop && stats && section === "social" && (
            <>
              <header className="mp-page-head">
                <div>
                  <h1 className="mp-page-title">Konten Shoppable &amp; Chat</h1>
                  <p className="mp-page-sub">
                    Pantau performa postingan bertaut produk dan percakapan
                    penawaran dari pembeli.
                  </p>
                </div>
                <Link href="/feed" className="mp-btn-primary">
                  Buat Postingan Produk
                </Link>
              </header>

              <div className="mp-overview-grid">
                <section className="mp-panel-card">
                  <div className="mp-panel-head">
                    <h2 className="mp-panel-title">Postingan Toko Terbaru</h2>
                    <span className="mp-nav-badge">
                      {data.recentPosts.length}
                    </span>
                  </div>
                  {data.recentPosts.length === 0 ? (
                    <p className="mp-empty">
                      Belum ada postingan dari akun merchant ini.
                    </p>
                  ) : (
                    <div className="mp-list">
                      {data.recentPosts.map((post) => (
                        <div key={post.id} className="mp-row-card">
                          <SafeThumb
                            src={post.thumbnailUrl}
                            alt={post.caption || "Postingan toko"}
                            className="mp-thumb"
                          />
                          <div className="mp-row-body">
                            <span className="mp-row-title">
                              {post.caption || "Postingan media"}
                            </span>
                            <span className="mp-row-sub">
                              {post.likesCount} suka - {post.commentsCount}{" "}
                              komentar - {post.taggedProductsCount} produk
                              ditautkan
                            </span>
                          </div>
                          <Link
                            href={`/posts/${encodeURIComponent(post.id)}`}
                            className="mp-mini-btn subtle"
                          >
                            Buka
                          </Link>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="mp-panel-card">
                  <div className="mp-panel-head">
                    <h2 className="mp-panel-title">Chat &amp; Penawaran</h2>
                    <Link href="/chat" className="mp-panel-link">
                      Buka semua chat
                    </Link>
                  </div>
                  {data.recentChats.length === 0 ? (
                    <p className="mp-empty">
                      Belum ada percakapan masuk dari pembeli.
                    </p>
                  ) : (
                    <div className="mp-list">
                      {data.recentChats.map((chat) => (
                        <div key={chat.id} className="mp-row-card">
                          <Avatar
                            avatarUrl={chat.partnerAvatarUrl}
                            label={chat.partnerName}
                            className="mp-thumb"
                          />
                          <div className="mp-row-body">
                            <span className="mp-row-title">
                              {chat.partnerName} (@{chat.partnerUsername})
                            </span>
                            <span className="mp-row-sub">
                              {chat.isOffer && chat.offerAmount !== null
                                ? `Penawaran ${formatMoney(chat.offerAmount)}`
                                : chat.lastMessage || "Percakapan baru"}
                            </span>
                          </div>
                          <Link
                            href={`/chat?conversationId=${encodeURIComponent(chat.id)}`}
                            className="mp-mini-btn subtle"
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
              <header className="mp-page-head">
                <div>
                  <h1 className="mp-page-title">Pengaturan Toko</h1>
                  <p className="mp-page-sub">
                    Ubah nama toko, slug URL, deskripsi, logo, serta banner
                    etalase toko Anda.
                  </p>
                </div>
              </header>

              <div className="mp-form-layout">
                <section className="mp-panel-card">
                  <h2 className="mp-panel-title">Identitas &amp; Tampilan Toko</h2>

                  <div className="mp-store-preview">
                    <SafeThumb
                      src={shopBannerInput.trim() || FALLBACK_IMAGE}
                      alt="Pratinjau banner toko"
                      className="mp-store-preview-banner"
                    />
                    <div className="mp-store-preview-overlay">
                      {shopLogoInput.trim() ? (
                        <img
                          src={shopLogoInput.trim()}
                          alt="Pratinjau logo toko"
                          className="mp-store-preview-logo"
                        />
                      ) : (
                        <span
                          className="mp-store-preview-logo"
                          aria-hidden="true"
                        >
                          {(shopNameInput || shop.shopName || "M")
                            .charAt(0)
                            .toUpperCase()}
                        </span>
                      )}
                      <div>
                        <div style={{ fontWeight: 800, fontSize: "1rem" }}>
                          {shopNameInput.trim() || shop.shopName}
                        </div>
                        <div style={{ fontSize: "0.78rem", opacity: 0.9 }}>
                          socmark.id/shop/
                          {finalizeSlug(shopSlugInput) || shop.slug}
                        </div>
                      </div>
                    </div>
                  </div>

                  {shopFormError && (
                    <div className="mp-status-banner error" role="alert">
                      <span>{shopFormError}</span>
                    </div>
                  )}

                  <form
                    className="mp-form"
                    onSubmit={(e) => void handleSaveShopSettings(e)}
                    noValidate
                  >
                    <div className="mp-field-row">
                      <div className="mp-field">
                        <label htmlFor="mp-shop-name" className="mp-label">
                          Nama Toko
                        </label>
                        <input
                          id="mp-shop-name"
                          type="text"
                          className="mp-input"
                          maxLength={64}
                          value={shopNameInput}
                          onChange={(e) => setShopNameInput(e.target.value)}
                          disabled={shopSaving}
                          required
                        />
                      </div>

                      <div className="mp-field">
                        <label htmlFor="mp-shop-slug" className="mp-label">
                          Slug URL Toko
                        </label>
                        <div className="mp-slug-box">
                          <span className="mp-slug-prefix">
                            socmark.id/shop/
                          </span>
                          <input
                            id="mp-shop-slug"
                            type="text"
                            className="mp-slug-input"
                            maxLength={64}
                            value={shopSlugInput}
                            onChange={(e) =>
                              setShopSlugInput(
                                sanitizeSlugTyping(e.target.value),
                              )
                            }
                            onBlur={() =>
                              setShopSlugInput((prev) => finalizeSlug(prev))
                            }
                            disabled={shopSaving}
                            required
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
                        placeholder="Ceritakan produk unggulan, jam operasional, dan kebijakan pengiriman toko..."
                        maxLength={1000}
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

                    <div className="mp-hero-actions">
                      <button
                        type="submit"
                        className="mp-btn-primary"
                        disabled={shopSaving}
                      >
                        {shopSaving ? "Menyimpan..." : "Simpan Pengaturan Toko"}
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
                  <section className="mp-panel-card">
                    <h2 className="mp-panel-title">Status &amp; Operasional</h2>
                    <div>
                      <div className="mp-summary-row">
                        <span>Status Toko</span>
                        <span className="mp-status-badge active">
                          Terverifikasi
                        </span>
                      </div>
                      <div className="mp-summary-row">
                        <span>Rating Toko</span>
                        <strong>
                          {shop.ratingAvg.toFixed(1)} ({shop.reviewCount} ulasan)
                        </strong>
                      </div>
                      <div className="mp-summary-row">
                        <span>Total Produk</span>
                        <strong>{stats.totalProducts} item</strong>
                      </div>
                      <div className="mp-summary-row">
                        <span>Proteksi Escrow</span>
                        <strong>Aktif</strong>
                      </div>
                    </div>
                  </section>

                  <section className="mp-panel-card">
                    <h2 className="mp-panel-title">Tautan Pengaturan Lain</h2>
                    <Link
                      href="/profile?tab=settings"
                      className="mp-btn-outline"
                    >
                      Edit Profil &amp; Keamanan Akun
                    </Link>
                    <Link
                      href="/onboarding?tab=merchant"
                      className="mp-btn-outline"
                    >
                      Status KYC &amp; Peran Akun
                    </Link>
                  </section>
                </div>
              </div>
            </>
          )}
        </main>
      </div>
      <Footer />
    </div>
  );
}

export default function MerchantPanelPage() {
  return (
    <Suspense
      fallback={
        <div className="mp-shell">
          <main className="mp-gate-wrap">
            <div className="mp-gate-card">
              <h1>Memuat Merchant Panel...</h1>
            </div>
          </main>
          <Footer />
        </div>
      }
    >
      <MerchantWorkspaceInner />
    </Suspense>
  );
}
