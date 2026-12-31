"use client";

import Link from "next/link";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import Footer from "../components/Footer";
import { useAuth } from "../context/AuthContext";
import { aiBotSellerAssist, apiFetch, fetchMerchantDashboard } from "../lib/api";
import "./merchant-product-modal.css";

type SortOrder = "latest" | "price_asc" | "price_desc";
type ProductStatusValue = "active" | "draft" | "out_of_stock" | "archived";

const PRODUCT_STATUS_OPTIONS: { value: ProductStatusValue; label: string }[] = [
  { value: "active", label: "Active (Visible in catalog)" },
  { value: "draft", label: "Draft" },
  { value: "out_of_stock", label: "Out of stock" },
  { value: "archived", label: "Archived" },
];

function toProductStatus(status?: string | null): ProductStatusValue {
  if (status === "active" || status === "draft" || status === "out_of_stock" || status === "archived") {
    return status;
  }
  return "active";
}

function parseImageUrls(raw: string): { urls: string[]; invalid: string | null } {
  const urls = raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const invalid = urls.find((u) => !/^https?:\/\//i.test(u) && !u.startsWith("/")) ?? null;
  return { urls, invalid };
}

function formatMutationError(status: number, body: { message?: string | string[] } | null, fallback: string) {
  if (status === 401) return "Session expired. Please sign in again.";
  if (status === 403) return "You do not have permission to manage this product.";
  if (status === 404) return "Product not found or already removed.";
  const msg = Array.isArray(body?.message) ? body.message.join(", ") : body?.message;
  return msg || fallback;
}

const SORT_OPTIONS: { value: SortOrder; label: string }[] = [
  { value: "latest", label: "Featured" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
];

const FALLBACK_IMAGE =
  "https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=800&q=80";

function resolveImageUrl(url?: string | null): string {
  const trimmed = url?.trim();
  if (!trimmed) return FALLBACK_IMAGE;
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://") || trimmed.startsWith("/")) {
    return trimmed;
  }
  return FALLBACK_IMAGE;
}

interface ApiProductImage {
  id: string;
  imageUrl: string;
  altText?: string | null;
  sortOrder?: number | null;
}

interface ApiProductVariant {
  id: string;
  variantName: string;
  priceAdjustment?: number | string | null;
  inventoryQuantity: number;
  isActive?: boolean | null;
}

interface ApiProduct {
  id: string;
  title: string;
  name?: string;
  slug: string;
  description: string;
  status?: string;
  basePrice: number | string;
  currency?: string | null;
  condition?: string;
  category?: { id: number; name: string; slug: string } | null;
  images?: ApiProductImage[];
  variants?: ApiProductVariant[];
  shop?: {
    id: string;
    ownerId?: string | null;
    shopName: string;
    slug: string;
    ratingAvg?: number | string | null;
    reviewCount?: number | null;
  } | null;
}

interface ProductsResponse {
  data: ApiProduct[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

function formatPrice(amount: number | string, currency = "USD") {
  const numeric = Number(amount);
  const safeAmount = Number.isFinite(numeric) ? numeric : 0;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency || "USD",
      maximumFractionDigits: 2,
    }).format(safeAmount);
  } catch {
    return `$${safeAmount.toFixed(2)}`;
  }
}

function ProductsPageContent({
  initialQuery,
  initialShop,
}: {
  initialQuery: string;
  initialShop: string;
}) {
  const { status: authStatus, activeRole, user } = useAuth();
  const isMerchant = authStatus === "authenticated" && activeRole === "merchant";
  const currentUserId = user?.id ?? null;

  const [products, setProducts] = useState<ApiProduct[]>([]);
  const [meta, setMeta] = useState({ page: 1, limit: 12, total: 0, totalPages: 1 });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [myShopOnly, setMyShopOnly] = useState(false);
  const [merchantCategories, setMerchantCategories] = useState<Array<{ id: number; name: string }>>([]);
  const categoriesLoadedRef = useRef(false);

  const loadMerchantCategories = useCallback(() => {
    if (!isMerchant || categoriesLoadedRef.current) return;
    categoriesLoadedRef.current = true;
    void fetchMerchantDashboard()
      .then((res) => {
        if (Array.isArray(res.categories)) {
          setMerchantCategories(res.categories.map((c) => ({ id: c.id, name: c.name })));
        }
      })
      .catch(() => {
        categoriesLoadedRef.current = false;
      });
  }, [isMerchant]);

  const [showProductModal, setShowProductModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ApiProduct | null>(null);
  const [newName, setNewName] = useState("");
  const [newPrice, setNewPrice] = useState("");
  const [newCategoryId, setNewCategoryId] = useState("");
  const [newImagesText, setNewImagesText] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newStatus, setNewStatus] = useState<ProductStatusValue>("active");
  const [saving, setSaving] = useState(false);
  const [draftingAi, setDraftingAi] = useState(false);
  const [formError, setFormError] = useState("");

  const [archivingProduct, setArchivingProduct] = useState<ApiProduct | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [archiveError, setArchiveError] = useState("");
  const [toast, setToast] = useState("");

  const effectiveMyShopOnly = isMerchant && myShopOnly;
  const canManageProduct = useCallback(
    (product: ApiProduct) =>
      Boolean(isMerchant && currentUserId && product.shop?.ownerId === currentUserId),
    [isMerchant, currentUserId],
  );

  const [activeCategory, setActiveCategory] = useState("All");
  const [search, setSearch] = useState(initialQuery);
  const [debouncedSearch, setDebouncedSearch] = useState(initialQuery.trim());
  const [sortOrder, setSortOrder] = useState<SortOrder>("latest");

  const isModalOpen = showProductModal || Boolean(archivingProduct);

  useEffect(() => {
    if (!isModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (archivingProduct && !archiving) setArchivingProduct(null);
      else if (showProductModal && !saving) setShowProductModal(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isModalOpen, showProductModal, saving, archivingProduct, archiving]);
  const [isSortOpen, setIsSortOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const sortContainerRef = useRef<HTMLDivElement>(null);
  const sortButtonRef = useRef<HTMLButtonElement>(null);

  const activeSortOption =
    SORT_OPTIONS.find((option) => option.value === sortOrder) ?? SORT_OPTIONS[0];
  const activeSortIndex = SORT_OPTIONS.findIndex((option) => option.value === sortOrder);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
      setActiveCategory("All");
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!isSortOpen) return;

    function handlePointerDown(event: PointerEvent) {
      if (sortContainerRef.current && !sortContainerRef.current.contains(event.target as Node)) {
        setIsSortOpen(false);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [isSortOpen]);

  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function loadProducts() {
      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: "12",
          sort: sortOrder,
        });
        if (debouncedSearch) {
          params.set("search", debouncedSearch);
        }
        if (effectiveMyShopOnly && currentUserId) {
          params.set("ownerId", currentUserId);
        } else if (initialShop) {
          params.set("shop", initialShop);
        }

        const res = await apiFetch(`/api/v1/products?${params.toString()}`, { cache: "no-store" });
        const payload = (await res.json().catch(() => null)) as
          | ProductsResponse
          | { message?: string | string[] }
          | null;

        if (!res.ok) {
          const msg =
            payload && "message" in payload
              ? Array.isArray(payload.message)
                ? payload.message.join(", ")
                : payload.message
              : `Failed to load products (${res.status})`;
          throw new Error(msg || "Failed to load products.");
        }

        if (cancelled) return;
        const typed = payload as ProductsResponse;
        setProducts(Array.isArray(typed?.data) ? typed.data : []);
        setMeta(
          typed?.meta ?? {
            page,
            limit: 12,
            total: Array.isArray(typed?.data) ? typed.data.length : 0,
            totalPages: 1,
          },
        );
        setError("");
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : "Unable to load products from the backend server.",
        );
        setProducts([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadProducts();
    return () => {
      cancelled = true;
    };
  }, [page, sortOrder, debouncedSearch, initialShop, reloadNonce, effectiveMyShopOnly, currentUserId]);

  const fetchProducts = useCallback(() => {
    setLoading(true);
    setError("");
    setReloadNonce((n) => n + 1);
  }, []);

  function openSortMenu(initialIndex = activeSortIndex >= 0 ? activeSortIndex : 0) {
    setHighlightedIndex(initialIndex);
    setIsSortOpen(true);
  }

  function selectSortOption(value: SortOrder) {
    setSortOrder(value);
    setPage(1);
    setActiveCategory("All");
    setIsSortOpen(false);
    sortButtonRef.current?.focus();
  }

  function handleSortKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!isSortOpen) {
      if (
        event.key === "ArrowDown" ||
        event.key === "ArrowUp" ||
        event.key === "Enter" ||
        event.key === " "
      ) {
        event.preventDefault();
        openSortMenu();
      }
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      setIsSortOpen(false);
      sortButtonRef.current?.focus();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % SORT_OPTIONS.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlightedIndex((prev) => (prev - 1 + SORT_OPTIONS.length) % SORT_OPTIONS.length);
    } else if (event.key === "Home") {
      event.preventDefault();
      setHighlightedIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setHighlightedIndex(SORT_OPTIONS.length - 1);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      selectSortOption(SORT_OPTIONS[highlightedIndex].value);
    } else if (event.key === "Tab") {
      setIsSortOpen(false);
    }
  }

  const categories = useMemo(() => {
    const names = products
      .map((product) => product.category?.name)
      .filter((name): name is string => Boolean(name));
    return ["All", ...new Set(names)];
  }, [products]);

  const effectiveCategory = categories.includes(activeCategory) ? activeCategory : "All";

  const availableCategories = useMemo(() => {
    const map = new Map<number, string>();
    for (const cat of merchantCategories) map.set(cat.id, cat.name);
    for (const product of products) {
      if (product.category?.id && product.category?.name) {
        map.set(product.category.id, product.category.name);
      }
    }
    if (editingProduct?.category?.id && editingProduct.category.name) {
      map.set(editingProduct.category.id, editingProduct.category.name);
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [merchantCategories, products, editingProduct]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  async function handleDraftDescription() {
    if (!newName.trim() || draftingAi) return;
    setDraftingAi(true);
    setFormError("");
    try {
      const res = await aiBotSellerAssist({
        mode: "product_description",
        productTitle: newName.trim(),
        prompt: newDescription.trim() || `Create a concise marketplace description for ${newName.trim()}.`,
      });
      setNewDescription(res.draft);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to draft description.");
    } finally {
      setDraftingAi(false);
    }
  }

  function openAddModal() {
    loadMerchantCategories();
    setEditingProduct(null);
    setNewName("");
    setNewPrice("");
    setNewCategoryId("");
    setNewImagesText("");
    setNewDescription("");
    setNewStatus("active");
    setFormError("");
    setShowProductModal(true);
  }

  function openEditModal(product: ApiProduct) {
    loadMerchantCategories();
    setEditingProduct(product);
    setNewName(product.name || product.title || "");
    setNewPrice(String(Number(product.basePrice ?? 0)));
    setNewCategoryId(product.category?.id ? String(product.category.id) : "");
    setNewImagesText((product.images ?? []).map((img) => img.imageUrl).filter(Boolean).join("\n"));
    setNewDescription(product.description ?? "");
    setNewStatus(toProductStatus(product.status));
    setFormError("");
    setShowProductModal(true);
  }

  async function handleSaveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;

    const trimmedName = newName.trim();
    const trimmedDescription = newDescription.trim();
    const parsedPrice = Number(newPrice);
    if (!trimmedName || !trimmedDescription) {
      setFormError("Product name and description are required.");
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0.01 || parsedPrice > 99999999.99) {
      setFormError("Enter a valid price greater than 0.");
      return;
    }

    const { urls: imageUrls, invalid } = parseImageUrls(newImagesText);
    if (invalid) {
      setFormError("Image URLs must start with http://, https://, or /.");
      return;
    }

    const isEditing = Boolean(editingProduct);
    setSaving(true);
    setFormError("");
    try {
      const payload: Record<string, unknown> = {
        name: trimmedName,
        description: trimmedDescription,
        basePrice: Math.round(parsedPrice * 100) / 100,
        status: newStatus,
        ...(isEditing
          ? { categoryId: newCategoryId ? Number(newCategoryId) : null }
          : newCategoryId
            ? { categoryId: Number(newCategoryId) }
            : {}),
        ...(isEditing || imageUrls.length > 0 ? { images: imageUrls } : {}),
      };

      const res = await apiFetch(
        isEditing ? `/api/v1/products/${encodeURIComponent(editingProduct!.id)}` : "/api/v1/products",
        { method: isEditing ? "PUT" : "POST", body: JSON.stringify(payload) },
      );
      const body = (await res.json().catch(() => null)) as ApiProduct | { message?: string | string[] } | null;

      if (!res.ok) {
        if (isEditing && res.status === 404) {
          setProducts((prev) => prev.filter((item) => item.id !== editingProduct!.id));
          void fetchProducts();
        }
        throw new Error(
          formatMutationError(
            res.status,
            body && "message" in body ? body : null,
            isEditing ? "Failed to update product." : "Failed to create product.",
          ),
        );
      }

      const savedStatus = toProductStatus((body as ApiProduct | null)?.status ?? newStatus);
      setShowProductModal(false);
      if (isEditing) {
        const updatedId = editingProduct!.id;
        setEditingProduct(null);
        setProducts((prev) =>
          savedStatus !== "active"
            ? prev.filter((item) => item.id !== updatedId)
            : prev.map((item) => (item.id === updatedId ? { ...item, ...(body as ApiProduct) } : item)),
        );
        setToast(
          savedStatus === "active"
            ? `Product "${trimmedName}" updated.`
            : `Product "${trimmedName}" saved as ${savedStatus.replace("_", " ")}.`,
        );
      } else {
        setToast(
          savedStatus === "draft"
            ? `Product "${trimmedName}" saved as draft.`
            : `Product "${trimmedName}" published.`,
        );
      }
      void fetchProducts();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to save product.");
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmArchive() {
    if (!archivingProduct || archiving) return;
    const target = archivingProduct;
    setArchiving(true);
    setArchiveError("");
    try {
      const res = await apiFetch(`/api/v1/products/${encodeURIComponent(target.id)}`, {
        method: "DELETE",
      });
      const body = (await res.json().catch(() => null)) as { message?: string | string[] } | null;
      if (!res.ok) {
        if (res.status === 404) {
          setProducts((prev) => prev.filter((item) => item.id !== target.id));
          void fetchProducts();
        }
        throw new Error(formatMutationError(res.status, body, "Failed to archive product."));
      }

      setArchivingProduct(null);
      setProducts((prev) => prev.filter((item) => item.id !== target.id));
      setMeta((prev) => ({ ...prev, total: Math.max(0, prev.total - 1) }));
      setToast(`Product "${target.name || target.title}" archived.`);
      void fetchProducts();
    } catch (err) {
      setArchiveError(err instanceof Error ? err.message : "Failed to archive product.");
    } finally {
      setArchiving(false);
    }
  }

  const visibleProducts = useMemo(() => {
    if (effectiveCategory === "All") return products;
    return products.filter((product) => product.category?.name === effectiveCategory);
  }, [products, effectiveCategory]);

  const activeShopName =
    initialShop && products.length > 0
      ? products[0].shop?.shopName || initialShop
      : initialShop;

  return (
    <div className="feed-page-body min-h-screen flex flex-col">
      <main className="all-products-page">
        <header className="all-products-heading">
          <div>
            <span className="all-products-eyebrow">
              {initialShop ? "Storefront Catalog" : "The SocMark edit"}
            </span>
            <h1>{initialShop ? activeShopName : "Shop all products"}</h1>
            <p>
              {initialShop
                ? `Showing active catalog from @${initialShop}.`
                : "Discover pieces selected by creators and independent shops."}
            </p>
            {initialShop && (
              <div style={{ marginTop: 10 }}>
                <Link
                  href="/products"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    minHeight: 36,
                    padding: "0 12px",
                    borderRadius: 999,
                    border: "1px solid #d1d5db",
                    background: "#ffffff",
                    color: "#111827",
                    fontSize: 13,
                    fontWeight: 600,
                    textDecoration: "none",
                  }}
                >
                  Lihat Semua Produk Marketplace
                </Link>
              </div>
            )}
          </div>
          <div className="mpm-header-actions">
            {isMerchant && (
              <>
                <button
                  type="button"
                  className={`mpm-filter-toggle ${effectiveMyShopOnly ? "is-active" : ""}`}
                  aria-pressed={effectiveMyShopOnly}
                  onClick={() => {
                    setLoading(true);
                    setMyShopOnly((prev) => !prev);
                    setPage(1);
                    setActiveCategory("All");
                  }}
                >
                  <span>My Shop Only</span>
                </button>
                <button type="button" className="mpm-add-btn" onClick={openAddModal}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                  <span>Add Product</span>
                </button>
              </>
            )}
            <span className="all-products-count" aria-live="polite">
              {loading
                ? "Loading..."
                : `${visibleProducts.length} ${visibleProducts.length === 1 ? "item" : "items"}`}
            </span>
          </div>
        </header>

        <div className="all-products-controls">
          <input
            className="all-products-search"
            type="search"
            placeholder="Search products by title or description"
            aria-label="Search products by title or description"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <div
            ref={sortContainerRef}
            className={`all-products-sort-dropdown ${isSortOpen ? "is-open" : ""}`}
            onKeyDown={handleSortKeyDown}
          >
            <button
              ref={sortButtonRef}
              id="all-products-sort"
              type="button"
              className="all-products-sort-trigger"
              aria-haspopup="listbox"
              aria-expanded={isSortOpen}
              aria-controls="all-products-sort-listbox"
              aria-label={`Sort by: ${activeSortOption.label}`}
              onClick={() => (isSortOpen ? setIsSortOpen(false) : openSortMenu())}
            >
              <span className="all-products-sort-label">Sort by</span>
              <span className="all-products-sort-value">{activeSortOption.label}</span>
              <svg
                className="all-products-sort-chevron"
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M4 6L8 10L12 6"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>

            {isSortOpen && (
              <ul
                id="all-products-sort-listbox"
                role="listbox"
                aria-label="Sort products"
                className="all-products-sort-menu"
              >
                {SORT_OPTIONS.map((option, index) => {
                  const isSelected = option.value === sortOrder;
                  const isHighlighted = index === highlightedIndex;
                  return (
                    <li
                      key={option.value}
                      role="option"
                      aria-selected={isSelected}
                      className={`all-products-sort-option ${isSelected ? "is-selected" : ""} ${
                        isHighlighted ? "is-highlighted" : ""
                      }`}
                      onMouseEnter={() => setHighlightedIndex(index)}
                      onClick={() => selectSortOption(option.value)}
                    >
                      <span>{option.label}</span>
                      {isSelected && (
                        <svg
                          className="all-products-sort-check"
                          width="15"
                          height="15"
                          viewBox="0 0 16 16"
                          fill="none"
                          aria-hidden="true"
                        >
                          <path
                            d="M3.5 8.5L6.5 11.5L12.5 4.5"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        <nav className="all-products-categories" aria-label="Filter by category">
          {categories.map((category) => (
            <button
              key={category}
              type="button"
              className={`all-products-category ${effectiveCategory === category ? "active" : ""}`}
              onClick={() => setActiveCategory(category)}
              aria-pressed={effectiveCategory === category}
            >
              {category}
            </button>
          ))}
        </nav>

        {error && (
          <div
            role="alert"
            className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#fecaca] bg-[#fef2f2] px-4 py-3 text-sm text-[#b91c1c]"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void fetchProducts()}
              className="rounded-lg bg-[#b91c1c] px-3 py-1.5 text-xs font-semibold text-white"
            >
              Try again
            </button>
          </div>
        )}

        <section className="all-products-grid" aria-label="All products" aria-busy={loading}>
          {loading ? (
            Array.from({ length: 8 }).map((_, index) => (
              <div
                key={index}
                className="all-products-card animate-pulse"
                aria-hidden="true"
              >
                <div className="h-[220px] w-full bg-[#e5e7eb]" />
                <div className="all-products-card-copy space-y-2.5">
                  <div className="h-3 w-20 rounded bg-[#e5e7eb]" />
                  <div className="h-4 w-4/5 rounded bg-[#e5e7eb]" />
                  <div className="h-3 w-1/2 rounded bg-[#f3f4f6]" />
                  <div className="h-4 w-24 rounded bg-[#e5e7eb]" />
                </div>
              </div>
            ))
          ) : visibleProducts.length > 0 ? (
            visibleProducts.map((product) => {
              const title = product.name || product.title;
              const coverImage = resolveImageUrl(product.images?.[0]?.imageUrl);
              const categoryName = product.category?.name || "General";
              const sellerName = product.shop?.shopName || "SocMark Shop";
              const rating = Number(product.shop?.ratingAvg ?? 5).toFixed(1);
              const reviewCount = product.shop?.reviewCount ?? 0;
              const activeVariants = (product.variants ?? []).filter(
                (variant) => variant.isActive !== false,
              );
              const totalStock =
                activeVariants.length > 0
                  ? activeVariants.reduce((sum, variant) => sum + (variant.inventoryQuantity ?? 0), 0)
                  : null;

              const isOwned = canManageProduct(product);

              return (
                <article className="all-products-card mpm-product-card" key={product.id}>
                  <Link
                    className="mpm-card-link"
                    href={`/products/${encodeURIComponent(product.slug || product.id)}`}
                  >
                    <Image
                      className="all-products-card-image"
                      src={coverImage}
                      alt={title}
                      width={800}
                      height={600}
                      unoptimized
                    />
                    <div className="all-products-card-copy">
                      <div className="mpm-card-meta-row">
                        <span className="all-products-card-category">{categoryName}</span>
                        {isOwned && <span className="mpm-own-badge">My Shop</span>}
                      </div>
                      <h2>{title}</h2>
                      <p className="all-products-seller">By {sellerName}</p>
                      <div className="all-products-card-price">
                        <strong>{formatPrice(product.basePrice, product.currency || "USD")}</strong>
                        {totalStock !== null && (
                          <span className="text-xs font-medium text-[#6b7280]">
                            {totalStock > 0 ? `${totalStock} in stock` : "Out of stock"}
                          </span>
                        )}
                      </div>
                      <p className="all-products-rating">
                        {reviewCount > 0 ? (
                          <>
                            <svg
                              width="13"
                              height="13"
                              viewBox="0 0 24 24"
                              fill="currentColor"
                              aria-hidden="true"
                              style={{ display: "inline-block", verticalAlign: "-2px", marginRight: "3px" }}
                            >
                              <path d="M12 2.5 15 8.5l6.6.9-4.8 4.7 1.1 6.6L12 17.5 6.1 20.7l1.1-6.6-4.8-4.7 6.6-.9Z" />
                            </svg>
                            {rating} · {reviewCount}{" "}
                            {reviewCount === 1 ? "review" : "reviews"}
                          </>
                        ) : (
                          "No reviews yet"
                        )}
                      </p>
                    </div>
                  </Link>
                  {isOwned && (
                    <div className="mpm-card-actions">
                      <button type="button" className="mpm-card-edit-btn" onClick={() => openEditModal(product)}>
                        Edit
                      </button>
                      <button
                        type="button"
                        className="mpm-card-archive-btn"
                        onClick={() => {
                          setArchiveError("");
                          setArchivingProduct(product);
                        }}
                      >
                        Archive
                      </button>
                    </div>
                  )}
                </article>
              );
            })
          ) : (
            <p className="all-products-empty">
              {error
                ? "Could not display products right now."
                : effectiveMyShopOnly
                  ? "No active products from your shop match this filter."
                  : "No products match your search."}
            </p>
          )}
        </section>

        {!loading && meta.totalPages > 1 && (
          <nav
            aria-label="Products pagination"
            className="mt-8 flex items-center justify-center gap-3 text-sm"
          >
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => {
                setPage((current) => Math.max(1, current - 1));
                setActiveCategory("All");
              }}
              className="rounded-lg border border-[#d1d5db] bg-white px-4 py-2 font-semibold text-[#111827] disabled:opacity-40"
            >
              Previous
            </button>
            <span className="text-xs font-medium text-[#6b7280]">
              Page {meta.page} of {meta.totalPages} ({meta.total} products)
            </span>
            <button
              type="button"
              disabled={page >= meta.totalPages}
              onClick={() => {
                setPage((current) => current + 1);
                setActiveCategory("All");
              }}
              className="rounded-lg border border-[#d1d5db] bg-white px-4 py-2 font-semibold text-[#111827] disabled:opacity-40"
            >
              Next
            </button>
          </nav>
        )}
      </main>
      <Footer />

      {showProductModal && (
        <div
          className="mpm-backdrop"
          onMouseDown={(event) => {
            if (!saving && event.target === event.currentTarget) {
              setShowProductModal(false);
            }
          }}
        >
          <section
            className="mpm-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="mpm-title"
          >
            <header className="mpm-dialog-header">
              <h2 id="mpm-title">{editingProduct ? "Edit Product" : "Add New Product"}</h2>
              <button
                type="button"
                className="mpm-close-btn"
                aria-label="Close modal"
                disabled={saving}
                onClick={() => setShowProductModal(false)}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </header>

            <form className="mpm-form" onSubmit={handleSaveProduct}>
              {formError && <div className="mpm-error" role="alert">{formError}</div>}

              <div className="mpm-field">
                <label htmlFor="mpm-name" className="mpm-label">Product Name</label>
                <input
                  id="mpm-name"
                  type="text"
                  className="mpm-input"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Heavyweight Cotton Hoodie"
                  maxLength={160}
                  disabled={saving}
                  required
                />
              </div>

              <div className="mpm-field-row">
                <div className="mpm-field">
                  <label htmlFor="mpm-price" className="mpm-label">Base Price (USD)</label>
                  <input
                    id="mpm-price"
                    type="number"
                    className="mpm-input"
                    value={newPrice}
                    onChange={(e) => setNewPrice(e.target.value)}
                    placeholder="49.99"
                    min="0.01"
                    step="0.01"
                    disabled={saving}
                    required
                  />
                </div>
                <div className="mpm-field">
                  <label htmlFor="mpm-status" className="mpm-label">Status</label>
                  <select
                    id="mpm-status"
                    className="mpm-select"
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value as ProductStatusValue)}
                    disabled={saving}
                  >
                    {(editingProduct ? PRODUCT_STATUS_OPTIONS : PRODUCT_STATUS_OPTIONS.slice(0, 2)).map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {availableCategories.length > 0 && (
                <div className="mpm-field">
                  <label htmlFor="mpm-category" className="mpm-label">Category (optional)</label>
                  <select
                    id="mpm-category"
                    className="mpm-select"
                    value={newCategoryId}
                    onChange={(e) => setNewCategoryId(e.target.value)}
                    disabled={saving}
                  >
                    <option value="">Uncategorized</option>
                    {availableCategories.map((cat) => (
                      <option key={cat.id} value={String(cat.id)}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="mpm-field">
                <label htmlFor="mpm-image" className="mpm-label">Image URLs (one per line)</label>
                <textarea
                  id="mpm-image"
                  className="mpm-textarea mpm-textarea-sm"
                  value={newImagesText}
                  onChange={(e) => setNewImagesText(e.target.value)}
                  placeholder="https://images.unsplash.com/..."
                  disabled={saving}
                />
              </div>

              <div className="mpm-field">
                <div className="mpm-label-row">
                  <label htmlFor="mpm-desc" className="mpm-label">Description</label>
                  <button
                    type="button"
                    className="mpm-ai-btn"
                    disabled={!newName.trim() || draftingAi || saving}
                    onClick={() => void handleDraftDescription()}
                  >
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M12 3l1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3L12 3Z" />
                    </svg>
                    <span>{draftingAi ? "Drafting..." : "Draft with AI"}</span>
                  </button>
                </div>
                <textarea
                  id="mpm-desc"
                  className="mpm-textarea"
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Describe materials, fit, and highlights..."
                  disabled={saving}
                  required
                />
              </div>

              <div className="mpm-actions">
                <button
                  type="button"
                  className="mpm-btn-secondary"
                  disabled={saving}
                  onClick={() => setShowProductModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="mpm-btn-primary"
                  disabled={saving}
                >
                  {saving ? "Saving..." : editingProduct ? "Save Changes" : "Publish Product"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {archivingProduct && (
        <div
          className="mpm-backdrop"
          onMouseDown={(event) => {
            if (!archiving && event.target === event.currentTarget) {
              setArchivingProduct(null);
            }
          }}
        >
          <section
            className="mpm-dialog mpm-dialog-confirm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="mpm-archive-title"
          >
            <header className="mpm-dialog-header">
              <h2 id="mpm-archive-title">Archive Product?</h2>
              <button
                type="button"
                className="mpm-close-btn"
                aria-label="Close modal"
                disabled={archiving}
                onClick={() => setArchivingProduct(null)}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </header>
            <div className="mpm-confirm-body">
              {archiveError && <div className="mpm-error" role="alert">{archiveError}</div>}
              <p className="mpm-confirm-copy">
                Archive <strong>{archivingProduct.name || archivingProduct.title}</strong>? This
                removes it from the active catalog.
              </p>
              <div className="mpm-actions">
                <button
                  type="button"
                  className="mpm-btn-secondary"
                  disabled={archiving}
                  onClick={() => setArchivingProduct(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="mpm-btn-danger"
                  disabled={archiving}
                  onClick={() => void handleConfirmArchive()}
                >
                  {archiving ? "Archiving..." : "Archive Product"}
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {toast && (
        <div className="mpm-toast" role="status">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m5 12 4 4L19 6" />
          </svg>
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}

function ProductsRoute() {
  const searchParams = useSearchParams();
  const initialQuery = searchParams.get("q") ?? "";
  const initialShop = (searchParams.get("shop") ?? "").trim();
  return (
    <ProductsPageContent
      key={`${initialQuery}:${initialShop}`}
      initialQuery={initialQuery}
      initialShop={initialShop}
    />
  );
}

export default function ProductsPage() {
  return (
    <Suspense fallback={<div className="feed-page-body min-h-screen" />}>
      <ProductsRoute />
    </Suspense>
  );
}
