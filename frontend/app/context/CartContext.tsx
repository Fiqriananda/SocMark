"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { ApiError, apiFetch, HAS_API } from "../lib/api";
import { STORAGE_KEYS, writeStorage } from "../lib/session";
import { useAuth } from "./AuthContext";

export interface CartItem {
  /** Cart item UUID (used by PATCH / DELETE /api/v1/cart/items/:id). */
  id: string;
  productId: string;
  title: string;
  unitPrice: number;
  listUnitPrice?: number;
  isNegotiatedPrice?: boolean;
  lineTotal: number;
  image: string;
  shopId: string;
  shopName: string;
  variantId: string | null;
  variant: string;
  quantity: number;
  /** Variant stock, or null when the product has no variants. */
  inventoryQuantity: number | null;
  isAvailable: boolean;
  sourcePostId: string | null;
}

export interface AddToCartInput {
  productId: string;
  variantId?: string;
  quantity?: number;
  sourcePostId?: string;
}

/**
 * @deprecated Bentuk argumen lama (masih dipakai products/[id]/page.tsx).
 * Semua field diabaikan: item sudah disimpan oleh pemanggil, harga/toko dibaca dari server.
 */
export interface LegacyAddCartItemInput {
  productId: string;
  variantId?: string;
  quantity?: number;
  sourcePostId?: string | number;
  id?: string;
  title?: string;
  unitPrice?: number;
  image?: string;
  shopId?: string;
  shopName?: string;
  officialStore?: boolean;
  variant?: string;
  sourceCreator?: string;
}

interface CartContextValue {
  /** True once the first cart sync finished (or the visitor is a guest). */
  hydrated: boolean;
  cartCount: number;
  items: CartItem[];
  /** Message of the last failed cart load, empty when everything is fine. */
  error: string;
  refreshCart: () => Promise<void>;
  addToCart: (input: AddToCartInput) => Promise<void>;
  /** @deprecated Hanya sinkronisasi state (tanpa POST). Kode baru pakai `addToCart`. */
  addCartItem: (input: LegacyAddCartItemInput) => Promise<void>;
  setItemQuantity: (id: string, quantity: number) => Promise<void>;
  removeCartItem: (id: string) => Promise<void>;
  clearCart: () => Promise<void>;
}

const CartContext = createContext<CartContextValue | null>(null);

/* ---------------------------- API shapes ---------------------------- */

interface ApiCartItem {
  id: string;
  productId: string;
  name: string;
  thumbnail: string;
  variantId: string | null;
  variantName: string | null;
  quantity: number;
  unitPrice: number;
  listUnitPrice?: number;
  isNegotiatedPrice?: boolean;
  lineTotal: number;
  inventoryQuantity: number | null;
  isAvailable: boolean;
  sourcePostId: string | null;
}

interface ApiCartShop {
  shopId: string;
  shopName: string;
  items: ApiCartItem[];
}

interface ApiCartResponse {
  cartItemCount: number;
  shops: ApiCartShop[];
}

interface ApiUpdateResponse {
  cartItemCount: number;
  item: {
    id: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
    inventoryQuantity: number | null;
  };
}

const EMPTY_ITEMS: CartItem[] = [];

async function cartRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  if (!HAS_API) {
    throw new ApiError(
      "NEXT_PUBLIC_API_URL belum diatur. Hubungkan frontend ke backend SocMark.",
      0,
    );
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
    throw new ApiError(
      message || "Gagal memproses keranjang. Coba lagi.",
      res.status,
    );
  }
  return data as T;
}

/** Flatten the shop-grouped API response into CartItem[] (grouping is derived again in the UI). */
function itemsFromApi(response: ApiCartResponse): CartItem[] {
  return (response.shops ?? []).flatMap((shop) =>
    shop.items.map((item) => ({
      id: item.id,
      productId: item.productId,
      title: item.name,
      unitPrice: item.unitPrice,
      listUnitPrice: item.listUnitPrice,
      isNegotiatedPrice: item.isNegotiatedPrice,
      lineTotal: item.lineTotal,
      image: item.thumbnail,
      shopId: shop.shopId,
      shopName: shop.shopName,
      variantId: item.variantId,
      variant: item.variantName ?? "Standar",
      quantity: item.quantity,
      inventoryQuantity: item.inventoryQuantity,
      isAvailable: item.isAvailable,
      sourcePostId: item.sourcePostId,
    })),
  );
}

async function loadCart(): Promise<CartItem[]> {
  return itemsFromApi(await cartRequest<ApiCartResponse>("/api/v1/cart/items"));
}

/* ----------------------------- Provider ----------------------------- */

export function CartProvider({ children }: { children: ReactNode }) {
  const { status, user } = useAuth();
  const userId = user?.id ?? null;
  const isAuthenticated = status === "authenticated" && userId !== null;

  // The cart is tagged with the user it was loaded for, so a logout/login never shows someone else's items.
  const [cart, setCart] = useState<{
    ownerId: string;
    items: CartItem[];
  } | null>(null);
  const [error, setError] = useState("");

  // Sync the cart from the backend whenever the logged-in user changes.
  useEffect(() => {
    if (!isAuthenticated || !userId) return;
    // Drop the legacy client-only cart that used to live in localStorage.
    writeStorage(STORAGE_KEYS.cartItems, null);
    writeStorage(STORAGE_KEYS.cart, null);

    let cancelled = false;
    (async () => {
      try {
        const next = await loadCart();
        if (cancelled) return;
        setCart({ ownerId: userId, items: next });
        setError("");
      } catch (caught) {
        if (cancelled) return;
        setCart({ ownerId: userId, items: [] });
        setError(
          caught instanceof Error ? caught.message : "Gagal memuat keranjang.",
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, userId]);

  const loaded = isAuthenticated && cart !== null && cart.ownerId === userId;
  const items = loaded ? cart.items : EMPTY_ITEMS;
  const hydrated = status === "guest" || loaded;

  const requireLogin = useCallback(() => {
    if (!isAuthenticated || !userId) {
      throw new ApiError("Silakan masuk untuk memakai keranjang.", 401);
    }
    return userId;
  }, [isAuthenticated, userId]);

  const refreshCart = useCallback(async () => {
    const ownerId = requireLogin();
    const next = await loadCart();
    setCart({ ownerId, items: next });
    setError("");
  }, [requireLogin]);

  const addToCart = useCallback(
    async (input: AddToCartInput) => {
      requireLogin();
      await cartRequest("/api/v1/cart/items", {
        method: "POST",
        body: JSON.stringify({
          productId: input.productId,
          variantId: input.variantId,
          quantity: input.quantity ?? 1,
          sourcePostId: input.sourcePostId,
        }),
      });
      // The add response has no prices/shop, so reload the grouped cart (also refreshes the navbar badge).
      await refreshCart().catch(() => undefined);
    },
    [refreshCart, requireLogin],
  );

  /**
   * @deprecated Hanya untuk products/[id]/page.tsx. Halaman itu SUDAH melakukan
   * POST /api/v1/cart/items sendiri, jadi fungsi ini TIDAK boleh mengirim POST lagi
   * (akan menggandakan jumlah). Ia hanya menyinkronkan state keranjang + badge navbar.
   * Kode baru: pakai `addToCart`.
   */
  const addCartItem = useCallback(async () => {
    await refreshCart().catch(() => undefined);
  }, [refreshCart]);

  const setItemQuantity = useCallback(
    async (id: string, quantity: number) => {
      if (!Number.isInteger(quantity) || quantity < 1) {
        throw new RangeError("Jumlah produk harus minimal 1.");
      }
      const ownerId = requireLogin();
      const response = await cartRequest<ApiUpdateResponse>(
        `/api/v1/cart/items/${encodeURIComponent(id)}`,
        { method: "PATCH", body: JSON.stringify({ quantity }) },
      );
      setCart((previous) =>
        previous && previous.ownerId === ownerId
          ? {
              ownerId,
              items: previous.items.map((item) =>
                item.id === id
                  ? {
                      ...item,
                      quantity: response.item.quantity,
                      unitPrice: response.item.unitPrice,
                      lineTotal: response.item.lineTotal,
                      inventoryQuantity: response.item.inventoryQuantity,
                    }
                  : item,
              ),
            }
          : previous,
      );
    },
    [requireLogin],
  );

  const removeCartItem = useCallback(
    async (id: string) => {
      const ownerId = requireLogin();
      await cartRequest(`/api/v1/cart/items/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      setCart((previous) =>
        previous && previous.ownerId === ownerId
          ? { ownerId, items: previous.items.filter((item) => item.id !== id) }
          : previous,
      );
    },
    [requireLogin],
  );

  const clearCart = useCallback(async () => {
    const ownerId = requireLogin();
    await cartRequest("/api/v1/cart/items", { method: "DELETE" });
    setCart({ ownerId, items: [] });
  }, [requireLogin]);

  const cartCount = useMemo(
    () => items.reduce((total, item) => total + item.quantity, 0),
    [items],
  );
  const value = useMemo(
    () => ({
      hydrated,
      cartCount,
      items,
      error,
      refreshCart,
      addToCart,
      addCartItem,
      setItemQuantity,
      removeCartItem,
      clearCart,
    }),
    [
      hydrated,
      cartCount,
      items,
      error,
      refreshCart,
      addToCart,
      addCartItem,
      setItemQuantity,
      removeCartItem,
      clearCart,
    ],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used inside <CartProvider>");
  return ctx;
}
