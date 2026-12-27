import { ApiError, apiFetch, HAS_API } from "./api";

/* ------------------------------------------------------------------ */
/* Types (mirror the NestJS responses of Issue #44 / posts module)     */
/* ------------------------------------------------------------------ */

export interface FeedAuthor {
  userId: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  roles: string[];
}

export interface TaggedProduct {
  tagId: string;
  coordinate: { x: number; y: number };
  displayTime: { start: number; end: number | null };
  product: {
    id: string;
    name: string;
    basePrice: number;
    status: string;
    storeName: string;
    thumbnail: string;
    variant: { id: string; name: string; price: number } | null;
  };
}

export interface FeedPost {
  id: string;
  caption: string | null;
  mediaType: string;
  mediaUrl: string;
  thumbnailUrl: string | null;
  createdAt?: string;
  author: FeedAuthor;
  metrics: { likesCount: number; commentsCount: number; sharesCount: number };
  userContext: { isLiked: boolean; isFollowing: boolean };
  taggedProducts: TaggedProduct[];
}

export interface CreatePostProductTagInput {
  productId: string;
  variantId?: string;
  coordinateX: number;
  coordinateY: number;
}

export interface CreatePostPayload {
  caption?: string;
  mediaType?: "IMAGE" | "VIDEO" | "CAROUSEL_IMAGE" | "TEXT";
  mediaUrl: string;
  thumbnailUrl: string;
  duration?: number;
  productTags?: CreatePostProductTagInput[];
}

export interface CatalogProductSummary {
  id: string;
  title: string;
  basePrice: number;
  storeName: string;
  thumbnail: string;
}

export interface FeedPage {
  data: FeedPost[];
  nextCursor: string | null;
  hasMore: boolean;
}

export type FeedType = "for_you" | "following";

export interface CommentAuthor {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
}

export interface CommentItem {
  id: string;
  postId: string;
  parentCommentId: string | null;
  content: string;
  createdAt: string;
  author: CommentAuthor;
  isAuthor: boolean;
  replies?: CommentItem[];
}

export interface CommentPage {
  data: CommentItem[];
  totalCount: number;
  nextCursor: string | null;
  hasMore: boolean;
}

export interface QuickViewVariant {
  id: string;
  sku: string | null;
  name: string;
  price: number;
  stock: number;
}

export interface QuickViewData {
  product: {
    id: string;
    name: string;
    basePrice: number;
    thumbnail: string;
    images: string[];
    store: { id: string; ownerId?: string | null; name: string };
    variants: QuickViewVariant[];
  };
}

/* ------------------------------------------------------------------ */
/* Request helper                                                      */
/* ------------------------------------------------------------------ */

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!HAS_API) {
    throw new ApiError("NEXT_PUBLIC_API_URL belum diatur. Hubungkan frontend ke backend SocMark.", 0);
  }

  let res: Response;
  try {
    res = await apiFetch(path, init);
  } catch {
    throw new ApiError("Tidak dapat terhubung ke server. Coba lagi nanti.", 0);
  }

  const data = (await res.json().catch(() => null)) as
    | (T & { message?: string | string[] })
    | null;

  if (!res.ok) {
    const raw = data?.message;
    const message = Array.isArray(raw) ? raw.join(", ") : raw;
    throw new ApiError(message || "Terjadi kesalahan. Coba lagi.", res.status);
  }
  return data as T;
}

/** True when the backend rejected the request because the user is not logged in. */
export function isAuthError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

export function errorMessage(error: unknown, fallback = "Terjadi kesalahan. Coba lagi."): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/* ------------------------------------------------------------------ */
/* Endpoints                                                           */
/* ------------------------------------------------------------------ */

export function fetchFeed(options: {
  feedType?: FeedType;
  cursor?: string | null;
  limit?: number;
}): Promise<FeedPage> {
  const params = new URLSearchParams();
  params.set("feedType", options.feedType ?? "for_you");
  params.set("limit", String(options.limit ?? 10));
  if (options.cursor) params.set("cursor", options.cursor);
  return requestJson<FeedPage>(`/api/v1/feed?${params.toString()}`, {
    cache: "no-store",
  });
}

export function fetchPostById(postId: string): Promise<FeedPost> {
  return requestJson<FeedPost>(`/api/v1/posts/${encodeURIComponent(postId)}`, {
    cache: "no-store",
  });
}

export function toggleLike(postId: string): Promise<{ isLiked: boolean; likesCount: number }> {
  return requestJson(`/api/v1/posts/${encodeURIComponent(postId)}/like`, { method: "POST" });
}

export function fetchComments(
  postId: string,
  options: { cursor?: string | null; limit?: number } = {},
): Promise<CommentPage> {
  const params = new URLSearchParams();
  params.set("limit", String(options.limit ?? 10));
  if (options.cursor) params.set("cursor", options.cursor);
  return requestJson<CommentPage>(
    `/api/v1/posts/${encodeURIComponent(postId)}/comments?${params.toString()}`,
  );
}

export function createComment(
  postId: string,
  content: string,
): Promise<{ comment: CommentItem; commentsCount: number }> {
  return requestJson(`/api/v1/posts/${encodeURIComponent(postId)}/comments`, {
    method: "POST",
    body: JSON.stringify({ content }),
  });
}

export function deleteComment(
  postId: string,
  commentId: string,
): Promise<{ success: boolean; deletedCount: number; commentsCount: number }> {
  return requestJson(
    `/api/v1/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
    { method: "DELETE" },
  );
}

export function fetchQuickView(postId: string, productId: string): Promise<QuickViewData> {
  return requestJson<QuickViewData>(
    `/api/v1/posts/${encodeURIComponent(postId)}/products/${encodeURIComponent(productId)}/quick-view`,
  );
}

export function createPost(payload: CreatePostPayload): Promise<{ id: string }> {
  return requestJson<{ id: string }>("/api/v1/posts", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

interface RawCatalogProduct {
  id: string;
  title?: string;
  name?: string;
  basePrice: number | string;
  images?: { imageUrl?: string }[];
  shop?: { shopName?: string; name?: string } | null;
}

export async function searchCatalogProducts(
  search = "",
  limit = 8,
): Promise<CatalogProductSummary[]> {
  const params = new URLSearchParams({
    page: "1",
    limit: String(limit),
    sort: "latest",
  });
  if (search.trim()) params.set("search", search.trim());
  const payload = await requestJson<{ data?: RawCatalogProduct[] }>(
    `/api/v1/products?${params.toString()}`,
  );
  const items = Array.isArray(payload?.data) ? payload.data : [];
  return items.map((item) => ({
    id: item.id,
    title: item.title || item.name || "Produk SocMark",
    basePrice: Number(item.basePrice) || 0,
    storeName: item.shop?.shopName || item.shop?.name || "SocMark Store",
    thumbnail: item.images?.[0]?.imageUrl || FALLBACK_IMAGE,
  }));
}

/* ------------------------------------------------------------------ */
/* Display helpers                                                     */
/* ------------------------------------------------------------------ */

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function formatPrice(value: number): string {
  return usd.format(value);
}

export const FALLBACK_IMAGE = "/images/cover.jpg";

export function postImage(post: FeedPost): string {
  const thumb = post.thumbnailUrl?.trim() || "";
  if (thumb && !thumb.includes("storage.socmark.id")) return thumb;
  if (post.mediaType !== "VIDEO" && post.mediaUrl && !post.mediaUrl.includes("storage.socmark.id")) {
    return post.mediaUrl;
  }
  const taggedThumb = post.taggedProducts[0]?.product.thumbnail?.trim() || "";
  if (taggedThumb) return taggedThumb;
  if (thumb) return thumb;
  return FALLBACK_IMAGE;
}

export function authorName(author: { displayName: string | null; username: string }): string {
  return author.displayName?.trim() || author.username;
}

export function authorInitial(author: { displayName: string | null; username: string }): string {
  return authorName(author).charAt(0).toUpperCase() || "?";
}

/** Relative time ("5 mnt lalu") from an ISO timestamp. */
export function formatTimeAgo(iso: string): string {
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return "";
  const seconds = Math.max(0, Math.floor((Date.now() - time) / 1000));
  if (seconds < 60) return "baru saja";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} mnt lalu`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} jam lalu`;
  return `${Math.floor(hours / 24)} hari lalu`;
}

/** Hashtags written in a caption, lowercased and de-duplicated (without the leading #). */
export function extractHashtags(caption: string | null): string[] {
  if (!caption) return [];
  const found = caption.match(/#[\p{L}\p{N}_]+/gu) ?? [];
  return Array.from(new Set(found.map((tag) => tag.slice(1).toLowerCase())));
}