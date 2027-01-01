"use client";

import Link from "next/link";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
} from "react";
import { ApiError } from "../lib/api";
import {
  FALLBACK_IMAGE,
  createPost,
  errorMessage,
  formatPrice,
  searchCatalogProducts,
  type CatalogProductSummary,
  type CreatePostProductTagInput,
  type PostMediaType,
} from "../lib/feedApi";
import { canCreate, type ActiveRole } from "../lib/roles";
import "./create-post-modal.css";

const MAX_TAGGED_PRODUCTS = 5;
const MAX_CAPTION_LENGTH = 1000;

const MEDIA_TYPES: { value: PostMediaType; label: string }[] = [
  { value: "IMAGE", label: "Gambar" },
  { value: "VIDEO", label: "Video" },
  { value: "CAROUSEL_IMAGE", label: "Karosel" },
];

const DEFAULT_PIN_COORDS: { x: number; y: number }[] = [
  { x: 50, y: 50 },
  { x: 30, y: 60 },
  { x: 70, y: 58 },
  { x: 35, y: 34 },
  { x: 68, y: 34 },
];

interface DraftTag {
  product: CatalogProductSummary;
  variantId: string;
  coordinateX: string;
  coordinateY: string;
  timeStartSec: string;
  timeEndSec: string;
}

interface FieldErrors {
  mediaUrl?: string;
  thumbnailUrl?: string;
  duration?: string;
  tags?: string;
}

export interface CreatePostModalProps {
  activeRole: ActiveRole;
  initialProduct?: CatalogProductSummary | null;
  onClose: () => void;
  onCreated: (postId: string) => void;
}

function isValidHttpUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function isValidPromotedThumbnail(url?: string | null): url is string {
  if (!url) return false;
  const trimmed = url.trim();
  if (!isValidHttpUrl(trimmed)) return false;
  if (trimmed.includes("storage.socmark.id")) return false;
  if (trimmed === FALLBACK_IMAGE) return false;
  return true;
}

function parseCoord(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function clampCoord(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(Math.max(0, Math.min(100, value)) * 10) / 10;
}

function ProductMiniThumb({ src, alt }: { src: string; alt: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const resolved =
    src && !src.includes("storage.socmark.id") && failedSrc !== src
      ? src
      : FALLBACK_IMAGE;

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={resolved}
      alt={alt}
      className="cpm-picker-thumb"
      loading="lazy"
      onError={() => setFailedSrc(src)}
    />
  );
}

export default function CreatePostModal({
  activeRole,
  initialProduct = null,
  onClose,
  onCreated,
}: CreatePostModalProps) {
  const canTagProducts = canCreate(activeRole);
  const promotedProduct = canTagProducts ? initialProduct : null;

  const [caption, setCaption] = useState("");
  const [mediaType, setMediaType] = useState<PostMediaType>("IMAGE");
  const [mediaUrl, setMediaUrl] = useState(() =>
    promotedProduct && isValidPromotedThumbnail(promotedProduct.thumbnail)
      ? promotedProduct.thumbnail.trim()
      : "",
  );
  const [thumbnailUrl, setThumbnailUrl] = useState("");
  const [duration, setDuration] = useState("");

  const [tagsOpen, setTagsOpen] = useState(true);
  const [productQuery, setProductQuery] = useState("");
  const [catalogProducts, setCatalogProducts] = useState<CatalogProductSummary[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState("");

  const [selectedTags, setSelectedTags] = useState<DraftTag[]>(() =>
    promotedProduct
      ? [
          {
            product: promotedProduct,
            variantId: "",
            coordinateX: "50",
            coordinateY: "50",
            timeStartSec: "",
            timeEndSec: "",
          },
        ]
      : [],
  );
  const [activePinProductId, setActivePinProductId] = useState<string | null>(
    promotedProduct?.id ?? null,
  );

  const [failedPreviewUrl, setFailedPreviewUrl] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState("");
  const [needsLogin, setNeedsLogin] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const captionRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const previousActive =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    captionRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
      if (previousActive && previousActive.isConnected) {
        previousActive.focus();
      }
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, submitting]);

  useEffect(() => {
    if (!canTagProducts || !tagsOpen) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setCatalogLoading(true);
      setCatalogError("");
      try {
        const items = await searchCatalogProducts(productQuery, 12);
        if (!cancelled) setCatalogProducts(items);
      } catch (caught) {
        if (!cancelled) {
          setCatalogProducts([]);
          setCatalogError(
            errorMessage(caught, "Gagal memuat daftar produk aktif."),
          );
        }
      } finally {
        if (!cancelled) setCatalogLoading(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [canTagProducts, tagsOpen, productQuery]);

  const trimmedMedia = mediaUrl.trim();
  const trimmedThumb = thumbnailUrl.trim();
  const previewUrl = isValidHttpUrl(trimmedThumb)
    ? trimmedThumb
    : mediaType !== "VIDEO" && isValidHttpUrl(trimmedMedia)
      ? trimmedMedia
      : "";
  const previewFailed = Boolean(previewUrl) && failedPreviewUrl === previewUrl;

  const activeTags = canTagProducts ? selectedTags : [];
  const activePinId =
    canTagProducts &&
    activePinProductId &&
    activeTags.some((tag) => tag.product.id === activePinProductId)
      ? activePinProductId
      : (activeTags[0]?.product.id ?? null);

  const clearFieldError = (key: keyof FieldErrors) => {
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const toggleProductTag = (product: CatalogProductSummary) => {
    if (!canTagProducts) return;
    const exists = selectedTags.some((tag) => tag.product.id === product.id);
    if (exists) {
      const nextTags = selectedTags.filter((tag) => tag.product.id !== product.id);
      setSelectedTags(nextTags);
      if (activePinProductId === product.id) {
        setActivePinProductId(nextTags[0]?.product.id ?? null);
      }
      clearFieldError("tags");
      return;
    }

    if (selectedTags.length >= MAX_TAGGED_PRODUCTS) return;
    const coord = DEFAULT_PIN_COORDS[selectedTags.length] ?? { x: 50, y: 50 };
    const nextTags: DraftTag[] = [
      ...selectedTags,
      {
        product,
        variantId: "",
        coordinateX: String(coord.x),
        coordinateY: String(coord.y),
        timeStartSec: "",
        timeEndSec: "",
      },
    ];
    setSelectedTags(nextTags);
    setActivePinProductId(product.id);
    clearFieldError("tags");
  };

  const removeTag = (productId: string) => {
    if (!canTagProducts) return;
    const nextTags = selectedTags.filter((tag) => tag.product.id !== productId);
    setSelectedTags(nextTags);
    if (activePinProductId === productId) {
      setActivePinProductId(nextTags[0]?.product.id ?? null);
    }
    clearFieldError("tags");
  };

  const updateTag = (productId: string, patch: Partial<DraftTag>) => {
    setSelectedTags((prev) =>
      prev.map((tag) =>
        tag.product.id === productId ? { ...tag, ...patch } : tag,
      ),
    );
  };

  const handleCoordBlur = (
    productId: string,
    axis: "coordinateX" | "coordinateY",
    raw: string,
  ) => {
    const parsed = parseCoord(raw);
    if (parsed !== null) {
      updateTag(productId, { [axis]: String(clampCoord(parsed)) });
    }
  };

  const handlePreviewClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!canTagProducts || !activePinId || !previewUrl || previewFailed) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = clampCoord(((event.clientX - rect.left) / rect.width) * 100);
    const y = clampCoord(((event.clientY - rect.top) / rect.height) * 100);
    updateTag(activePinId, {
      coordinateX: String(x),
      coordinateY: String(y),
    });
    clearFieldError("tags");
  };

  const validate = (): FieldErrors => {
    const errors: FieldErrors = {};

    if (!trimmedMedia) {
      errors.mediaUrl = "Media URL wajib diisi.";
    } else if (!isValidHttpUrl(trimmedMedia)) {
      errors.mediaUrl = "Media URL harus diawali http:// atau https://.";
    }

    if (mediaType === "VIDEO" && !trimmedThumb) {
      errors.thumbnailUrl = "Thumbnail URL wajib diisi untuk postingan video.";
    } else if (trimmedThumb && !isValidHttpUrl(trimmedThumb)) {
      errors.thumbnailUrl =
        "Thumbnail URL harus diawali http:// atau https://.";
    }

    if (mediaType === "VIDEO" && duration.trim() !== "") {
      const parsedDuration = Number(duration);
      if (!Number.isFinite(parsedDuration) || parsedDuration < 0) {
        errors.duration = "Durasi video harus berupa angka 0 atau lebih.";
      }
    }

    if (canTagProducts) {
      for (const tag of activeTags) {
        const parsedX = parseCoord(tag.coordinateX);
        const parsedY = parseCoord(tag.coordinateY);
        if (
          parsedX === null ||
          parsedX < 0 ||
          parsedX > 100 ||
          parsedY === null ||
          parsedY < 0 ||
          parsedY > 100
        ) {
          errors.tags =
            "Koordinat X dan Y setiap pin wajib berupa angka 0 hingga 100%.";
          break;
        }
        if (mediaType === "VIDEO") {
          const startVal = tag.timeStartSec.trim();
          const endVal = tag.timeEndSec.trim();
          if (
            startVal !== "" &&
            (!Number.isFinite(Number(startVal)) || Number(startVal) < 0)
          ) {
            errors.tags = "Waktu mulai pin harus berupa angka 0 atau lebih.";
            break;
          }
          if (
            endVal !== "" &&
            (!Number.isFinite(Number(endVal)) || Number(endVal) < 0)
          ) {
            errors.tags = "Waktu selesai pin harus berupa angka 0 atau lebih.";
            break;
          }
          if (
            startVal !== "" &&
            endVal !== "" &&
            Number(endVal) < Number(startVal)
          ) {
            errors.tags =
              "Waktu selesai pin tidak boleh lebih kecil dari waktu mulai.";
            break;
          }
        }
      }
    }

    return errors;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    const errors = validate();
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setSubmitError("Periksa kembali kolom yang ditandai sebelum menerbitkan.");
      setNeedsLogin(false);
      return;
    }

    setFieldErrors({});
    setSubmitError("");
    setNeedsLogin(false);
    setSubmitting(true);

    const productTags: CreatePostProductTagInput[] | undefined =
      canTagProducts && activeTags.length > 0
        ? activeTags.map((tag) => {
            const parsedX = parseCoord(tag.coordinateX) ?? 50;
            const parsedY = parseCoord(tag.coordinateY) ?? 50;
            const payloadTag: CreatePostProductTagInput = {
              productId: tag.product.id,
              coordinateX: clampCoord(parsedX),
              coordinateY: clampCoord(parsedY),
            };
            if (tag.variantId) payloadTag.variantId = tag.variantId;
            if (mediaType === "VIDEO") {
              if (tag.timeStartSec.trim() !== "") {
                payloadTag.timeStartSec = Number(tag.timeStartSec);
              }
              if (tag.timeEndSec.trim() !== "") {
                payloadTag.timeEndSec = Number(tag.timeEndSec);
              }
            }
            return payloadTag;
          })
        : undefined;

    const parsedDuration =
      mediaType === "VIDEO" && duration.trim() !== ""
        ? Number(duration)
        : undefined;

    try {
      const created = await createPost({
        caption: caption.trim() || undefined,
        mediaType,
        mediaUrl: trimmedMedia,
        thumbnailUrl: trimmedThumb || trimmedMedia,
        ...(parsedDuration !== undefined ? { duration: parsedDuration } : {}),
        ...(productTags ? { productTags } : {}),
      });
      onCreated(created.id);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 403) {
        setSubmitError(
          canTagProducts
            ? `Akses ditolak (403): pastikan Anda aktif dalam Creator Mode atau Merchant Mode untuk menerbitkan postingan ini. ${caught.message}`
            : `Akses ditolak (403): akun Anda tidak memiliki izin untuk aksi ini. ${caught.message}`,
        );
      } else if (caught instanceof ApiError && caught.status === 400) {
        setSubmitError(
          `Data belum valid (400): ${caught.message || "Periksa URL media dan produk yang ditautkan."}`,
        );
      } else if (caught instanceof ApiError && caught.status === 401) {
        setNeedsLogin(true);
        setSubmitError("Sesi Anda berakhir. Masuk kembali untuk menerbitkan postingan.");
      } else {
        setSubmitError(
          errorMessage(caught, "Gagal menerbitkan postingan. Coba lagi."),
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const roleBadgeLabel =
    activeRole === "merchant"
      ? "Merchant Mode"
      : activeRole === "creator"
        ? "Creator Mode"
        : "Buyer Mode";

  return (
    <div
      className="cpm-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) {
          onClose();
        }
      }}
    >
      <div
        className="cpm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cpm-title"
        aria-describedby="cpm-subtitle"
      >
        <header className="cpm-header">
          <div className="cpm-title-group">
            <h2 id="cpm-title" className="cpm-title">
              {canTagProducts ? "Buat Postingan Shoppable" : "Buat Postingan"}
            </h2>
            <p id="cpm-subtitle" className="cpm-subtitle">
              {canTagProducts
                ? "Publikasikan konten baru ke feed lengkap dengan pin produk interaktif."
                : "Bagikan foto, video, atau carousel baru ke feed SocMark."}
            </p>
            <span className={`cpm-role-chip ${activeRole}`}>
              {roleBadgeLabel}
            </span>
          </div>
          <button
            type="button"
            className="cpm-close-btn"
            onClick={onClose}
            disabled={submitting}
            aria-label="Tutup modal buat postingan"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </header>

        <form className="cpm-form" onSubmit={handleSubmit} noValidate>
          <div className="cpm-body">
            {submitError && (
              <div className="cpm-alert" role="alert">
                <span>{submitError}</span>
                {needsLogin && (
                  <Link href="/login?next=/feed" className="cpm-alert-link">
                    Masuk Sekarang
                  </Link>
                )}
              </div>
            )}

            <div className="cpm-grid">
              {/* Left Column: Core post fields */}
              <div className="cpm-col">
                <div className="cpm-field">
                  <div className="cpm-label-row">
                    <label className="cpm-label" htmlFor="cpm-caption">
                      Caption
                    </label>
                    <span className="cpm-char-count">
                      {caption.length}/{MAX_CAPTION_LENGTH}
                    </span>
                  </div>
                  <textarea
                    ref={captionRef}
                    id="cpm-caption"
                    className="cpm-textarea"
                    placeholder={
                      canTagProducts
                        ? "Bagikan cerita produk, tips gaya, atau tambahkan #hashtag..."
                        : "Bagikan cerita foto, ulasan, atau tambahkan #hashtag..."
                    }
                    maxLength={MAX_CAPTION_LENGTH}
                    value={caption}
                    onChange={(event) => setCaption(event.target.value)}
                  />
                </div>

                <div className="cpm-field">
                  <span className="cpm-label" id="cpm-media-type-label">
                    Tipe Media
                  </span>
                  <div
                    className="cpm-segmented"
                    role="radiogroup"
                    aria-labelledby="cpm-media-type-label"
                  >
                    {MEDIA_TYPES.map((option) => {
                      const active = mediaType === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={`cpm-seg-btn ${active ? "active" : ""}`}
                          onClick={() => {
                            setMediaType(option.value);
                            clearFieldError("thumbnailUrl");
                            clearFieldError("duration");
                            clearFieldError("tags");
                          }}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="cpm-field">
                  <label className="cpm-label" htmlFor="cpm-media-url">
                    Media URL<span className="cpm-required">*</span>
                  </label>
                  <input
                    id="cpm-media-url"
                    type="url"
                    className="cpm-input"
                    placeholder={
                      mediaType === "VIDEO"
                        ? "https://example.com/video/reel.mp4"
                        : "https://images.unsplash.com/photo-..."
                    }
                    value={mediaUrl}
                    aria-invalid={Boolean(fieldErrors.mediaUrl)}
                    onChange={(event) => {
                      setMediaUrl(event.target.value);
                      clearFieldError("mediaUrl");
                    }}
                  />
                  {fieldErrors.mediaUrl ? (
                    <p className="cpm-field-error" role="alert">
                      {fieldErrors.mediaUrl}
                    </p>
                  ) : (
                    <p className="cpm-hint">
                      Wajib URL lengkap diawali http:// atau https://.
                    </p>
                  )}
                </div>

                <div className="cpm-field">
                  <label className="cpm-label" htmlFor="cpm-thumbnail-url">
                    Thumbnail URL
                    {mediaType === "VIDEO" && (
                      <span className="cpm-required">*</span>
                    )}
                  </label>
                  <input
                    id="cpm-thumbnail-url"
                    type="url"
                    className="cpm-input"
                    placeholder="https://images.unsplash.com/photo-..."
                    value={thumbnailUrl}
                    aria-invalid={Boolean(fieldErrors.thumbnailUrl)}
                    onChange={(event) => {
                      setThumbnailUrl(event.target.value);
                      clearFieldError("thumbnailUrl");
                    }}
                  />
                  {fieldErrors.thumbnailUrl ? (
                    <p className="cpm-field-error" role="alert">
                      {fieldErrors.thumbnailUrl}
                    </p>
                  ) : (
                    <p className="cpm-hint">
                      {mediaType === "VIDEO"
                        ? "Wajib untuk sampul video."
                        : "Opsional. Bila kosong, otomatis menggunakan Media URL."}
                    </p>
                  )}
                </div>

                {mediaType === "VIDEO" && (
                  <div className="cpm-field">
                    <label className="cpm-label" htmlFor="cpm-duration">
                      Durasi Video (detik, opsional)
                    </label>
                    <input
                      id="cpm-duration"
                      type="number"
                      min="0"
                      step="0.1"
                      className="cpm-input"
                      placeholder="Contoh: 30"
                      value={duration}
                      aria-invalid={Boolean(fieldErrors.duration)}
                      onChange={(event) => {
                        setDuration(event.target.value);
                        clearFieldError("duration");
                      }}
                    />
                    {fieldErrors.duration && (
                      <p className="cpm-field-error" role="alert">
                        {fieldErrors.duration}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Right Column: Live Preview & Product Tagging */}
              <div className="cpm-col">
                <div className="cpm-preview-card">
                  <div className="cpm-label-row">
                    <span className="cpm-label">Pratinjau Langsung</span>
                    {canTagProducts && activeTags.length > 0 && (
                      <span className="cpm-char-count">
                        Pin aktif: #{activeTags.findIndex((t) => t.product.id === activePinId) + 1}
                      </span>
                    )}
                  </div>
                  <div
                    className={`cpm-preview-stage ${
                      canTagProducts &&
                      previewUrl &&
                      !previewFailed &&
                      activeTags.length > 0
                        ? "interactive"
                        : ""
                    }`}
                    onClick={canTagProducts ? handlePreviewClick : undefined}
                    role="presentation"
                  >
                    {previewUrl && !previewFailed ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={previewUrl}
                          alt="Pratinjau media postingan"
                          className="cpm-preview-img"
                          onError={() => setFailedPreviewUrl(previewUrl)}
                        />
                        {canTagProducts &&
                          activeTags.map((tag, index) => {
                            const isActive = tag.product.id === activePinId;
                            const parsedX = parseCoord(tag.coordinateX);
                            const parsedY = parseCoord(tag.coordinateY);
                            const visualX =
                              parsedX !== null ? clampCoord(parsedX) : 50;
                            const visualY =
                              parsedY !== null ? clampCoord(parsedY) : 50;
                            return (
                              <button
                                key={tag.product.id}
                                type="button"
                                className={`cpm-pin ${isActive ? "active" : ""}`}
                                style={{
                                  left: `${visualX}%`,
                                  top: `${visualY}%`,
                                }}
                                aria-label={`Pilih pin ${index + 1}: ${tag.product.title} (${visualX}%, ${visualY}%)`}
                                aria-pressed={isActive}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setActivePinProductId(tag.product.id);
                                }}
                              >
                                {index + 1}
                              </button>
                            );
                          })}
                        {canTagProducts && activeTags.length > 0 && (
                          <span className="cpm-preview-hint">
                            Klik gambar untuk memindahkan pin aktif
                          </span>
                        )}
                      </>
                    ) : (
                      <div className="cpm-preview-placeholder">
                        <svg
                          width="28"
                          height="28"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <rect x="3" y="3" width="18" height="18" rx="3" />
                          <circle cx="8.5" cy="8.5" r="1.5" />
                          <path d="M21 15l-5-5L5 21" />
                        </svg>
                        <span>
                          {previewFailed
                            ? "Gambar pratinjau gagal dimuat. Periksa kembali URL."
                            : mediaType === "VIDEO"
                              ? "Masukkan Thumbnail URL (http/https) untuk melihat pratinjau."
                              : "Masukkan Media URL (http/https) untuk melihat pratinjau."}
                        </span>
                      </div>
                    )}

                    {mediaType === "VIDEO" && (
                      <span className="cpm-preview-badge">
                        VIDEO{duration.trim() ? ` - ${duration.trim()}s` : ""}
                      </span>
                    )}
                    {mediaType === "CAROUSEL_IMAGE" && (
                      <span className="cpm-preview-badge">CAROUSEL</span>
                    )}
                  </div>
                </div>

                {/* Product Tagging gated strictly to Creator & Merchant */}
                {canTagProducts ? (
                  <div className="cpm-tags-section">
                    <button
                      type="button"
                      className="cpm-tags-toggle"
                      aria-expanded={tagsOpen}
                      onClick={() => setTagsOpen((prev) => !prev)}
                    >
                      <span className="cpm-tags-toggle-left">
                        <svg
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.1"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
                          <line x1="7" y1="7" x2="7.01" y2="7" />
                        </svg>
                        <span>Tautkan Produk (Opsional)</span>
                        {activeTags.length > 0 && (
                          <span className="cpm-tags-count">
                            {activeTags.length}/{MAX_TAGGED_PRODUCTS}
                          </span>
                        )}
                      </span>
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                        style={{
                          transform: tagsOpen ? "rotate(180deg)" : "none",
                          transition: "transform 0.15s ease",
                        }}
                      >
                        <path d="m6 9 6 6 6-6" />
                      </svg>
                    </button>

                    {tagsOpen && (
                      <div className="cpm-tags-content">
                        <div className="cpm-field">
                          <label className="cpm-label" htmlFor="cpm-product-search">
                            Cari produk aktif (maks. {MAX_TAGGED_PRODUCTS})
                          </label>
                          <input
                            id="cpm-product-search"
                            type="search"
                            className="cpm-input"
                            placeholder="Ketik nama produk..."
                            value={productQuery}
                            onChange={(event) => setProductQuery(event.target.value)}
                          />
                        </div>

                        {fieldErrors.tags && (
                          <p className="cpm-field-error" role="alert">
                            {fieldErrors.tags}
                          </p>
                        )}

                        <div className="cpm-picker-list" aria-live="polite">
                          {catalogLoading && (
                            <p className="cpm-state-note">Memuat produk aktif...</p>
                          )}
                          {!catalogLoading && catalogError && (
                            <p className="cpm-state-note error">{catalogError}</p>
                          )}
                          {!catalogLoading &&
                            !catalogError &&
                            catalogProducts.length === 0 && (
                              <p className="cpm-state-note">
                                Tidak ada produk aktif ditemukan.
                              </p>
                            )}
                          {!catalogLoading &&
                            !catalogError &&
                            catalogProducts.map((product) => {
                              const picked = activeTags.some(
                                (tag) => tag.product.id === product.id,
                              );
                              const disabled =
                                !picked &&
                                activeTags.length >= MAX_TAGGED_PRODUCTS;
                              return (
                                <button
                                  key={product.id}
                                  type="button"
                                  className={`cpm-picker-item ${picked ? "picked" : ""}`}
                                  aria-pressed={picked}
                                  disabled={disabled}
                                  onClick={() => toggleProductTag(product)}
                                >
                                  <ProductMiniThumb
                                    src={product.thumbnail}
                                    alt={product.title}
                                  />
                                  <span className="cpm-picker-meta">
                                    <span className="cpm-picker-title">
                                      {product.title}
                                    </span>
                                    <span className="cpm-picker-sub">
                                      {product.storeName} - {formatPrice(product.basePrice)}
                                    </span>
                                  </span>
                                  <span className="cpm-picker-badge">
                                    {picked ? "Terpilih" : "Tautkan"}
                                  </span>
                                </button>
                              );
                            })}
                        </div>

                        {activeTags.length > 0 && (
                          <div className="cpm-selected-list">
                            {activeTags.map((tag, index) => {
                              const isActive = tag.product.id === activePinId;
                              return (
                                <div
                                  key={tag.product.id}
                                  className={`cpm-selected-card ${isActive ? "active" : ""}`}
                                >
                                  <div className="cpm-selected-head">
                                    <button
                                      type="button"
                                      className="cpm-selected-index"
                                      aria-label={`Atur posisi pin ${index + 1}`}
                                      aria-pressed={isActive}
                                      onClick={() => setActivePinProductId(tag.product.id)}
                                    >
                                      <span className="cpm-selected-index-dot">
                                        {index + 1}
                                      </span>
                                    </button>
                                    <ProductMiniThumb
                                      src={tag.product.thumbnail}
                                      alt={tag.product.title}
                                    />
                                    <div className="cpm-picker-meta">
                                      <span className="cpm-picker-title">
                                        {tag.product.title}
                                      </span>
                                      <span className="cpm-picker-sub">
                                        {formatPrice(tag.product.basePrice)}
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      className="cpm-selected-remove"
                                      aria-label={`Hapus tag ${tag.product.title}`}
                                      onClick={() => removeTag(tag.product.id)}
                                    >
                                      <svg
                                        width="16"
                                        height="16"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth="2.2"
                                        strokeLinecap="round"
                                        aria-hidden="true"
                                      >
                                        <path d="M18 6 6 18M6 6l12 12" />
                                      </svg>
                                    </button>
                                  </div>

                                  <div className="cpm-coord-row">
                                    <div className="cpm-coord-field">
                                      <label htmlFor={`cpm-x-${tag.product.id}`}>
                                        Koordinat X (%)
                                      </label>
                                      <input
                                        id={`cpm-x-${tag.product.id}`}
                                        type="number"
                                        inputMode="decimal"
                                        min="0"
                                        max="100"
                                        step="0.5"
                                        className="cpm-coord-input"
                                        value={tag.coordinateX}
                                        onFocus={() => setActivePinProductId(tag.product.id)}
                                        onChange={(event) => {
                                          updateTag(tag.product.id, {
                                            coordinateX: event.target.value,
                                          });
                                          clearFieldError("tags");
                                        }}
                                        onBlur={(event) =>
                                          handleCoordBlur(
                                            tag.product.id,
                                            "coordinateX",
                                            event.target.value,
                                          )
                                        }
                                      />
                                    </div>
                                    <div className="cpm-coord-field">
                                      <label htmlFor={`cpm-y-${tag.product.id}`}>
                                        Koordinat Y (%)
                                      </label>
                                      <input
                                        id={`cpm-y-${tag.product.id}`}
                                        type="number"
                                        inputMode="decimal"
                                        min="0"
                                        max="100"
                                        step="0.5"
                                        className="cpm-coord-input"
                                        value={tag.coordinateY}
                                        onFocus={() => setActivePinProductId(tag.product.id)}
                                        onChange={(event) => {
                                          updateTag(tag.product.id, {
                                            coordinateY: event.target.value,
                                          });
                                          clearFieldError("tags");
                                        }}
                                        onBlur={(event) =>
                                          handleCoordBlur(
                                            tag.product.id,
                                            "coordinateY",
                                            event.target.value,
                                          )
                                        }
                                      />
                                    </div>
                                  </div>

                                  {tag.product.variants &&
                                    tag.product.variants.length > 0 && (
                                      <div className="cpm-coord-field">
                                        <label htmlFor={`cpm-var-${tag.product.id}`}>
                                          Varian (opsional)
                                        </label>
                                        <select
                                          id={`cpm-var-${tag.product.id}`}
                                          className="cpm-coord-input"
                                          value={tag.variantId}
                                          onChange={(event) =>
                                            updateTag(tag.product.id, {
                                              variantId: event.target.value,
                                            })
                                          }
                                        >
                                          <option value="">Semua varian</option>
                                          {tag.product.variants.map((variant) => (
                                            <option
                                              key={variant.id}
                                              value={variant.id}
                                            >
                                              {variant.name} (Stok {variant.stock})
                                            </option>
                                          ))}
                                        </select>
                                      </div>
                                    )}

                                  {mediaType === "VIDEO" && (
                                    <div className="cpm-coord-row">
                                      <div className="cpm-coord-field">
                                        <label htmlFor={`cpm-ts-${tag.product.id}`}>
                                          Mulai (dtk)
                                        </label>
                                        <input
                                          id={`cpm-ts-${tag.product.id}`}
                                          type="number"
                                          min="0"
                                          step="0.5"
                                          className="cpm-coord-input"
                                          placeholder="0"
                                          value={tag.timeStartSec}
                                          onChange={(event) => {
                                            updateTag(tag.product.id, {
                                              timeStartSec: event.target.value,
                                            });
                                            clearFieldError("tags");
                                          }}
                                        />
                                      </div>
                                      <div className="cpm-coord-field">
                                        <label htmlFor={`cpm-te-${tag.product.id}`}>
                                          Selesai (dtk)
                                        </label>
                                        <input
                                          id={`cpm-te-${tag.product.id}`}
                                          type="number"
                                          min="0"
                                          step="0.5"
                                          className="cpm-coord-input"
                                          placeholder="Penuh"
                                          value={tag.timeEndSec}
                                          onChange={(event) => {
                                            updateTag(tag.product.id, {
                                              timeEndSec: event.target.value,
                                            });
                                            clearFieldError("tags");
                                          }}
                                        />
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="cpm-buyer-note">
                    Fitur penautan pin produk (<strong>Tautkan Produk</strong>) tersedia saat aktif di <strong>Creator Mode</strong> atau <strong>Merchant Mode</strong>.
                  </div>
                )}
              </div>
            </div>
          </div>

          <footer className="cpm-footer">
            <button
              type="button"
              className="cpm-btn-secondary"
              onClick={onClose}
              disabled={submitting}
            >
              Batal
            </button>
            <button
              type="submit"
              className="cpm-btn-primary"
              disabled={submitting}
            >
              {submitting ? "Menerbitkan..." : "Terbitkan Postingan"}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
