"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Footer from "../../components/Footer";
import { useAuth } from "../../context/AuthContext";
import { useCart } from "../../context/CartContext";
import {
  aiBotSellerAssist,
  apiFetch,
  createConversation,
  fetchMerchantDashboard,
  sendConversationMessage,
} from "../../lib/api";
import { Icon } from "./ProductDetailIcons";
import type { ProductInfoTab } from "./productTypes";
import "../merchant-product-modal.css";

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

function formatMutationError(status: number, body: { message?: string | string[] } | null, fallback: string) {
  if (status === 401) return "Session expired. Please sign in again.";
  if (status === 403) return "You do not have permission to manage this product.";
  if (status === 404) return "Product not found or already removed.";
  const msg = Array.isArray(body?.message) ? body.message.join(", ") : body?.message;
  return msg || fallback;
}

const infoTabs: ProductInfoTab[] = ["Overview", "Specifications", "Reviews", "Shipping"];
const FALLBACK_IMAGE =
  "https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=1200&q=80";
const WISHLIST_STORAGE_KEY = "socmark_wishlist_products";

interface StoredWishlistProduct {
  id: string;
  slug: string;
  name: string;
  price: number;
  image: string;
  sellerName: string;
}

function readWishlistProducts(): StoredWishlistProduct[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(WISHLIST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is StoredWishlistProduct =>
        Boolean(entry) &&
        typeof entry === "object" &&
        typeof (entry as StoredWishlistProduct).id === "string",
    );
  } catch {
    return [];
  }
}

function writeWishlistProducts(items: StoredWishlistProduct[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(items));
  } catch {
    void 0;
  }
}

function resolveImageUrl(url?: string | null): string | null {
  const trimmed = url?.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://") || trimmed.startsWith("/")) {
    return trimmed;
  }
  return null;
}

interface ApiProductImage {
  id: string;
  imageUrl: string;
  altText?: string | null;
  sortOrder?: number | null;
}

interface ApiProductVariant {
  id: string;
  sku?: string | null;
  variantName: string;
  attributes?: Record<string, string> | null;
  priceAdjustment?: number | string | null;
  inventoryQuantity: number;
  isActive?: boolean | null;
}

interface ApiProductShop {
  id: string;
  ownerId?: string | null;
  shopName: string;
  slug: string;
  description?: string | null;
  logoUrl?: string | null;
  ratingAvg?: number | string | null;
  reviewCount?: number | null;
  owner?: {
    username: string;
  } | null;
}

interface ApiProductDetail {
  id: string;
  shopId: string;
  title: string;
  name?: string;
  slug: string;
  description: string;
  condition?: string;
  status: string;
  basePrice: number | string;
  currency?: string | null;
  hasVariants?: boolean | null;
  category?: { id: number; name: string; slug: string } | null;
  images?: ApiProductImage[];
  variants?: ApiProductVariant[];
  shop?: ApiProductShop | null;
}

function formatPrice(amount: number, currency = "USD") {
  const safe = Number.isFinite(amount) ? amount : 0;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency || "USD",
      maximumFractionDigits: 2,
    }).format(safe);
  } catch {
    return `$${safe.toFixed(2)}`;
  }
}

function formatCondition(condition?: string) {
  if (!condition) return "Brand new";
  return condition
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function getInitials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "SM"
  );
}

export default function ProductDetailPage() {
  return (
    <Suspense
      fallback={
        <main className="product-detail-page" aria-busy="true">
          Loading product details...
        </main>
      }
    >
      <ProductDetailRoute />
    </Suspense>
  );
}

function ProductDetailRoute() {
  const { id: productId } = useParams<{ id: string }>();
  return <ProductDetailView key={productId} productId={productId} />;
}

function ProductDetailView({ productId }: { productId: string }) {
  const router = useRouter();
  const { status: authStatus, activeRole, user } = useAuth();
  const { addCartItem } = useCart();

  const [product, setProduct] = useState<ApiProductDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);

  const [activeImage, setActiveImage] = useState(0);
  const [selectedVariantId, setSelectedVariantId] = useState<string>("");
  const [quantity, setQuantity] = useState(1);
  const [activeTab, setActiveTab] = useState<ProductInfoTab>("Overview");
  const [addingToCart, setAddingToCart] = useState(false);
  const [guestCartPrompt, setGuestCartPrompt] = useState(false);
  const [offerOpen, setOfferOpen] = useState(false);
  const [offerAmount, setOfferAmount] = useState("");
  const [offerError, setOfferError] = useState("");
  const [sendingOffer, setSendingOffer] = useState(false);
  const [toast, setToast] = useState("");
  const [isWishlisted, setIsWishlisted] = useState(false);

  const [merchantCategories, setMerchantCategories] = useState<Array<{ id: number; name: string }>>([]);
  const categoriesLoadedRef = useRef(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({
    name: "",
    price: "",
    categoryId: "",
    status: "active" as ProductStatusValue,
    imagesText: "",
    description: "",
  });
  const [savingEdit, setSavingEdit] = useState(false);
  const [draftingAi, setDraftingAi] = useState(false);
  const [editError, setEditError] = useState("");
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [archiveError, setArchiveError] = useState("");

  const [reloadNonce, setReloadNonce] = useState(0);
  const isMerchant = authStatus === "authenticated" && activeRole === "merchant";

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

  useEffect(() => {
    let cancelled = false;

    async function loadProduct() {
      try {
        const res = await apiFetch(`/api/v1/products/${encodeURIComponent(productId)}`, {
          cache: "no-store",
        });
        const payload = (await res.json().catch(() => null)) as
          | ApiProductDetail
          | { message?: string | string[] }
          | null;

        if (cancelled) return;

        if (res.status === 404) {
          setNotFound(true);
          setProduct(null);
          setError("");
          return;
        }

        if (!res.ok) {
          const msg =
            payload && "message" in payload
              ? Array.isArray(payload.message)
                ? payload.message.join(", ")
                : payload.message
              : `Failed to load product (${res.status})`;
          throw new Error(msg || "Failed to load product details.");
        }

        const detail = payload as ApiProductDetail;
        setProduct(detail);
        setNotFound(false);
        setError("");
        setActiveImage(0);
        setQuantity(1);

        const activeVariants = (detail.variants ?? []).filter((v) => v.isActive !== false);
        const firstInStock =
          activeVariants.find((v) => (v.inventoryQuantity ?? 0) > 0) ?? activeVariants[0];
        setSelectedVariantId(firstInStock?.id ?? "");
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Unable to load product details.");
        setProduct(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadProduct();
    return () => {
      cancelled = true;
    };
  }, [productId, reloadNonce]);

  const fetchProduct = useCallback(() => {
    setLoading(true);
    setError("");
    setNotFound(false);
    setReloadNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    const currentId = product?.id;
    if (!currentId) return;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      const saved = readWishlistProducts();
      setIsWishlisted(saved.some((entry) => entry.id === currentId));
    });
    return () => {
      cancelled = true;
    };
  }, [product?.id]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 3000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const isAnyModalOpen = offerOpen || editOpen || archiveOpen;

  useEffect(() => {
    if (!isAnyModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (archiveOpen && !archiving) setArchiveOpen(false);
      else if (editOpen && !savingEdit) setEditOpen(false);
      else if (offerOpen) setOfferOpen(false);
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [isAnyModalOpen, offerOpen, editOpen, savingEdit, archiveOpen, archiving]);

  const productCategory = product?.category ?? null;
  const availableCategories = useMemo(() => {
    const map = new Map<number, string>();
    for (const cat of merchantCategories) map.set(cat.id, cat.name);
    if (productCategory?.id && productCategory.name) {
      map.set(productCategory.id, productCategory.name);
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [merchantCategories, productCategory]);

  const activeVariants = useMemo(
    () => (product?.variants ?? []).filter((variant) => variant.isActive !== false),
    [product],
  );

  const selectedVariant = useMemo(
    () => activeVariants.find((variant) => variant.id === selectedVariantId) ?? null,
    [activeVariants, selectedVariantId],
  );

  const images = useMemo(() => {
    const urls = (product?.images ?? [])
      .map((img) => resolveImageUrl(img.imageUrl))
      .filter((url): url is string => Boolean(url));
    return urls.length > 0 ? urls : [FALLBACK_IMAGE];
  }, [product]);

  const basePrice = Number(product?.basePrice ?? 0);
  const priceAdjustment = Number(selectedVariant?.priceAdjustment ?? 0);
  const selectedPrice =
    (Number.isFinite(basePrice) ? basePrice : 0) +
    (Number.isFinite(priceAdjustment) ? priceAdjustment : 0);
  const currency = product?.currency || "USD";

  const hasVariantList = activeVariants.length > 0;
  const stock = hasVariantList ? (selectedVariant?.inventoryQuantity ?? 0) : null;
  const isOutOfStock = stock !== null && stock <= 0;
  const maxQuantity = stock !== null ? Math.max(1, stock) : 99;

  async function handleAddToCart(redirectToCheckout = false) {
    if (!product || isOutOfStock || addingToCart || isOwnShop) return;
    if (authStatus !== "authenticated") {
      setGuestCartPrompt(true);
      return;
    }

    setGuestCartPrompt(false);
    setAddingToCart(true);
    try {
      const res = await apiFetch("/api/v1/cart/items", {
        method: "POST",
        body: JSON.stringify({
          productId: product.id,
          ...(selectedVariant ? { variantId: selectedVariant.id } : {}),
          quantity,
        }),
      });

      const data = (await res.json().catch(() => null)) as
        | { message?: string | string[] }
        | null;

      if (res.status === 401) {
        setGuestCartPrompt(true);
        return;
      }

      if (!res.ok) {
        const msg = Array.isArray(data?.message)
          ? data.message.join(", ")
          : data?.message || "Could not add item to cart.";
        throw new Error(msg);
      }

      const productTitle = product.name || product.title;
      addCartItem({
        id: `${product.id}:${selectedVariant?.id ?? "default"}`,
        productId: product.id,
        title: productTitle,
        unitPrice: selectedPrice,
        image: images[0],
        shopId: product.shop?.id ?? product.shopId,
        shopName: product.shop?.shopName ?? "SocMark Shop",
        officialStore: true,
        variant: selectedVariant?.variantName ?? "Standard",
        sourceCreator: product.shop?.shopName ?? "SocMark",
        sourcePostId: 0,
        quantity,
      });

      if (redirectToCheckout) {
        router.push("/checkout");
        return;
      }

      setToast(`${quantity} ${quantity === 1 ? "item" : "items"} added to your cart.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Failed to add item to cart.");
    } finally {
      setAddingToCart(false);
    }
  }

  async function handleOfferSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!product || sendingOffer) return;
    if (authStatus !== "authenticated") {
      setOfferOpen(false);
      router.push(`/login?next=${encodeURIComponent(`/products/${productId}`)}`);
      return;
    }
    const amount = Number(offerAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setOfferError("Enter a valid offer amount greater than zero.");
      return;
    }
    if (amount >= selectedPrice) {
      setOfferError("Your offer should be lower than the listed price.");
      return;
    }
    const sellerOwnerId = product.shop?.ownerId;
    if (!sellerOwnerId) {
      setOfferError("Seller chat is unavailable for this product.");
      return;
    }
    if (user?.id && sellerOwnerId === user.id) {
      setOfferError("You cannot send an offer to your own store.");
      return;
    }

    setSendingOffer(true);
    setOfferError("");
    try {
      const conversation = await createConversation({
        recipientId: sellerOwnerId,
        associatedProductId: product.id,
      });
      await sendConversationMessage(conversation.id, {
        body: `Offer for ${product.name || product.title}`,
        isOffer: true,
        offerAmount: amount,
      });
      setOfferOpen(false);
      setOfferAmount("");
      setToast(
        `Your ${formatPrice(amount, currency)} offer was sent to ${product.shop?.shopName || "the seller"}.`,
      );
      router.push(`/chat?conversationId=${encodeURIComponent(conversation.id)}`);
    } catch (err) {
      setOfferError(err instanceof Error ? err.message : "Failed to send offer.");
    } finally {
      setSendingOffer(false);
    }
  }

  function openEditModal() {
    if (!product) return;
    loadMerchantCategories();
    setEditForm({
      name: product.name || product.title || "",
      price: String(Number(product.basePrice ?? 0)),
      categoryId: product.category?.id ? String(product.category.id) : "",
      status: toProductStatus(product.status),
      imagesText: (product.images ?? []).map((img) => img.imageUrl).filter(Boolean).join("\n"),
      description: product.description ?? "",
    });
    setEditError("");
    setEditOpen(true);
  }

  async function handleDraftDescription() {
    if (!editForm.name.trim() || draftingAi || savingEdit) return;
    setDraftingAi(true);
    setEditError("");
    try {
      const res = await aiBotSellerAssist({
        mode: "product_description",
        productTitle: editForm.name.trim(),
        prompt:
          editForm.description.trim() ||
          `Create a concise marketplace description for ${editForm.name.trim()}.`,
      });
      setEditForm((prev) => ({ ...prev, description: res.draft }));
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Failed to draft description.");
    } finally {
      setDraftingAi(false);
    }
  }

  async function handleUpdateProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!product || savingEdit) return;

    const trimmedName = editForm.name.trim();
    const trimmedDescription = editForm.description.trim();
    const parsedPrice = Number(editForm.price);
    if (!trimmedName || !trimmedDescription) {
      setEditError("Product name and description are required.");
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0.01 || parsedPrice > 99999999.99) {
      setEditError("Enter a valid price greater than 0.");
      return;
    }

    const imageUrls = editForm.imagesText.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (imageUrls.some((u) => !/^https?:\/\//i.test(u) && !u.startsWith("/"))) {
      setEditError("Image URLs must start with http://, https://, or /.");
      return;
    }

    setSavingEdit(true);
    setEditError("");
    try {
      const payload: Record<string, unknown> = {
        name: trimmedName,
        description: trimmedDescription,
        basePrice: Math.round(parsedPrice * 100) / 100,
        status: editForm.status,
        images: imageUrls,
        categoryId: editForm.categoryId ? Number(editForm.categoryId) : null,
      };
      const res = await apiFetch(`/api/v1/products/${encodeURIComponent(product.id)}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => null)) as ApiProductDetail | { message?: string | string[] } | null;

      if (!res.ok) {
        throw new Error(
          formatMutationError(
            res.status,
            body && "message" in body ? body : null,
            "Failed to update product.",
          ),
        );
      }

      const updated = body as ApiProductDetail;
      const nextStatus = toProductStatus(updated?.status ?? editForm.status);
      setEditOpen(false);
      if (nextStatus === "archived") {
        router.replace("/products");
        return;
      }

      setProduct(updated);
      setActiveImage(0);
      if (
        nextStatus === "active" &&
        updated.slug &&
        productId !== updated.id &&
        productId !== updated.slug &&
        typeof window !== "undefined"
      ) {
        window.history.replaceState(null, "", `/products/${encodeURIComponent(updated.slug)}`);
      }
      setToast(
        nextStatus === "active"
          ? `Product "${updated.name || updated.title}" updated.`
          : `Saved as ${nextStatus.replace("_", " ")}. Manage hidden items in Merchant Panel.`,
      );
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Failed to update product.");
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleConfirmArchive() {
    if (!product || archiving) return;
    setArchiving(true);
    setArchiveError("");
    try {
      const res = await apiFetch(`/api/v1/products/${encodeURIComponent(product.id)}`, {
        method: "DELETE",
      });
      const body = (await res.json().catch(() => null)) as { message?: string | string[] } | null;
      if (!res.ok) {
        throw new Error(formatMutationError(res.status, body, "Failed to archive product."));
      }
      setArchiveOpen(false);
      router.replace("/products");
    } catch (err) {
      setArchiveError(err instanceof Error ? err.message : "Failed to archive product.");
    } finally {
      setArchiving(false);
    }
  }

  if (loading) {
    return (
      <div className="detail-page-shell feed-page-body min-h-screen flex flex-col">
        <main className="product-detail-page" aria-busy="true">
          <div className="product-detail-container py-16 text-center text-sm text-[#6b7280]">
            Loading product details...
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  if (notFound || error || !product) {
    return (
      <div className="detail-page-shell feed-page-body min-h-screen flex flex-col">
        <main className="product-detail-page">
          <div className="product-detail-container mx-auto max-w-xl py-16 text-center">
            <h1 className="text-2xl font-bold text-[#111827]">
              {notFound ? "Product not found" : "Unable to load product"}
            </h1>
            <p className="mt-2 text-sm text-[#6b7280]">
              {notFound
                ? "This product may have been archived or the link is no longer valid."
                : error || "Something went wrong while fetching product details."}
            </p>
            <div className="mt-6 flex justify-center gap-3">
              {!notFound && (
                <button
                  type="button"
                  onClick={() => void fetchProduct()}
                  className="rounded-lg bg-[#111827] px-4 py-2 text-sm font-semibold text-white"
                >
                  Retry
                </button>
              )}
              <Link
                href="/products"
                className="rounded-lg border border-[#d1d5db] bg-white px-4 py-2 text-sm font-semibold text-[#111827] no-underline"
              >
                Back to all products
              </Link>
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  const productTitle = product.name || product.title;
  const categoryName = product.category?.name || "Catalog";
  const sellerName = product.shop?.shopName || "SocMark Shop";
  const sellerOwnerId = product.shop?.ownerId ?? null;
  const sellerUsername = product.shop?.owner?.username ?? null;
  const isOwnShop = Boolean(user?.id && sellerOwnerId && user.id === sellerOwnerId);
  const canManageProduct = Boolean(isMerchant && isOwnShop);
  const sellerRating = Number(product.shop?.ratingAvg ?? 5).toFixed(1);
  const reviewCount = product.shop?.reviewCount ?? 0;
  const conditionLabel = formatCondition(product.condition);

  return (
    <div className="detail-page-shell feed-page-body min-h-screen flex flex-col">
      <main className="product-detail-page">
        <div className="product-detail-container">
          <nav className="detail-breadcrumb" aria-label="Breadcrumb">
            <Link href="/" aria-label="Home">
              <Icon name="home" size={15} />
            </Link>
            <Icon name="chevron" size={14} />
            <Link href="/products">{categoryName}</Link>
            <Icon name="chevron" size={14} />
            <span aria-current="page">{productTitle}</span>
          </nav>

          <div className="product-main-grid">
            <section className="product-gallery-section" aria-label="Product images">
              <div
                className="detail-main-image"
                role="img"
                aria-label={`${productTitle}, image ${activeImage + 1}`}
                style={{ backgroundImage: `url("${images[activeImage] ?? images[0]}")` }}
              >
                {images.length > 1 && (
                  <>
                    <button
                      type="button"
                      className="detail-gallery-arrow previous"
                      onClick={() =>
                        setActiveImage((current) => (current - 1 + images.length) % images.length)
                      }
                      aria-label="Previous product image"
                    >
                      <Icon name="chevron" size={19} />
                    </button>
                    <button
                      type="button"
                      className="detail-gallery-arrow next"
                      onClick={() => setActiveImage((current) => (current + 1) % images.length)}
                      aria-label="Next product image"
                    >
                      <Icon name="chevron" size={19} />
                    </button>
                  </>
                )}
                <span className="detail-image-counter">
                  {String(activeImage + 1).padStart(2, "0")}{" "}
                  <span>/ {String(images.length).padStart(2, "0")}</span>
                </span>
                <span className="detail-image-brand">{sellerName}</span>
              </div>
              {images.length > 1 && (
                <div className="detail-gallery-bottom">
                  <div
                    className="detail-thumbnail-strip"
                    role="group"
                    aria-label="Choose product image"
                  >
                    {images.map((image, index) => (
                      <button
                        key={`${image}-${index}`}
                        type="button"
                        className={`detail-thumbnail ${activeImage === index ? "active" : ""}`}
                        style={{ backgroundImage: `url("${image}")` }}
                        onClick={() => setActiveImage(index)}
                        aria-label={`View product image ${index + 1}`}
                        aria-pressed={activeImage === index}
                      />
                    ))}
                  </div>
                  <span className="detail-gallery-hint">Tap to explore</span>
                </div>
              )}
            </section>

            <section className="product-summary-section" aria-labelledby="product-title">
              <div className="detail-product-kicker">
                {sellerName} <span>•</span> {categoryName}
              </div>
              <div className="product-title-row">
                <div>
                  <span className="detail-condition-badge">
                    <span />
                    {conditionLabel}
                  </span>
                  <h1 id="product-title" className="product-title">
                    {productTitle}
                  </h1>
                </div>
                <button
                  type="button"
                  className={`detail-wishlist-button ${isWishlisted ? "active" : ""}`}
                  onClick={() => {
                    if (!product) return;
                    const existing = readWishlistProducts();
                    if (isWishlisted) {
                      writeWishlistProducts(existing.filter((entry) => entry.id !== product.id));
                      setIsWishlisted(false);
                      setToast("Removed from your wishlist.");
                    } else {
                      const nextItem: StoredWishlistProduct = {
                        id: product.id,
                        slug: product.slug || product.id,
                        name: productTitle,
                        price: selectedPrice,
                        image: images[0] || FALLBACK_IMAGE,
                        sellerName,
                      };
                      writeWishlistProducts([
                        nextItem,
                        ...existing.filter((entry) => entry.id !== product.id),
                      ]);
                      setIsWishlisted(true);
                      setToast("Saved to your wishlist (Profil -> Tersimpan).");
                    }
                  }}
                  aria-label={isWishlisted ? "Remove from wishlist" : "Add to wishlist"}
                  aria-pressed={isWishlisted}
                >
                  <Icon name="heart" size={20} filled={isWishlisted} />
                </button>
              </div>
              <div className="product-rating-meta">
                {reviewCount > 0 ? (
                  <>
                    <span
                      className="detail-rating-stars"
                      aria-label={`${sellerRating} out of 5 stars`}
                    >
                      {[0, 1, 2, 3, 4].map((star) => (
                        <Icon key={star} name="star" size={15} filled />
                      ))}
                    </span>
                    <strong>{sellerRating}</strong>
                    <span className="detail-rating-separator">·</span>
                    <a
                      href="#reviews"
                      onClick={(event) => {
                        event.preventDefault();
                        setActiveTab("Reviews");
                        document.getElementById("detail-tab-panel")?.scrollIntoView({ behavior: "smooth" });
                      }}
                    >
                      {reviewCount} {reviewCount === 1 ? "review" : "reviews"}
                    </a>
                  </>
                ) : (
                  <span>No reviews yet</span>
                )}
              </div>

              <div className="product-price-box">
                <div className="detail-price-line">
                  <span className="current-price">{formatPrice(selectedPrice, currency)}</span>
                </div>
                <p>Taxes included. Shipping calculated at checkout.</p>
              </div>

              <div className="detail-selection-area">
                {hasVariantList && (
                  <div className="product-variants-wrapper">
                    <div className="variant-group">
                      <div className="detail-variant-heading">
                        <span>Variant</span>
                        <span className="detail-variant-selected">
                          {selectedVariant?.variantName || "Select a variant"}
                        </span>
                      </div>
                      <div className="detail-size-options">
                        {activeVariants.map((variant) => {
                          const unavailable = (variant.inventoryQuantity ?? 0) <= 0;
                          const isSelected = variant.id === selectedVariantId;
                          return (
                            <button
                              type="button"
                              key={variant.id}
                              className={`detail-size-option ${isSelected ? "active" : ""} ${
                                unavailable ? "unavailable" : ""
                              }`}
                              onClick={() => {
                                setSelectedVariantId(variant.id);
                                setQuantity(1);
                              }}
                              aria-label={`${variant.variantName}${
                                unavailable ? ", out of stock" : ""
                              }`}
                              aria-pressed={isSelected}
                            >
                              {variant.variantName}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                <div
                  className={`detail-stock-status ${isOutOfStock ? "out-of-stock" : ""}`}
                  aria-live="polite"
                >
                  <span />
                  {stock === null
                    ? "In stock and ready to ship"
                    : stock <= 0
                      ? "Currently out of stock"
                      : `${stock} ${stock === 1 ? "piece" : "pieces"} available`}
                </div>

                <div className="detail-quantity-row">
                  <span>Quantity</span>
                  <div className="detail-quantity-stepper">
                    <button
                      type="button"
                      onClick={() => setQuantity((current) => Math.max(1, current - 1))}
                      disabled={quantity <= 1 || isOutOfStock}
                      aria-label="Decrease quantity"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                        <path d="M5 12h14" />
                      </svg>
                    </button>
                    <span aria-live="polite">{quantity}</span>
                    <button
                      type="button"
                      onClick={() => setQuantity((current) => Math.min(maxQuantity, current + 1))}
                      disabled={quantity >= maxQuantity || isOutOfStock}
                      aria-label="Increase quantity"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                        <path d="M12 5v14M5 12h14" />
                      </svg>
                    </button>
                  </div>
                </div>
              </div>

              {guestCartPrompt && authStatus !== "authenticated" && (
                <div
                  role="alert"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "12px",
                    flexWrap: "wrap",
                    padding: "11px 14px",
                    marginBottom: "12px",
                    borderRadius: "10px",
                    border: "1px solid #fdba74",
                    background: "#fff7ed",
                    color: "#9a3412",
                    fontSize: "13px",
                    fontWeight: 600,
                  }}
                >
                  <span>Silakan masuk terlebih dahulu untuk menambahkan produk ke keranjang atau membeli langsung.</span>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <Link
                      href={`/login?next=${encodeURIComponent(`/products/${productId}`)}`}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        minHeight: "34px",
                        padding: "0 14px",
                        borderRadius: "999px",
                        background: "#ea580c",
                        color: "#ffffff",
                        fontSize: "12px",
                        fontWeight: 700,
                        textDecoration: "none",
                        whiteSpace: "nowrap",
                      }}
                    >
                      Masuk Sekarang
                    </Link>
                    <Link
                      href="/register"
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        minHeight: "34px",
                        padding: "0 12px",
                        borderRadius: "999px",
                        border: "1px solid #fdba74",
                        background: "#ffffff",
                        color: "#9a3412",
                        fontSize: "12px",
                        fontWeight: 700,
                        textDecoration: "none",
                        whiteSpace: "nowrap",
                      }}
                    >
                      Daftar
                    </Link>
                  </div>
                </div>
              )}

              {canManageProduct ? (
                <div className="mpm-detail-owner-bar" role="region" aria-label="Merchant product controls">
                  <div className="mpm-detail-owner-meta">
                    <span className={`mpm-status-pill is-${toProductStatus(product.status)}`}>
                      {toProductStatus(product.status).replace("_", " ")}
                    </span>
                    <span className="mpm-detail-owner-text">Your shop product</span>
                  </div>
                  <div className="mpm-detail-owner-actions">
                    <button type="button" className="mpm-btn-edit" onClick={openEditModal}>
                      Edit Product
                    </button>
                    <button
                      type="button"
                      className="mpm-btn-archive"
                      onClick={() => {
                        setArchiveError("");
                        setArchiveOpen(true);
                      }}
                    >
                      Archive Product
                    </button>
                    <Link href="/merchant?tab=products" className="mpm-detail-panel-link">
                      Merchant Panel
                    </Link>
                  </div>
                </div>
              ) : isOwnShop ? (
                <div
                  role="status"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "12px",
                    flexWrap: "wrap",
                    padding: "10px 14px",
                    marginBottom: "12px",
                    borderRadius: "10px",
                    border: "1px solid #fed7aa",
                    background: "#fff7ed",
                    color: "#9a3412",
                    fontSize: "13px",
                    fontWeight: 600,
                  }}
                >
                  <span>Ini produk toko Anda sendiri dan tidak dapat dibeli oleh akun pemilik toko.</span>
                  <Link
                    href="/merchant"
                    style={{
                      color: "#ea580c",
                      fontWeight: 700,
                      textDecoration: "underline",
                      whiteSpace: "nowrap",
                    }}
                  >
                    Buka Merchant Panel
                  </Link>
                </div>
              ) : null}

              <div className="product-cta-group">
                <button
                  type="button"
                  className="detail-add-cart"
                  disabled={isOutOfStock || addingToCart || isOwnShop}
                  onClick={() => void handleAddToCart(false)}
                >
                  <Icon name="cart" size={19} />{" "}
                  {isOwnShop ? "Produk toko Anda" : addingToCart ? "Adding..." : "Add to cart"}
                </button>
                <button
                  type="button"
                  className="detail-buy-now"
                  disabled={isOutOfStock || addingToCart || isOwnShop}
                  onClick={() => void handleAddToCart(true)}
                >
                  <span>Instant buy</span>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M7 17 17 7M7 7h10v10" />
                  </svg>
                </button>
                <button
                  type="button"
                  className="detail-make-offer"
                  disabled={isOwnShop}
                  onClick={() => {
                    if (authStatus !== "authenticated") {
                      setGuestCartPrompt(true);
                      return;
                    }
                    setOfferError("");
                    setOfferOpen(true);
                  }}
                >
                  <Icon name="tag" size={17} /> Make an offer
                </button>
              </div>

              <aside className="merchant-trust-card">
                <div className="detail-seller-avatar">{getInitials(sellerName)}</div>
                <div className="detail-seller-info">
                  <div className="detail-seller-name">
                    {sellerUsername ? (
                      <Link
                        href={`/profile?username=${encodeURIComponent(sellerUsername)}`}
                        style={{ color: "inherit", textDecoration: "none" }}
                      >
                        {sellerName}
                      </Link>
                    ) : (
                      sellerName
                    )}
                    <Icon name="verified" size={15} />
                  </div>
                  <div className="detail-seller-meta">
                    {reviewCount > 0 ? (
                      <>
                        <span>
                          <Icon name="star" size={11} filled /> {sellerRating}
                        </span>
                        <span>·</span>
                        {reviewCount} {reviewCount === 1 ? "review" : "reviews"}
                      </>
                    ) : (
                      <span>New merchant · No reviews yet</span>
                    )}
                  </div>
                  <span className="detail-seller-online">
                    <span /> Protected by SocMark Escrow
                  </span>
                </div>
                {sellerOwnerId && !isOwnShop ? (
                  <Link
                    href={`/chat?recipientId=${encodeURIComponent(sellerOwnerId)}&productId=${encodeURIComponent(product.id)}`}
                    className="detail-visit-shop no-underline"
                  >
                    <span>Chat seller</span>
                  </Link>
                ) : isOwnShop ? (
                  <Link href="/merchant" className="detail-visit-shop no-underline">
                    <span>Merchant Panel</span>
                  </Link>
                ) : (
                  <Link href="/products" className="detail-visit-shop no-underline">
                    <span>Browse catalog</span>
                  </Link>
                )}
              </aside>

              <div className="detail-promise-row">
                <span>
                  <Icon name="truck" size={17} /> Careful delivery
                </span>
                <span>
                  <Icon name="check" size={17} /> Buyer protection
                </span>
              </div>
            </section>
          </div>

          <section className="product-description-tabs" aria-label="Product information">
            <nav className="detail-tab-headers" role="tablist" aria-label="Product details">
              {infoTabs.map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  id={`detail-tab-${tab.toLowerCase()}`}
                  aria-selected={activeTab === tab}
                  aria-controls="detail-tab-panel"
                  className={activeTab === tab ? "active" : ""}
                  onClick={() => setActiveTab(tab)}
                >
                  {tab}
                  {tab === "Reviews" && <span>{reviewCount}</span>}
                </button>
              ))}
            </nav>
            <article
              className="detail-tab-content"
              id="detail-tab-panel"
              role="tabpanel"
              aria-labelledby={`detail-tab-${activeTab.toLowerCase()}`}
            >
              {activeTab === "Overview" && (
                <div className="detail-overview-copy">
                  <div>
                    <span className="detail-tab-eyebrow">About this product</span>
                    <h2>{productTitle}</h2>
                    <p>{product.description}</p>
                  </div>
                  <ul>
                    <li>
                      <Icon name="check" size={16} /> Sold directly by verified merchant {sellerName}
                    </li>
                    <li>
                      <Icon name="check" size={16} /> Live inventory synced from merchant catalog
                    </li>
                    <li>
                      <Icon name="check" size={16} /> Secure checkout with SocMark escrow protection
                    </li>
                  </ul>
                </div>
              )}
              {activeTab === "Specifications" && (
                <div className="detail-spec-list">
                  <div>
                    <span>Shop</span>
                    <strong>{sellerName}</strong>
                  </div>
                  <div>
                    <span>Condition</span>
                    <strong>{conditionLabel}</strong>
                  </div>
                  <div>
                    <span>Category</span>
                    <strong>{categoryName}</strong>
                  </div>
                  {selectedVariant?.sku && (
                    <div>
                      <span>SKU</span>
                      <strong>{selectedVariant.sku}</strong>
                    </div>
                  )}
                  {hasVariantList && (
                    <div>
                      <span>Available variants</span>
                      <strong>{activeVariants.map((v) => v.variantName).join(", ")}</strong>
                    </div>
                  )}
                </div>
              )}
              {activeTab === "Reviews" && (
                <div className="detail-reviews-summary" id="reviews">
                  {reviewCount > 0 ? (
                    <div className="detail-review-score">
                      {sellerRating}
                      <span>
                        {[0, 1, 2, 3, 4].map((star) => (
                          <Icon key={star} name="star" size={12} filled />
                        ))}
                      </span>
                      <small>
                        Shop rating across {reviewCount} {reviewCount === 1 ? "review" : "reviews"}
                      </small>
                    </div>
                  ) : (
                    <p className="text-sm text-[#6b7280]">
                      No reviews yet. Be the first to review this product after your order is delivered.
                    </p>
                  )}
                </div>
              )}
              {activeTab === "Shipping" && (
                <div className="detail-shipping-copy">
                  <span className="detail-shipping-icon">
                    <Icon name="truck" size={22} />
                  </span>
                  <div>
                    <h2>On its way to you, with care.</h2>
                    <p>
                      Fulfilled by {sellerName}. Exact delivery options and shipping costs are
                      calculated at checkout. Every order is covered by SocMark escrow buyer
                      protection.
                    </p>
                    <span>Usually dispatched within 1–2 business days</span>
                  </div>
                </div>
              )}
            </article>
          </section>
        </div>
      </main>

      {offerOpen && (
        <div
          className="detail-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setOfferOpen(false);
          }}
        >
          <section
            className="detail-offer-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="offer-title"
          >
            <button
              className="detail-modal-close"
              type="button"
              aria-label="Close offer dialog"
              onClick={() => setOfferOpen(false)}
            >
              <Icon name="close" size={18} />
            </button>
            <span className="detail-offer-icon">
              <Icon name="tag" size={21} />
            </span>
            <span className="detail-section-eyebrow">A little room to negotiate</span>
            <h2 id="offer-title">Make an offer</h2>
            <p>
              Send {sellerName} an offer for <strong>{productTitle}</strong>. They’ll get back to
              you soon.
            </p>
            <form onSubmit={(event) => void handleOfferSubmit(event)}>
              <label htmlFor="offer-amount">Your offer</label>
              <div className="detail-offer-input">
                <span>$</span>
                <input
                  id="offer-amount"
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  max={Math.max(0.01, selectedPrice - 0.01).toFixed(2)}
                  step="0.01"
                  placeholder="0.00"
                  value={offerAmount}
                  onChange={(event) => {
                    setOfferAmount(event.target.value);
                    setOfferError("");
                  }}
                  disabled={sendingOffer}
                  autoFocus
                  required
                />
                <span>{currency}</span>
              </div>
              {offerError && (
                <p className="detail-offer-error" role="alert">
                  {offerError}
                </p>
              )}
              <div className="detail-offer-reference">
                Listed price <strong>{formatPrice(selectedPrice, currency)}</strong>
              </div>
              <button type="submit" className="detail-add-cart" disabled={sendingOffer}>
                {sendingOffer ? "Sending offer..." : "Send offer via Chat"}
              </button>
              <button
                type="button"
                className="detail-cancel-offer"
                onClick={() => setOfferOpen(false)}
              >
                Maybe later
              </button>
            </form>
          </section>
        </div>
      )}

      {editOpen && (
        <div
          className="mpm-backdrop"
          onMouseDown={(event) => {
            if (!savingEdit && event.target === event.currentTarget) setEditOpen(false);
          }}
        >
          <section className="mpm-dialog" role="dialog" aria-modal="true" aria-labelledby="mpm-edit-title">
            <header className="mpm-dialog-header">
              <h2 id="mpm-edit-title">Edit Product</h2>
              <button
                type="button"
                className="mpm-close-btn"
                aria-label="Close modal"
                disabled={savingEdit}
                onClick={() => setEditOpen(false)}
              >
                <Icon name="close" size={18} />
              </button>
            </header>

            <form className="mpm-form" onSubmit={handleUpdateProduct}>
              {editError && <div className="mpm-error" role="alert">{editError}</div>}

              <div className="mpm-field">
                <label htmlFor="mpm-detail-name" className="mpm-label">Product Name</label>
                <input
                  id="mpm-detail-name"
                  type="text"
                  className="mpm-input"
                  value={editForm.name}
                  onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))}
                  maxLength={160}
                  disabled={savingEdit}
                  required
                />
              </div>

              <div className="mpm-field-row">
                <div className="mpm-field">
                  <label htmlFor="mpm-detail-price" className="mpm-label">Base Price ({currency})</label>
                  <input
                    id="mpm-detail-price"
                    type="number"
                    className="mpm-input"
                    value={editForm.price}
                    onChange={(e) => setEditForm((p) => ({ ...p, price: e.target.value }))}
                    min="0.01"
                    step="0.01"
                    disabled={savingEdit}
                    required
                  />
                </div>
                <div className="mpm-field">
                  <label htmlFor="mpm-detail-status" className="mpm-label">Status</label>
                  <select
                    id="mpm-detail-status"
                    className="mpm-select"
                    value={editForm.status}
                    onChange={(e) =>
                      setEditForm((p) => ({ ...p, status: e.target.value as ProductStatusValue }))
                    }
                    disabled={savingEdit}
                  >
                    {PRODUCT_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              {availableCategories.length > 0 && (
                <div className="mpm-field">
                  <label htmlFor="mpm-detail-category" className="mpm-label">Category</label>
                  <select
                    id="mpm-detail-category"
                    className="mpm-select"
                    value={editForm.categoryId}
                    onChange={(e) => setEditForm((p) => ({ ...p, categoryId: e.target.value }))}
                    disabled={savingEdit}
                  >
                    <option value="">Uncategorized</option>
                    {availableCategories.map((cat) => (
                      <option key={cat.id} value={String(cat.id)}>{cat.name}</option>
                    ))}
                  </select>
                </div>
              )}

              <div className="mpm-field">
                <label htmlFor="mpm-detail-images" className="mpm-label">Image URLs (one per line)</label>
                <textarea
                  id="mpm-detail-images"
                  className="mpm-textarea mpm-textarea-sm"
                  value={editForm.imagesText}
                  onChange={(e) => setEditForm((p) => ({ ...p, imagesText: e.target.value }))}
                  placeholder="https://images.unsplash.com/..."
                  disabled={savingEdit}
                />
              </div>

              <div className="mpm-field">
                <div className="mpm-label-row">
                  <label htmlFor="mpm-detail-desc" className="mpm-label">Description</label>
                  <button
                    type="button"
                    className="mpm-ai-btn"
                    disabled={!editForm.name.trim() || draftingAi || savingEdit}
                    onClick={() => void handleDraftDescription()}
                  >
                    {draftingAi ? "Drafting..." : "Draft with AI"}
                  </button>
                </div>
                <textarea
                  id="mpm-detail-desc"
                  className="mpm-textarea"
                  value={editForm.description}
                  onChange={(e) => setEditForm((p) => ({ ...p, description: e.target.value }))}
                  disabled={savingEdit}
                  required
                />
              </div>

              <div className="mpm-actions">
                <button
                  type="button"
                  className="mpm-btn-secondary"
                  disabled={savingEdit}
                  onClick={() => setEditOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="mpm-btn-primary" disabled={savingEdit}>
                  {savingEdit ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {archiveOpen && (
        <div
          className="mpm-backdrop"
          onMouseDown={(event) => {
            if (!archiving && event.target === event.currentTarget) setArchiveOpen(false);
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
                onClick={() => setArchiveOpen(false)}
              >
                <Icon name="close" size={18} />
              </button>
            </header>
            <div className="mpm-confirm-body">
              {archiveError && <div className="mpm-error" role="alert">{archiveError}</div>}
              <p className="mpm-confirm-copy">
                Archive <strong>{productTitle}</strong>? It will be removed from the active catalog
                and you will be redirected to the products page.
              </p>
              <div className="mpm-actions">
                <button
                  type="button"
                  className="mpm-btn-secondary"
                  disabled={archiving}
                  onClick={() => setArchiveOpen(false)}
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
        <div className="detail-toast" role="status">
          <span>
            <Icon name="check" size={16} />
          </span>
          {toast}
        </div>
      )}
      <Footer />
    </div>
  );
}
