import { authHeaders, STORAGE_KEYS, writeStorage } from "./session";

export const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/$/, "");

/** True when a backend URL is configured. Otherwise the app runs in demo mode. */
export const HAS_API = API_BASE.length > 0;

/**
 * fetch wrapper that injects `Authorization: Bearer <jwt>` and
 * `X-Active-Role: <ROLE>` on every call, reading the latest session at call time
 * so a role switch applies to the very next request without a reload.
 */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const injected = authHeaders();
  for (const [key, value] of Object.entries(injected)) {
    if (!headers.has(key)) headers.set(key, value);
  }
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  return fetch(`${API_BASE}${path}`, { ...init, headers });
}

/** @format */

export const API_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError('Tidak dapat terhubung ke server. Coba lagi nanti.', 0);
  }

  const data = await res.json().catch(() => null);

  if (!res.ok) {
    const message =
      Array.isArray(data?.message) ? data.message.join(', ') : data?.message;
    throw new ApiError(message || 'Terjadi kesalahan. Coba lagi.', res.status);
  }

  return data as T;
}

export function saveToken(token: string, remember: boolean) {
  const storage = remember ? localStorage : sessionStorage;
  storage.setItem('accessToken', token);
  writeStorage(STORAGE_KEYS.token, token);
}

export type ApiOrderStatus =
  | "pending_payment"
  | "paid"
  | "processing"
  | "shipped"
  | "delivered"
  | "completed"
  | "disputed"
  | "cancelled";

export type ApiPaymentStatus =
  | "initiated"
  | "in_escrow"
  | "released_to_seller"
  | "refunded";

export interface ApiTrackingEvent {
  label: string;
  time: string;
}

export interface ApiOrderItem {
  id: string;
  productId: string;
  variantId?: string | null;
  itemTitle: string;
  variantTitle?: string | null;
  unitPrice: number;
  quantity: number;
  totalPrice: number;
  imageUrl?: string | null;
}

export interface ApiEscrowTransaction {
  id: string;
  paymentStatus: ApiPaymentStatus;
  grossAmount: number;
  netSellerPayout: number;
  payoutReleaseDue?: string | null;
  releasedAt?: string | null;
  createdAt?: string;
}

export interface ApiShippingAddress {
  name?: string;
  fullName?: string;
  recipientName?: string;
  phone?: string;
  full?: string;
  address?: string;
  street?: string;
  city?: string;
  province?: string;
  state?: string;
  postalCode?: string;
  zip?: string;
  country?: string;
  notes?: string;
  [key: string]: unknown;
}

export interface ApiOrder {
  id: string;
  orderNumber: string;
  buyerId?: string;
  sellerId?: string | null;
  shopId?: string;
  status: ApiOrderStatus;
  subtotal: number;
  shippingFee: number;
  platformFee: number;
  taxAmount: number;
  totalAmount: number;
  shippingAddress?: ApiShippingAddress | null;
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
  escrowTransaction?: ApiEscrowTransaction | null;
  escrowStatus?: ApiPaymentStatus | null;
  tracking?: {
    currentStep: number;
    events: ApiTrackingEvent[];
  };
  disputeReason?: string;
}

export interface ListOrdersParams {
  status?: ApiOrderStatus;
  page?: number;
  limit?: number;
}

export interface ListOrdersResponse {
  data: ApiOrder[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

async function requestOrderJson<T>(
  path: string,
  init: RequestInit = {},
  fallbackMessage = "Terjadi kesalahan saat memproses pesanan.",
): Promise<T> {
  let res: Response;
  try {
    res = await apiFetch(path, init);
  } catch {
    throw new ApiError("Tidak dapat terhubung ke server. Coba lagi nanti.", 0);
  }

  const data = (await res.json().catch(() => null)) as
    | { message?: string | string[] }
    | null;

  if (!res.ok) {
    const message = Array.isArray(data?.message)
      ? data.message.join(", ")
      : data?.message;
    throw new ApiError(message || fallbackMessage, res.status);
  }

  return data as T;
}

export async function fetchOrders(
  params: ListOrdersParams = {},
): Promise<ListOrdersResponse> {
  const query = new URLSearchParams();
  if (params.status) query.set("status", params.status);
  if (typeof params.page === "number") query.set("page", String(params.page));
  if (typeof params.limit === "number") query.set("limit", String(params.limit));
  const suffix = query.toString() ? `?${query.toString()}` : "";

  return requestOrderJson<ListOrdersResponse>(
    `/api/v1/orders${suffix}`,
    { method: "GET" },
    "Gagal memuat daftar pesanan.",
  );
}

export async function fetchOrderById(orderId: string): Promise<ApiOrder> {
  return requestOrderJson<ApiOrder>(
    `/api/v1/orders/${encodeURIComponent(orderId)}`,
    { method: "GET" },
    "Gagal memuat detail pesanan.",
  );
}

export async function confirmOrderDelivery(orderId: string): Promise<ApiOrder> {
  return requestOrderJson<ApiOrder>(
    `/api/v1/orders/${encodeURIComponent(orderId)}/confirm-delivery`,
    { method: "POST" },
    "Gagal mengkonfirmasi pengiriman.",
  );
}

export async function submitOrderDispute(
  orderId: string,
  reason: string,
): Promise<ApiOrder> {
  return requestOrderJson<ApiOrder>(
    `/api/v1/orders/${encodeURIComponent(orderId)}/dispute`,
    {
      method: "POST",
      body: JSON.stringify({ reason }),
    },
    "Gagal mengirim dispute.",
  );
}

export async function updateOrderShipment(
  orderId: string,
  payload: { shippingCarrier: string; trackingNumber: string },
): Promise<ApiOrder> {
  return requestOrderJson<ApiOrder>(
    `/api/v1/orders/${encodeURIComponent(orderId)}/ship`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
    "Gagal memperbarui informasi pengiriman.",
  );
}

export interface AiGroundedProduct {
  id: string;
  title: string;
  slug: string;
  description: string;
  basePrice: number;
  currency: string;
  shopName: string;
  category: string | null;
  imageUrl: string | null;
  inStock: boolean;
}

export interface AiGroundedOrder {
  id: string;
  orderNumber: string;
  status: string;
  totalAmount: number;
  shopName: string;
  shippingCarrier: string | null;
  trackingNumber: string | null;
  escrowStatus: string | null;
  payoutReleaseDue: string | null;
  releasedAt: string | null;
  items: Array<{
    itemTitle: string;
    quantity: number;
    totalPrice: number;
  }>;
}

export interface AiChatHistoryItem {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiChatResponse {
  reply: string;
  source: 'llm' | 'fallback';
  model: string | null;
  authRequiredForOrder: boolean;
  products: AiGroundedProduct[];
  orders: AiGroundedOrder[];
}

export interface AiRecommendResponse {
  query: string;
  reasoning: string;
  source: 'llm' | 'fallback';
  model: string | null;
  recommendations: AiGroundedProduct[];
}

export interface AiSellerAssistResponse {
  mode: 'product_description' | 'reply_suggestion';
  draft: string;
  source: 'llm' | 'fallback';
  model: string | null;
}

async function parseApiJson<T>(
  res: Response,
  fallbackMessage = 'Request failed. Please try again.',
): Promise<T> {
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const message = Array.isArray(data?.message)
      ? data.message.join(', ')
      : data?.message;
    throw new ApiError(message || fallbackMessage, res.status);
  }
  return data as T;
}

async function requestApiJson<T>(
  path: string,
  init: RequestInit = {},
  fallbackMessage = 'Request failed. Please try again.',
): Promise<T> {
  let res: Response;
  try {
    res = await apiFetch(path, init);
  } catch {
    throw new ApiError('Tidak dapat terhubung ke server. Coba lagi nanti.', 0);
  }
  return parseApiJson<T>(res, fallbackMessage);
}

export async function aiBotChat(payload: {
  message: string;
  orderNumber?: string;
  history?: AiChatHistoryItem[];
}): Promise<AiChatResponse> {
  return requestApiJson<AiChatResponse>(
    '/api/v1/ai-bot/chat',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    'Unable to reach AI Assistant.',
  );
}

export async function aiBotRecommend(payload: {
  query: string;
  minPrice?: number;
  maxPrice?: number;
  category?: string;
  limit?: number;
}): Promise<AiRecommendResponse> {
  return requestApiJson<AiRecommendResponse>(
    '/api/v1/ai-bot/recommend',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    'Unable to reach AI Assistant.',
  );
}

export async function aiBotSellerAssist(payload: {
  mode: 'product_description' | 'reply_suggestion';
  prompt: string;
  productTitle?: string;
  buyerMessage?: string;
  targetPrice?: number;
}): Promise<AiSellerAssistResponse> {
  return requestApiJson<AiSellerAssistResponse>(
    '/api/v1/ai-bot/seller-assist',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    'Unable to reach AI Assistant.',
  );
}

// ================= Direct Messaging & Offers API (#46 / #52) =================

export type ApiOfferStatus = 'pending' | 'accepted' | 'declined' | 'expired';

export interface ChatPartnerDto {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  isVerified: boolean;
}

export interface ChatProductPreviewDto {
  id: string;
  title: string;
  slug: string;
  basePrice: number;
  currency: string;
  status: string;
  thumbnail: string | null;
  sellerId?: string | null;
}

export interface ChatMessageDto {
  id: string;
  conversationId: string;
  senderId: string;
  body: string | null;
  attachmentUrls: string[];
  isOffer: boolean;
  offerAmount: number | null;
  offerStatus: ApiOfferStatus | null;
  createdAt: string;
  sender?: ChatPartnerDto;
}

export interface ConversationDto {
  id: string;
  participantOne: string;
  participantTwo: string;
  associatedProductId: string | null;
  updatedAt: string;
  partner: ChatPartnerDto;
  associatedProduct: ChatProductPreviewDto | null;
  lastMessage: ChatMessageDto | null;
}

export interface ConversationListResponse {
  items: ConversationDto[];
  total: number;
}

export interface MessagesPageResponse {
  conversationId: string;
  items: ChatMessageDto[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export async function fetchConversations(): Promise<ConversationListResponse> {
  return requestApiJson<ConversationListResponse>(
    '/api/v1/conversations',
    { method: 'GET' },
    'Gagal memuat daftar percakapan.',
  );
}

export async function createConversation(payload: {
  recipientId: string;
  associatedProductId?: string;
}): Promise<ConversationDto> {
  return requestApiJson<ConversationDto>(
    '/api/v1/conversations',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    'Gagal memulai percakapan baru.',
  );
}

export async function fetchConversationMessages(
  conversationId: string,
  page = 1,
  limit = 50,
): Promise<MessagesPageResponse> {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  return requestApiJson<MessagesPageResponse>(
    `/api/v1/conversations/${encodeURIComponent(conversationId)}/messages?${params.toString()}`,
    { method: 'GET' },
    'Gagal memuat riwayat pesan.',
  );
}

export async function sendConversationMessage(
  conversationId: string,
  payload: {
    body?: string;
    attachmentUrls?: string[];
    isOffer?: boolean;
    offerAmount?: number;
  },
): Promise<ChatMessageDto> {
  return requestApiJson<ChatMessageDto>(
    `/api/v1/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    'Gagal mengirim pesan.',
  );
}

export async function respondToOffer(
  messageId: string,
  action: 'accept' | 'decline',
): Promise<ChatMessageDto> {
  return requestApiJson<ChatMessageDto>(
    `/api/v1/messages/${encodeURIComponent(messageId)}/offer`,
    {
      method: 'PATCH',
      body: JSON.stringify({ action }),
    },
    'Gagal memproses penawaran.',
  );
}

// ================= User Profiles & Social Graph API (#46 / #52) =================

export interface UserCreatorProfileDto {
  id: string;
  contentNiche: string[];
  socialLinks: Record<string, unknown>;
  portfolioUrl: string | null;
  status: string;
  createdAt: string;
}

export interface UserShopSummaryDto {
  id: string;
  shopName: string;
  slug: string;
  description: string | null;
  logoUrl: string | null;
  bannerUrl: string | null;
  ratingAvg: number | null;
  reviewCount: number | null;
}

export interface UserPostSummaryDto {
  id: string;
  caption: string | null;
  mediaType: string;
  mediaUrl: string;
  thumbnailUrl: string;
  status: string;
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  createdAt: string;
}

export interface UserProfileDto {
  id: string;
  username: string;
  displayName: string;
  bio: string | null;
  avatarUrl: string | null;
  coverPhotoUrl: string | null;
  isVerified: boolean;
  createdAt: string;
  followersCount: number;
  followingCount: number;
  postsCount: number;
  totalLikes: number;
  isFollowing: boolean;
  isOwnProfile: boolean;
  creatorProfile: UserCreatorProfileDto | null;
  shop: UserShopSummaryDto | null;
  posts: UserPostSummaryDto[];
}

export interface FollowActionResponse {
  targetUserId: string;
  isFollowing: boolean;
  followersCount: number;
}

export interface FollowUserSummaryDto {
  id: string;
  username: string;
  displayName: string;
  bio: string | null;
  avatarUrl: string | null;
  coverPhotoUrl: string | null;
  isVerified: boolean;
  createdAt: string;
  followedAt: string;
  isFollowing: boolean;
}

export interface FollowListResponse {
  userId: string;
  items: FollowUserSummaryDto[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export async function fetchMyProfile(): Promise<UserProfileDto> {
  return requestApiJson<UserProfileDto>(
    '/api/v1/users/me',
    { method: 'GET' },
    'Gagal memuat profil Anda.',
  );
}

export async function fetchUserProfile(username: string): Promise<UserProfileDto> {
  return requestApiJson<UserProfileDto>(
    `/api/v1/users/${encodeURIComponent(username)}`,
    { method: 'GET' },
    'Gagal memuat profil pengguna.',
  );
}

export async function updateMyProfile(payload: {
  displayName?: string;
  bio?: string | null;
  avatarUrl?: string | null;
  coverPhotoUrl?: string | null;
}): Promise<UserProfileDto> {
  return requestApiJson<UserProfileDto>(
    '/api/v1/users/me',
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    'Gagal menyimpan perubahan profil.',
  );
}

export async function followUser(userId: string): Promise<FollowActionResponse> {
  return requestApiJson<FollowActionResponse>(
    `/api/v1/users/${encodeURIComponent(userId)}/follow`,
    { method: 'POST' },
    'Gagal mengikuti pengguna.',
  );
}

export async function unfollowUser(userId: string): Promise<FollowActionResponse> {
  return requestApiJson<FollowActionResponse>(
    `/api/v1/users/${encodeURIComponent(userId)}/follow`,
    { method: 'DELETE' },
    'Gagal berhenti mengikuti pengguna.',
  );
}

export async function fetchFollowers(
  userId: string,
  page = 1,
  limit = 20,
): Promise<FollowListResponse> {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  return requestApiJson<FollowListResponse>(
    `/api/v1/users/${encodeURIComponent(userId)}/followers?${params.toString()}`,
    { method: 'GET' },
    'Gagal memuat daftar pengikut.',
  );
}

export async function fetchFollowing(
  userId: string,
  page = 1,
  limit = 20,
): Promise<FollowListResponse> {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  return requestApiJson<FollowListResponse>(
    `/api/v1/users/${encodeURIComponent(userId)}/following?${params.toString()}`,
    { method: 'GET' },
    'Gagal memuat daftar diikuti.',
  );
}

// ================= Multi-Shop Checkout & Escrow API (#42 / #48) =================

export type CheckoutCourier = 'express' | 'standard';
export type CheckoutPaymentMethod = 'va' | 'card' | 'wallet';

export interface CheckoutShippingAddressDto {
  name: string;
  phone: string;
  full: string;
  city?: string;
  postalCode?: string;
  country?: string;
  notes?: string;
}

export interface CheckoutItemInputDto {
  productId: string;
  variantId?: string;
  quantity: number;
}

export interface CheckoutPreviewItemDto {
  productId: string;
  variantId: string | null;
  itemTitle: string;
  variantTitle: string | null;
  unitPrice: number;
  listUnitPrice?: number;
  isNegotiatedPrice?: boolean;
  quantity: number;
  totalPrice: number;
  imageUrl: string | null;
}

export interface CheckoutPreviewShopDto {
  shopId: string;
  shopName: string;
  shopSlug: string;
  itemCount: number;
  subtotal: number;
  shippingFee: number;
  platformFee: number;
  taxAmount: number;
  totalAmount: number;
  netSellerPayout: number;
  items: CheckoutPreviewItemDto[];
}

export interface CheckoutPreviewResponseDto {
  courier: CheckoutCourier;
  courierLabel: string;
  paymentMethod: CheckoutPaymentMethod | null;
  currency: string;
  shopCount: number;
  itemCount: number;
  shops: CheckoutPreviewShopDto[];
  summary: {
    subtotal: number;
    shippingFee: number;
    platformFee: number;
    taxAmount: number;
    totalAmount: number;
  };
}

export interface CheckoutEscrowDto {
  id: string;
  orderId: string;
  paymentProcessorRef: string;
  paymentStatus: string;
  grossAmount: number;
  netSellerPayout: number;
  payoutReleaseDue: string | null;
  releasedAt: string | null;
  createdAt: string;
}

export interface CheckoutOrderDto {
  id: string;
  orderNumber: string;
  buyerId: string;
  shopId: string;
  status: string;
  subtotal: number;
  shippingFee: number;
  platformFee: number;
  taxAmount: number;
  totalAmount: number;
  shippingAddress: CheckoutShippingAddressDto;
  shippingCarrier: string | null;
  trackingNumber: string | null;
  createdAt: string;
  updatedAt: string;
  shop: {
    id: string;
    shopName: string;
    slug: string;
    logoUrl: string | null;
  } | null;
  items: Array<{
    id: string;
    productId: string;
    variantId: string | null;
    itemTitle: string;
    variantTitle: string | null;
    unitPrice: number;
    quantity: number;
    totalPrice: number;
    imageUrl: string | null;
  }>;
  escrowTransaction: CheckoutEscrowDto | null;
  escrowStatus: string | null;
}

export interface CheckoutCreateResponseDto {
  orderCount: number;
  paymentMethod: CheckoutPaymentMethod;
  courier: CheckoutCourier;
  totalAmount: number;
  orders: CheckoutOrderDto[];
}

export interface ApiCartItemDto {
  id: string;
  productId: string;
  name: string;
  thumbnail: string;
  variantId: string | null;
  variantName: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  inventoryQuantity: number | null;
  isAvailable: boolean;
  sourcePostId: string | null;
}

export interface ApiCartResponseDto {
  cartItemCount: number;
  subtotal: number;
  shops: Array<{
    shopId: string;
    shopName: string;
    itemCount: number;
    subtotal: number;
    items: ApiCartItemDto[];
  }>;
}

export async function fetchServerCart(): Promise<ApiCartResponseDto> {
  return requestApiJson<ApiCartResponseDto>(
    '/api/v1/cart/items',
    { method: 'GET' },
    'Failed to load shopping cart.',
  );
}

export async function previewCheckout(payload: {
  courier?: CheckoutCourier;
  paymentMethod?: CheckoutPaymentMethod;
  cartItemIds?: string[];
  items?: CheckoutItemInputDto[];
  shippingAddress?: CheckoutShippingAddressDto;
}): Promise<CheckoutPreviewResponseDto> {
  return requestApiJson<CheckoutPreviewResponseDto>(
    '/api/v1/checkout/preview',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    'Failed to load checkout summary.',
  );
}

export async function createCheckout(payload: {
  shippingAddress: CheckoutShippingAddressDto;
  paymentMethod: CheckoutPaymentMethod;
  courier?: CheckoutCourier;
  cartItemIds?: string[];
  items?: CheckoutItemInputDto[];
}): Promise<CheckoutCreateResponseDto> {
  return requestApiJson<CheckoutCreateResponseDto>(
    '/api/v1/checkout',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    'Failed to create checkout order.',
  );
}

export async function payCheckoutOrder(
  orderId: string,
  payload: {
    paymentMethod?: CheckoutPaymentMethod;
    paymentProcessorRef?: string;
  } = {},
): Promise<CheckoutOrderDto> {
  return requestApiJson<CheckoutOrderDto>(
    `/api/v1/checkout/${encodeURIComponent(orderId)}/pay`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    'Failed to confirm escrow payment.',
  );
}

// ================= Creator Onboarding & Merchant KYC API (#74) =================

export interface UserRoleEntryDto {
  roleId: string;
  name: string;
  description: string;
  status: string;
  metadata: Record<string, unknown> | null;
}

export interface MyRolesResponseDto {
  activeRole: string;
  roles: UserRoleEntryDto[];
  context: {
    store: {
      id: string;
      shopName: string;
      slug: string;
    } | null;
  };
}

export interface CreatorOnboardingPayload {
  contentNiche: string[];
  socialLinks?: Record<string, string>;
  portfolioUrl?: string;
}

export interface CreatorOnboardingResponseDto {
  message: string;
  profile: {
    id: string;
    userId: string;
    contentNiche: string[];
    socialLinks: Record<string, string>;
    portfolioUrl: string | null;
    status: string;
  };
  role: string;
  status: string;
}

export interface MerchantKycPayload {
  storeName: string;
  storeSlug: string;
  idCardNumber: string;
  taxIdNumber?: string;
  bankAccount: {
    bankName: string;
    accountNumber: string;
    holderName: string;
  };
  warehouseAddress: {
    subDistrictId: string;
    postalCode: string;
    address: string;
    latitude?: number;
    longitude?: number;
  };
  documents: Record<string, string>;
}

export interface MerchantKycResponseDto {
  message: string;
  kycId: string;
  status: string;
}

export async function fetchMyRoles(): Promise<MyRolesResponseDto> {
  return requestApiJson<MyRolesResponseDto>(
    '/api/v1/me/roles',
    { method: 'GET' },
    'Gagal memuat daftar role akun.',
  );
}

export async function submitCreatorOnboarding(
  payload: CreatorOnboardingPayload,
): Promise<CreatorOnboardingResponseDto> {
  return requestApiJson<CreatorOnboardingResponseDto>(
    '/api/v1/onboarding/creator',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    'Gagal mengirim pendaftaran Creator.',
  );
}

export async function submitMerchantKyc(
  payload: MerchantKycPayload,
): Promise<MerchantKycResponseDto> {
  return requestApiJson<MerchantKycResponseDto>(
    '/api/v1/onboarding/merchant/kyc',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    'Gagal mengirim dokumen KYC Merchant.',
  );
}

export interface MerchantDashboardShopDto {
  id: string;
  shopName: string;
  slug: string;
  description: string | null;
  logoUrl: string | null;
  bannerUrl: string | null;
  ratingAvg: number;
  reviewCount: number;
  createdAt: string;
}

export interface MerchantDashboardCategoryDto {
  id: number;
  name: string;
  slug: string;
}

export interface MerchantDashboardStatsDto {
  totalRevenue: number;
  escrowHeldAmount: number;
  totalOrders: number;
  pendingPaymentCount: number;
  pendingShipmentCount: number;
  shippedCount: number;
  completedCount: number;
  disputedCount: number;
  cancelledCount: number;
  totalProducts: number;
  activeProducts: number;
  draftProducts: number;
  archivedProducts: number;
  outOfStockProducts: number;
  lowStockCount: number;
  totalPosts: number;
  totalPostLikes: number;
  totalPostComments: number;
  tagClicks: number;
  quickCartAdds: number;
  ordersByStatus: Record<string, number>;
}

export interface MerchantDashboardOrderDto {
  id: string;
  orderNumber: string;
  status: ApiOrderStatus;
  buyerId: string;
  buyerName: string;
  buyerUsername: string;
  totalAmount: number;
  netSellerPayout: number;
  escrowStatus: ApiPaymentStatus | null;
  shippingCarrier: string | null;
  trackingNumber: string | null;
  itemCount: number;
  firstItemTitle: string;
  firstItemImage: string | null;
  createdAt: string;
}

export interface MerchantDashboardProductDto {
  id: string;
  title: string;
  slug: string;
  description: string;
  condition: 'brand_new' | 'like_new' | 'good' | 'fair';
  basePrice: number;
  currency: string;
  status: 'active' | 'draft' | 'archived' | 'out_of_stock';
  categoryId: number | null;
  categoryName: string;
  thumbnail: string | null;
  images: string[];
  primarySku: string | null;
  variantCount: number;
  totalStock: number | null;
  soldUnits: number;
  createdAt: string;
}

export interface MerchantLowStockVariantDto {
  variantId: string;
  productId: string;
  productTitle: string;
  variantName: string;
  sku: string | null;
  stock: number;
  thumbnail: string | null;
}

export interface MerchantDashboardPostDto {
  id: string;
  caption: string;
  mediaType: string;
  thumbnailUrl: string;
  likesCount: number;
  commentsCount: number;
  taggedProductsCount: number;
  createdAt: string;
}

export interface MerchantDashboardChatDto {
  id: string;
  partnerId: string;
  partnerName: string;
  partnerUsername: string;
  partnerAvatarUrl: string | null;
  productId: string | null;
  productTitle: string | null;
  lastMessage: string | null;
  isOffer: boolean;
  offerAmount: number | null;
  offerStatus: string | null;
  updatedAt: string;
}

export interface MerchantRevenueTrendPoint {
  date: string;
  label: string;
  revenue: number;
  orders: number;
}

export interface MerchantDashboardDto {
  shop: MerchantDashboardShopDto | null;
  categories: MerchantDashboardCategoryDto[];
  revenueTrend: MerchantRevenueTrendPoint[];
  stats: MerchantDashboardStatsDto;
  recentOrders: MerchantDashboardOrderDto[];
  products: MerchantDashboardProductDto[];
  lowStockVariants: MerchantLowStockVariantDto[];
  recentPosts: MerchantDashboardPostDto[];
  recentChats: MerchantDashboardChatDto[];
}

export interface UpdateOrderStatusPayload {
  status: ApiOrderStatus;
  shippingCarrier?: string;
  trackingNumber?: string;
}

export interface BulkUpdateOrderStatusPayload {
  orderIds: string[];
  status: ApiOrderStatus;
  shippingCarrier?: string;
  trackingNumber?: string;
}

export interface BulkUpdateOrderStatusResponse {
  updatedCount: number;
  failedCount: number;
  results: Array<{
    orderId: string;
    ok: boolean;
    status?: ApiOrderStatus;
    error?: string;
  }>;
}

export interface SaveMerchantProductPayload {
  name: string;
  description: string;
  basePrice: number;
  categoryId?: number | null;
  status?: 'active' | 'draft' | 'archived' | 'out_of_stock';
  condition?: 'brand_new' | 'like_new' | 'good' | 'fair';
  stock?: number;
  sku?: string;
  images?: string[];
}

export interface UpdateMerchantShopPayload {
  shopName?: string;
  slug?: string;
  description?: string | null;
  logoUrl?: string | null;
  bannerUrl?: string | null;
}

export async function fetchMerchantDashboard(): Promise<MerchantDashboardDto> {
  return requestApiJson<MerchantDashboardDto>(
    '/api/v1/merchant/dashboard',
    { cache: 'no-store' },
    'Gagal memuat dashboard merchant.',
  );
}

export async function updateOrderStatus(
  orderId: string,
  payload: UpdateOrderStatusPayload,
): Promise<ApiOrder> {
  return requestApiJson<ApiOrder>(
    `/api/v1/orders/${encodeURIComponent(orderId)}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    'Gagal memperbarui status pesanan.',
  );
}

export async function bulkUpdateOrderStatus(
  payload: BulkUpdateOrderStatusPayload,
): Promise<BulkUpdateOrderStatusResponse> {
  return requestApiJson<BulkUpdateOrderStatusResponse>(
    '/api/v1/orders/bulk-status',
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    'Gagal memperbarui status pesanan secara massal.',
  );
}

export async function createMerchantProduct(
  payload: SaveMerchantProductPayload,
): Promise<{ id: string; title: string }> {
  return requestApiJson<{ id: string; title: string }>(
    '/api/v1/products',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    'Gagal menambahkan produk baru.',
  );
}

export async function updateMerchantProduct(
  productId: string,
  payload: Partial<SaveMerchantProductPayload>,
): Promise<{ id: string; title: string }> {
  return requestApiJson<{ id: string; title: string }>(
    `/api/v1/products/${encodeURIComponent(productId)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    'Gagal memperbarui produk.',
  );
}

export async function archiveMerchantProduct(productId: string): Promise<{ id: string }> {
  return requestApiJson<{ id: string }>(
    `/api/v1/products/${encodeURIComponent(productId)}`,
    { method: 'DELETE' },
    'Gagal mengarsipkan produk.',
  );
}

export async function updateMerchantShop(
  payload: UpdateMerchantShopPayload,
): Promise<MerchantDashboardShopDto> {
  return requestApiJson<MerchantDashboardShopDto>(
    '/api/v1/merchant/shop',
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    'Gagal menyimpan pengaturan toko.',
  );
}

export interface CreatorDashboardProfileDto {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  isVerified: boolean;
  followersCount: number;
  followingCount: number;
  contentNiche: string[];
  socialLinks: Record<string, string>;
  portfolioUrl: string | null;
  status: string;
}

export interface CreatorDashboardStatsDto {
  commissionRate: number;
  estimatedCommission: number;
  attributedGmv: number;
  attributedCartItems: number;
  tagClicks: number;
  quickCartAdds: number;
  clickToCartRate: number;
  totalPosts: number;
  shoppablePosts: number;
  activeTaggedProducts: number;
  totalLikes: number;
  totalComments: number;
  totalShares: number;
  followersCount: number;
}

export interface CreatorDailyActivityPoint {
  date: string;
  label: string;
  clicks: number;
  cartAdds: number;
  posts: number;
}

export interface CreatorTopProductDto {
  productId: string;
  title: string;
  shopName: string;
  basePrice: number;
  thumbnail: string | null;
  postsCount: number;
  clicks: number;
  cartAdds: number;
  conversionRate: number;
  commissionPerUnit: number;
  estimatedCommission: number;
}

export interface CreatorDashboardPostDto {
  id: string;
  caption: string;
  mediaType: string;
  thumbnailUrl: string;
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  taggedProductsCount: number;
  tagClicks: number;
  quickCartAdds: number;
  createdAt: string;
}

export interface CreatorAffiliateProductDto {
  id: string;
  title: string;
  shopName: string;
  categoryName: string;
  basePrice: number;
  commissionRate: number;
  estimatedCommission: number;
  thumbnail: string | null;
  totalStock: number | null;
  alreadyPromoted: boolean;
}

export interface CreatorDashboardChatDto {
  id: string;
  partnerId: string;
  partnerName: string;
  partnerUsername: string;
  partnerAvatarUrl: string | null;
  productTitle: string | null;
  lastMessage: string | null;
  updatedAt: string;
}

export interface CreatorDashboardDto {
  profile: CreatorDashboardProfileDto;
  stats: CreatorDashboardStatsDto;
  dailyActivity: CreatorDailyActivityPoint[];
  topTaggedProducts: CreatorTopProductDto[];
  recentPosts: CreatorDashboardPostDto[];
  affiliateCatalog: CreatorAffiliateProductDto[];
  recentChats: CreatorDashboardChatDto[];
}

export async function fetchCreatorDashboard(): Promise<CreatorDashboardDto> {
  return requestApiJson<CreatorDashboardDto>(
    '/api/v1/creator/dashboard',
    { cache: 'no-store' },
    'Gagal memuat dashboard Creator Studio.',
  );
}
