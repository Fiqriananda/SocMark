"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import {
  errorMessage,
  fetchQuickView,
  formatPrice,
  isAuthError,
  type QuickViewData,
  type TaggedProduct,
} from "../lib/feedApi";

/* ------------------------------------------------------------------ */
/* Avatar: image when the user has one, otherwise a letter badge       */
/* ------------------------------------------------------------------ */

const BROKEN_STORAGE_HOST = "storage.socmark.id";
const DEFAULT_MEDIA_FALLBACK = "/images/cover.jpg";

export function SafeMediaImage({
  src,
  fallbackSrc,
  alt,
  className,
  fallbackLabel,
  loading = "lazy",
}: {
  src: string;
  fallbackSrc?: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
  loading?: "lazy" | "eager";
}) {
  const initialPrimary = src && !src.includes(BROKEN_STORAGE_HOST) ? src : "";
  const initialSecondary =
    fallbackSrc && !fallbackSrc.includes(BROKEN_STORAGE_HOST) ? fallbackSrc : "";
  const [stage, setStage] = useState<"primary" | "secondary" | "failed">(() => {
    if (initialPrimary) return "primary";
    if (initialSecondary) return "secondary";
    return "failed";
  });

  const activeSrc =
    stage === "primary"
      ? initialPrimary || DEFAULT_MEDIA_FALLBACK
      : stage === "secondary"
        ? initialSecondary || DEFAULT_MEDIA_FALLBACK
        : "";

  if (stage === "failed" || !activeSrc) {
    return (
      <div
        className={className}
        role="img"
        aria-label={alt}
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: "8px",
          minHeight: "220px",
          padding: "24px 16px",
          background: "linear-gradient(135deg, #0f172a 0%, #1e293b 55%, #7c2d12 100%)",
          color: "#f8fafc",
          textAlign: "center",
        }}
      >
        <svg
          width="32"
          height="32"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="4" width="18" height="16" rx="3" />
          <polygon points="10 9 16 12 10 15 10 9" fill="currentColor" stroke="none" />
        </svg>
        <span style={{ fontSize: "12px", fontWeight: 600, opacity: 0.92, maxWidth: "220px" }}>
          {fallbackLabel || alt}
        </span>
      </div>
    );
  }

  return (
    <img
      className={className}
      src={activeSrc}
      alt={alt}
      loading={loading}
      onError={() => {
        if (stage === "primary" && initialSecondary && initialSecondary !== initialPrimary) {
          setStage("secondary");
        } else {
          setStage("failed");
        }
      }}
    />
  );
}

export function Avatar({
  avatarUrl,
  label,
  className,
}: {
  avatarUrl: string | null | undefined;
  label: string;
  className: string;
}) {
  if (avatarUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return (
      <img className={className} src={avatarUrl} alt={label} loading="lazy" />
    );
  }
  return (
    <span
      className={className}
      role="img"
      aria-label={label}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#111827",
        color: "#ffffff",
        fontWeight: 700,
        fontSize: "0.8em",
      }}
    >
      {label.charAt(0).toUpperCase() || "?"}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Notice bar (errors + "please log in" prompt)                        */
/* ------------------------------------------------------------------ */

export interface Notice {
  message: string;
  needsLogin: boolean;
}

export function NoticeBar({
  notice,
  onClose,
  floating = false,
  loginHref = "/login",
}: {
  notice: Notice;
  onClose: () => void;
  floating?: boolean;
  loginHref?: string;
}) {
  return (
    <div
      role="alert"
      style={{
        display: "flex",
        alignItems: "center",
        gap: "12px",
        flexWrap: "wrap",
        padding: "11px 16px",
        margin: floating ? 0 : "0 0 12px",
        borderRadius: "12px",
        border: notice.needsLogin ? "1px solid #fdba74" : "1px solid #fecaca",
        background: notice.needsLogin ? "#fff7ed" : "#fef2f2",
        color: notice.needsLogin ? "#9a3412" : "#991b1b",
        fontSize: "13px",
        fontWeight: 600,
        ...(floating
          ? {
              position: "fixed",
              left: "50%",
              bottom: "5.25rem",
              transform: "translateX(-50%)",
              zIndex: 85,
              width: "min(calc(100% - 1.5rem), 520px)",
              boxShadow: "0 14px 32px -8px rgba(15, 23, 42, 0.25)",
            }
          : {}),
      }}
    >
      <span style={{ flex: 1, minWidth: 0 }}>{notice.message}</span>
      {notice.needsLogin && (
        <Link
          href={loginHref}
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            minHeight: "34px",
            padding: "0 14px",
            borderRadius: "999px",
            background: "#ea580c",
            color: "#ffffff",
            fontWeight: 700,
            fontSize: "12px",
            textDecoration: "none",
            whiteSpace: "nowrap",
          }}
        >
          Masuk Sekarang
        </Link>
      )}
      <button
        type="button"
        onClick={onClose}
        aria-label="Tutup pemberitahuan"
        style={{
          border: 0,
          background: "transparent",
          color: "inherit",
          cursor: "pointer",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: "32px",
          height: "32px",
        }}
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
  );
}

/* ------------------------------------------------------------------ */
/* Product pins drawn on top of a post image                           */
/* ------------------------------------------------------------------ */

export function ProductPins({
  products,
  activeProductId,
  onSelect,
}: {
  products: TaggedProduct[];
  activeProductId: string | null;
  onSelect: (productId: string) => void;
}) {
  return (
    <>
      {products.map((tag) => {
        const active = tag.product.id === activeProductId;
        return (
          <button
            key={tag.tagId}
            type="button"
            onClick={() => onSelect(tag.product.id)}
            aria-label={`Lihat produk ${tag.product.name}`}
            aria-pressed={active}
            style={{
              position: "absolute",
              left: `${tag.coordinate.x}%`,
              top: `${tag.coordinate.y}%`,
              transform: "translate(-50%, -50%)",
              width: "26px",
              height: "26px",
              borderRadius: "50%",
              border: "2px solid #ffffff",
              background: active ? "#ea580c" : "rgba(17, 24, 39, 0.85)",
              color: "#ffffff",
              fontSize: "14px",
              fontWeight: 700,
              lineHeight: 1,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              boxShadow: "0 2px 6px rgba(0, 0, 0, 0.35)",
            }}
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.8"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
        );
      })}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Quick-view bottom panel + zero-click add-to-cart                    */
/* ------------------------------------------------------------------ */

interface Message {
  productId: string;
  text: string;
  tone: "success" | "error" | "auth";
}

export function ProductQuickView({
  postId,
  products,
  activeProductId,
  onSelect,
  showHeading = true,
  showProductList = true,
}: {
  postId: string;
  products: TaggedProduct[];
  activeProductId: string | null;
  onSelect: (productId: string) => void;
  onRequireLogin?: () => void;
  showHeading?: boolean;
  showProductList?: boolean;
}) {
  const { status, user } = useAuth();
  const { addToCart } = useCart();
  const [quickView, setQuickView] = useState<QuickViewData | null>(null);
  const [variantChoice, setVariantChoice] = useState<{
    productId: string;
    variantId: string;
  } | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [adding, setAdding] = useState(false);

  // Fetch quick-view details whenever a pin / product row is selected.
  useEffect(() => {
    if (!activeProductId) return;
    let cancelled = false;
    (async () => {
      try {
        const data = await fetchQuickView(postId, activeProductId);
        if (cancelled) return;
        setQuickView(data);
        setMessage(null);
      } catch (error) {
        if (!cancelled) {
          setMessage({
            productId: activeProductId,
            text: errorMessage(error),
            tone: "error",
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [postId, activeProductId]);

  if (products.length === 0) return null;

  const loaded =
    quickView && quickView.product.id === activeProductId
      ? quickView.product
      : null;
  const activeMessage =
    message && message.productId === activeProductId ? message : null;
  const loading = Boolean(activeProductId) && !loaded && !activeMessage;
  const selectedVariantId =
    variantChoice && variantChoice.productId === activeProductId
      ? variantChoice.variantId
      : (loaded?.variants[0]?.id ?? "");
  const selectedVariant =
    loaded?.variants.find((variant) => variant.id === selectedVariantId) ??
    null;
  const outOfStock = selectedVariant ? selectedVariant.stock < 1 : false;
  const isOwnProduct = Boolean(
    user?.id && loaded?.store.ownerId && loaded.store.ownerId === user.id,
  );

  const handleAdd = async () => {
    if (!loaded || !selectedVariant || adding || isOwnProduct) return;
    if (status !== "authenticated") {
      setMessage({
        productId: loaded.id,
        text: "Silakan masuk terlebih dahulu untuk menambahkan produk ke keranjang.",
        tone: "auth",
      });
      return;
    }
    setAdding(true);
    setMessage(null);
    try {
      await addToCart({
        productId: loaded.id,
        variantId:
          selectedVariant.id === "default" ? undefined : selectedVariant.id,
        quantity: 1,
        sourcePostId: postId,
      });
      setMessage({
        productId: loaded.id,
        text: `${loaded.name} ditambahkan ke keranjang.`,
        tone: "success",
      });
    } catch (error) {
      if (isAuthError(error)) {
        setMessage({
          productId: loaded.id,
          text: "Sesi berakhir. Masuk kembali untuk menambahkan produk ke keranjang.",
          tone: "auth",
        });
      } else {
        setMessage({
          productId: loaded.id,
          text: errorMessage(error),
          tone: "error",
        });
      }
    } finally {
      setAdding(false);
    }
  };

  return (
    <section
      aria-label="Produk di postingan ini"
      style={{ margin: "0 0 1rem" }}
    >
      {showHeading && (
        <p className="modal-comments-label">Produk di postingan ini</p>
      )}
      {showProductList && (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          {products.map((tag) => {
            const active = tag.product.id === activeProductId;
            return (
              <button
                key={tag.tagId}
                type="button"
                onClick={() => onSelect(tag.product.id)}
                aria-pressed={active}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "12px",
                  padding: "10px",
                  textAlign: "left",
                  cursor: "pointer",
                  borderRadius: "10px",
                  border: active ? "1px solid #ea580c" : "1px solid #e5e7eb",
                  background: active ? "#fff7ed" : "#f9fafb",
                  color: "inherit",
                }}
              >
                <img
                  src={tag.product.thumbnail || "/images/post-1.jpg"}
                  alt={tag.product.name}
                  style={{
                    width: "50px",
                    height: "50px",
                    borderRadius: "8px",
                    objectFit: "cover",
                  }}
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: "13px",
                      fontWeight: 600,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {tag.product.name}
                  </div>
                  <div style={{ fontSize: "11px", color: "#6b7280" }}>
                    {tag.product.storeName}
                  </div>
                </div>
                <span
                  style={{ fontSize: "13px", fontWeight: 700, color: "#059669" }}
                >
                  {formatPrice(tag.product.basePrice)}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {activeProductId && (
        <div
          style={{
            marginTop: "10px",
            padding: "12px",
            borderRadius: "10px",
            border: "1px solid #e5e7eb",
            background: "#ffffff",
          }}
        >
          {loading && (
            <p style={{ fontSize: "13px", color: "#6b7280" }}>
              Memuat detail produk…
            </p>
          )}

          {loaded && selectedVariant && (
            <>
              <div style={{ fontSize: "14px", fontWeight: 700 }}>
                {loaded.name}
              </div>
              <div
                style={{
                  fontSize: "12px",
                  color: "#6b7280",
                  marginBottom: "8px",
                }}
              >
                {loaded.store.name}
              </div>

              {loaded.variants.length > 1 && (
                <div
                  style={{
                    display: "flex",
                    gap: "6px",
                    flexWrap: "wrap",
                    marginBottom: "10px",
                  }}
                >
                  {loaded.variants.map((variant) => {
                    const chosen = variant.id === selectedVariant.id;
                    return (
                      <button
                        key={variant.id}
                        type="button"
                        aria-pressed={chosen}
                        disabled={variant.stock < 1}
                        onClick={() =>
                          setVariantChoice({
                            productId: loaded.id,
                            variantId: variant.id,
                          })
                        }
                        style={{
                          padding: "4px 10px",
                          fontSize: "12px",
                          borderRadius: "999px",
                          cursor: variant.stock < 1 ? "not-allowed" : "pointer",
                          border: chosen
                            ? "1px solid #ea580c"
                            : "1px solid #d1d5db",
                          background: chosen ? "#fff7ed" : "#ffffff",
                          color: variant.stock < 1 ? "#9ca3af" : "#111827",
                        }}
                      >
                        {variant.name}
                      </button>
                    );
                  })}
                </div>
              )}

              <div style={{ fontSize: "13px", marginBottom: "10px" }}>
                <strong>{formatPrice(selectedVariant.price)}</strong>
                <span style={{ color: "#6b7280" }}>
                  {" "}
                  ·{" "}
                  {outOfStock ? "Stok habis" : `Stok ${selectedVariant.stock}`}
                </span>
              </div>

              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="modal-add-cart-button"
                  onClick={handleAdd}
                  disabled={adding || outOfStock || isOwnProduct}
                  style={{ flex: 1 }}
                >
                  {isOwnProduct
                    ? "Produk toko Anda"
                    : adding
                      ? "Menambahkan..."
                      : `Tambah ke keranjang - ${formatPrice(selectedVariant.price)}`}
                </button>
                <Link
                  href={`/products/${encodeURIComponent(loaded.id)}`}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    padding: "0 14px",
                    minHeight: "42px",
                    borderRadius: "10px",
                    border: "1px solid #d1d5db",
                    background: "#ffffff",
                    color: "#0f172a",
                    fontSize: "13px",
                    fontWeight: 600,
                    textDecoration: "none",
                  }}
                >
                  Detail Produk
                </Link>
              </div>
            </>
          )}

          {activeMessage && (
            <div
              className="modal-cart-status"
              role={activeMessage.tone === "success" ? "status" : "alert"}
              style={{
                marginTop: "10px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "10px",
                flexWrap: "wrap",
                padding: activeMessage.tone === "auth" ? "9px 12px" : 0,
                borderRadius: activeMessage.tone === "auth" ? "10px" : 0,
                background: activeMessage.tone === "auth" ? "#fff7ed" : "transparent",
                border: activeMessage.tone === "auth" ? "1px solid #fdba74" : "none",
                color:
                  activeMessage.tone === "error"
                    ? "#b91c1c"
                    : activeMessage.tone === "auth"
                      ? "#9a3412"
                      : undefined,
              }}
            >
              <span>{activeMessage.text}</span>
              {activeMessage.tone === "auth" && (
                <Link
                  href={`/login?next=${encodeURIComponent(`/posts/${postId}`)}`}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    minHeight: "32px",
                    padding: "0 12px",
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
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
