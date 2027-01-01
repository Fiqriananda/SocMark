import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { OfferStatus } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AddToCartDto } from './dto/add-to-cart.dto.js';
import { UpdateCartItemDto } from './dto/update-cart-item.dto.js';

/** Money helpers: sum in integer cents to avoid floating point drift. */
const toCents = (value: number) => Math.round(value * 100);
const fromCents = (cents: number) => cents / 100;

@Injectable()
export class CartService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Add an item to cart directly from video tag (Zero-Click Cart)
   * with creator attribution tracking.
   */
  async addItem(userId: string, dto: AddToCartDto) {
    let product = null;
    try {
      product = await this.prisma.product.findUnique({
        where: { id: dto.productId },
        include: {
          shop: {
            select: {
              id: true,
              ownerId: true,
              shopName: true,
            },
          },
          variants: true,
        },
      });
    } catch {
      throw new NotFoundException('Produk tidak ditemukan');
    }

    if (!product) {
      throw new NotFoundException('Produk tidak ditemukan');
    }

    if (product.shop?.ownerId && product.shop.ownerId === userId) {
      throw new ForbiddenException(
        'Anda tidak dapat membeli produk dari toko Anda sendiri',
      );
    }

    if (product.status !== 'active') {
      throw new BadRequestException('Produk tidak aktif dan tidak dapat dibeli');
    }

    let selectedVariant = null;
    if (dto.variantId && dto.variantId !== 'default') {
      selectedVariant = product.variants.find((v) => v.id === dto.variantId);
      if (!selectedVariant) {
        throw new BadRequestException('Varian yang dipilih tidak valid');
      }
    }

    const quantity = dto.quantity && dto.quantity > 0 ? dto.quantity : 1;
    const variantIdToSave = selectedVariant ? selectedVariant.id : null;

    // Check if item already exists in cart for this user
    const existingItem = await this.prisma.cartItem.findFirst({
      where: {
        userId,
        productId: dto.productId,
        variantId: variantIdToSave,
      },
    });

    // Stock validation against the combined quantity (existing + requested)
    this.assertVariantStock(
      selectedVariant,
      (existingItem?.quantity ?? 0) + quantity,
    );

    let savedItem;
    if (existingItem) {
      savedItem = await this.prisma.cartItem.update({
        where: { id: existingItem.id },
        data: {
          quantity: existingItem.quantity + quantity,
          sourcePostId: dto.sourcePostId || existingItem.sourcePostId,
        },
      });
    } else {
      savedItem = await this.prisma.cartItem.create({
        data: {
          userId,
          productId: dto.productId,
          variantId: variantIdToSave,
          quantity,
          sourcePostId: dto.sourcePostId || null,
        },
      });
    }

    // Record telemetry event: QUICK_CART_ADD
    if (dto.sourcePostId) {
      try {
        await this.prisma.feedAttributionEvent.create({
          data: {
            userId,
            postId: dto.sourcePostId,
            productId: dto.productId,
            eventType: 'QUICK_CART_ADD',
            metadata: {
              quantity,
              variantId: variantIdToSave,
              timestamp: new Date().toISOString(),
            },
          },
        });
      } catch {
        // Telemetry errors should not block user cart operation
      }
    }

    // Calculate total count across cart for badge counter
    const aggregation = await this.prisma.cartItem.aggregate({
      where: { userId },
      _sum: { quantity: true },
    });

    const cartItemCount = aggregation._sum.quantity || 0;

    return {
      success: true,
      cartItemCount,
      item: {
        id: savedItem.id,
        productId: savedItem.productId,
        productName: product.title,
        storeName: product.shop?.shopName || 'SocMark Store',
        variantId: savedItem.variantId,
        variantName: selectedVariant?.variantName || 'Standar',
        quantity: savedItem.quantity,
        sourcePostId: savedItem.sourcePostId,
      },
    };
  }

  /**
   * Get all cart items for the logged-in user, grouped by shop with live
   * unit prices, stock levels and per-shop subtotals.
   */
  async getCart(userId: string) {
    const items = await this.prisma.cartItem.findMany({
      where: { userId },
      include: {
        product: {
          include: {
            shop: {
              select: {
                id: true,
                ownerId: true,
                shopName: true,
              },
            },
            images: {
              take: 1,
              orderBy: { sortOrder: 'asc' },
              select: { imageUrl: true },
            },
          },
        },
        variant: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    const shops = new Map<
      string,
      {
        shopId: string;
        shopName: string;
        itemCount: number;
        subtotalCents: number;
        items: Record<string, unknown>[];
      }
    >();

    const acceptedOffers = await this.findAcceptedOffersByProduct(
      userId,
      items.map((item) => ({
        productId: item.productId,
        sellerId: (item.product.shop as { ownerId?: string } | null)?.ownerId ?? null,
      })),
    );

    let totalQuantity = 0;
    let totalCents = 0;

    for (const item of items) {
      const listUnitPriceCents = toCents(
        Number(item.product.basePrice) +
          Number(item.variant?.priceAdjustment || 0),
      );
      const acceptedOffer = acceptedOffers.get(item.productId);
      const unitPriceCents = acceptedOffer ? acceptedOffer.amountCents : listUnitPriceCents;
      const lineCents = unitPriceCents * item.quantity;
      const inventoryQuantity = item.variant
        ? item.variant.inventoryQuantity
        : null;
      const isAvailable =
        item.product.status === 'active' &&
        (!item.variant ||
          (item.variant.isActive !== false &&
            item.variant.inventoryQuantity >= item.quantity));

      const shopId = item.product.shop?.id ?? item.product.shopId;
      let group = shops.get(shopId);
      if (!group) {
        group = {
          shopId,
          shopName: item.product.shop?.shopName || 'SocMark Store',
          itemCount: 0,
          subtotalCents: 0,
          items: [],
        };
        shops.set(shopId, group);
      }

      group.itemCount += item.quantity;
      group.subtotalCents += lineCents;
      group.items.push({
        id: item.id,
        productId: item.productId,
        name: item.product.title,
        thumbnail: item.product.images[0]?.imageUrl || '',
        variantId: item.variantId,
        variantName: item.variant?.variantName || null,
        quantity: item.quantity,
        unitPrice: fromCents(unitPriceCents),
        ...(acceptedOffer
          ? {
              listUnitPrice: fromCents(listUnitPriceCents),
              isNegotiatedPrice: true,
            }
          : {}),
        lineTotal: fromCents(lineCents),
        inventoryQuantity,
        isAvailable,
        sourcePostId: item.sourcePostId,
      });

      totalQuantity += item.quantity;
      totalCents += lineCents;
    }

    return {
      cartItemCount: totalQuantity,
      subtotal: fromCents(totalCents),
      shops: Array.from(shops.values()).map(
        ({ subtotalCents, ...group }) => ({
          ...group,
          subtotal: fromCents(subtotalCents),
        }),
      ),
    };
  }

  /**
   * Update the quantity of a cart item owned by the user.
   */
  async updateItem(userId: string, itemId: string, dto: UpdateCartItemDto) {
    if (!Number.isInteger(dto.quantity) || dto.quantity < 1) {
      throw new BadRequestException(
        'Kuantitas minimal 1. Gunakan DELETE untuk menghapus item',
      );
    }

    const item = await this.findOwnedItem(userId, itemId);

    if (item.product.status !== 'active') {
      throw new BadRequestException('Produk tidak aktif dan tidak dapat dibeli');
    }

    this.assertVariantStock(item.variant, dto.quantity);

    const updated = await this.prisma.cartItem.update({
      where: { id: item.id },
      data: { quantity: dto.quantity },
    });

    const acceptedOffers = await this.findAcceptedOffersByProduct(userId, [
      {
        productId: item.productId,
        sellerId:
          (item.product as { shop?: { ownerId?: string } | null }).shop?.ownerId ?? null,
      },
    ]);
    const acceptedOffer = acceptedOffers.get(item.productId);
    const listUnitPriceCents = toCents(
      Number(item.product.basePrice) +
        Number(item.variant?.priceAdjustment || 0),
    );
    const unitPriceCents = acceptedOffer ? acceptedOffer.amountCents : listUnitPriceCents;

    return {
      success: true,
      cartItemCount: await this.countCartQuantity(userId),
      item: {
        id: updated.id,
        productId: updated.productId,
        variantId: updated.variantId,
        quantity: updated.quantity,
        unitPrice: fromCents(unitPriceCents),
        lineTotal: fromCents(unitPriceCents * updated.quantity),
        inventoryQuantity: item.variant ? item.variant.inventoryQuantity : null,
      },
    };
  }

  /**
   * Remove a single cart item owned by the user.
   */
  async removeItem(userId: string, itemId: string) {
    const item = await this.findOwnedItem(userId, itemId);

    await this.prisma.cartItem.delete({ where: { id: item.id } });

    return {
      success: true,
      cartItemCount: await this.countCartQuantity(userId),
    };
  }

  /**
   * Remove every cart item of the user.
   */
  async clearCart(userId: string) {
    const result = await this.prisma.cartItem.deleteMany({
      where: { userId },
    });

    return {
      success: true,
      removedCount: result.count,
      cartItemCount: 0,
    };
  }

  /**
   * Load a cart item and make sure it belongs to the given user.
   */
  private async findOwnedItem(userId: string, itemId: string) {
    const item = await this.prisma.cartItem.findUnique({
      where: { id: itemId },
      include: {
        product: {
          select: {
            status: true,
            basePrice: true,
            shop: { select: { ownerId: true } },
          },
        },
        variant: true,
      },
    });

    if (!item) {
      throw new NotFoundException('Item keranjang tidak ditemukan');
    }

    if (item.userId !== userId) {
      throw new ForbiddenException(
        'Anda tidak memiliki akses ke item keranjang ini',
      );
    }

    return item;
  }

  /**
   * Validate the requested total quantity against variant stock.
   * Products without variants have no tracked inventory.
   */
  private assertVariantStock(
    variant: { isActive?: boolean | null; inventoryQuantity?: number } | null,
    requestedQuantity: number,
  ) {
    if (!variant) return;

    if (variant.isActive === false) {
      throw new BadRequestException('Varian yang dipilih sudah tidak tersedia');
    }

    if (
      typeof variant.inventoryQuantity === 'number' &&
      requestedQuantity > variant.inventoryQuantity
    ) {
      throw new BadRequestException(
        `Stok tidak mencukupi. Stok tersedia: ${variant.inventoryQuantity}`,
      );
    }
  }

  private async findAcceptedOffersByProduct(
    buyerId: string,
    targets: Array<{ productId: string; sellerId: string | null }>,
  ): Promise<Map<string, { id: string; amountCents: number }>> {
    const map = new Map<string, { id: string; amountCents: number }>();
    const messageDelegate = (this.prisma as Partial<PrismaService>).message;
    if (!messageDelegate?.findMany || targets.length === 0) return map;

    const sellerByProduct = new Map<string, string | null>();
    for (const target of targets) {
      if (!sellerByProduct.has(target.productId)) {
        sellerByProduct.set(target.productId, target.sellerId);
      }
    }

    const offers = await messageDelegate.findMany({
      where: {
        isOffer: true,
        offerStatus: OfferStatus.accepted,
        offerAmount: { not: null },
        conversation: {
          associatedProductId: { in: Array.from(sellerByProduct.keys()) },
          OR: [{ participantOne: buyerId }, { participantTwo: buyerId }],
        },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        offerAmount: true,
        conversation: {
          select: {
            associatedProductId: true,
            participantOne: true,
            participantTwo: true,
          },
        },
      },
    });

    for (const offer of offers) {
      const productId = offer.conversation.associatedProductId;
      if (!productId || map.has(productId)) continue;
      const sellerId = sellerByProduct.get(productId);
      if (
        sellerId &&
        offer.conversation.participantOne !== sellerId &&
        offer.conversation.participantTwo !== sellerId
      ) {
        continue;
      }
      const amountCents = toCents(Number(offer.offerAmount));
      if (amountCents > 0) {
        map.set(productId, { id: offer.id, amountCents });
      }
    }

    return map;
  }

  private async countCartQuantity(userId: string) {
    const aggregation = await this.prisma.cartItem.aggregate({
      where: { userId },
      _sum: { quantity: true },
    });
    return aggregation._sum.quantity || 0;
  }
}