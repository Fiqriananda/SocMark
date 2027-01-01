import { randomInt, randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { OfferStatus, OrderStatus, PaymentStatus, ProductStatus } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CheckoutPreviewDto } from './dto/checkout-preview.dto.js';
import { CreateCheckoutDto } from './dto/create-checkout.dto.js';
import { PayOrderDto } from './dto/pay-order.dto.js';
import { CheckoutCourier, CheckoutItemInputDto } from './dto/shipping-address.dto.js';

const toCents = (value: number) => Math.round(value * 100);
const fromCents = (cents: number) => cents / 100;

const PLATFORM_FEE_CENTS = 150;
const TAX_RATE = 0.1;
const ESCROW_HOLD_DAYS = 3;

const COURIER_CONFIG: Record<CheckoutCourier, { label: string; feeCents: number }> = {
  [CheckoutCourier.EXPRESS]: { label: 'Express Escrow Courier (1-2 Days)', feeCents: 1200 },
  [CheckoutCourier.STANDARD]: { label: 'Standard Postal Delivery (3-5 Days)', feeCents: 500 },
};

const orderIncludes = {
  items: {
    include: {
      product: {
        select: {
          id: true,
          slug: true,
          images: { take: 1, orderBy: { sortOrder: 'asc' as const }, select: { imageUrl: true } },
        },
      },
    },
  },
  shop: { select: { id: true, ownerId: true, shopName: true, slug: true, logoUrl: true } },
  escrowTransaction: true,
};

function generateOrderNumber(usedNumbers: Set<string>): string {
  const year = new Date().getUTCFullYear();
  const alphabet = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (let attempt = 0; attempt < 20; attempt++) {
    let suffix = '';
    for (let i = 0; i < 4; i++) suffix += alphabet[randomInt(0, alphabet.length)];
    const candidate = `SOC-${year}-${suffix}`;
    if (!usedNumbers.has(candidate)) {
      usedNumbers.add(candidate);
      return candidate;
    }
  }
  const fallback = `SOC-${year}-${randomUUID().slice(0, 6).toUpperCase()}`;
  usedNumbers.add(fallback);
  return fallback;
}

function serializeOrderRecord(order: any, escrowOverride?: any) {
  const escrow = escrowOverride ?? order.escrowTransaction ?? null;
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    buyerId: order.buyerId,
    shopId: order.shopId,
    status: order.status,
    subtotal: Number(order.subtotal),
    shippingFee: Number(order.shippingFee ?? 0),
    platformFee: Number(order.platformFee ?? 0),
    taxAmount: Number(order.taxAmount ?? 0),
    totalAmount: Number(order.totalAmount),
    shippingAddress: order.shippingAddress,
    shippingCarrier: order.shippingCarrier ?? null,
    trackingNumber: order.trackingNumber ?? null,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    shop: order.shop
      ? { id: order.shop.id, shopName: order.shop.shopName, slug: order.shop.slug, logoUrl: order.shop.logoUrl ?? null }
      : null,
    items: (order.items ?? []).map((item: any) => ({
      id: item.id,
      productId: item.productId,
      variantId: item.variantId ?? null,
      itemTitle: item.itemTitle,
      variantTitle: item.variantTitle ?? null,
      unitPrice: Number(item.unitPrice),
      quantity: item.quantity,
      totalPrice: Number(item.totalPrice),
      imageUrl: item.product?.images?.[0]?.imageUrl ?? null,
    })),
    escrowTransaction: escrow
      ? {
          id: escrow.id,
          orderId: escrow.orderId,
          paymentProcessorRef: escrow.paymentProcessorRef,
          paymentStatus: escrow.paymentStatus,
          grossAmount: Number(escrow.grossAmount),
          netSellerPayout: Number(escrow.netSellerPayout),
          payoutReleaseDue: escrow.payoutReleaseDue ?? null,
          releasedAt: escrow.releasedAt ?? null,
          createdAt: escrow.createdAt,
        }
      : null,
    escrowStatus: escrow?.paymentStatus ?? null,
  };
}

@Injectable()
export class CheckoutService {
  constructor(private readonly prisma: PrismaService) {}

  async preview(userId: string, dto: CheckoutPreviewDto) {
    const courier = dto.courier ?? CheckoutCourier.STANDARD;
    const prepared = await this.prepareCheckout(this.prisma, userId, { courier, items: dto.items, cartItemIds: dto.cartItemIds });

    const sum = (pick: (g: (typeof prepared.groups)[number]) => number) =>
      prepared.groups.reduce((acc, g) => acc + pick(g), 0);

    return {
      courier: prepared.courier,
      courierLabel: prepared.courierLabel,
      paymentMethod: dto.paymentMethod ?? null,
      currency: 'USD',
      shopCount: prepared.groups.length,
      itemCount: sum((g) => g.itemCount),
      shops: prepared.groups.map((g) => ({
        shopId: g.shopId,
        shopName: g.shopName,
        shopSlug: g.shopSlug,
        itemCount: g.itemCount,
        subtotal: fromCents(g.subtotalCents),
        shippingFee: fromCents(g.shippingFeeCents),
        platformFee: fromCents(g.platformFeeCents),
        taxAmount: fromCents(g.taxAmountCents),
        totalAmount: fromCents(g.totalAmountCents),
        netSellerPayout: fromCents(g.netSellerPayoutCents),
        items: g.items.map((i) => ({
          productId: i.productId,
          variantId: i.variantId,
          itemTitle: i.itemTitle,
          variantTitle: i.variantTitle,
          unitPrice: fromCents(i.unitPriceCents),
          ...(i.isNegotiatedPrice
            ? {
                listUnitPrice: fromCents(i.listUnitPriceCents),
                isNegotiatedPrice: true,
              }
            : {}),
          quantity: i.quantity,
          totalPrice: fromCents(i.totalPriceCents),
          imageUrl: i.imageUrl,
        })),
      })),
      summary: {
        subtotal: fromCents(sum((g) => g.subtotalCents)),
        shippingFee: fromCents(sum((g) => g.shippingFeeCents)),
        platformFee: fromCents(sum((g) => g.platformFeeCents)),
        taxAmount: fromCents(sum((g) => g.taxAmountCents)),
        totalAmount: fromCents(sum((g) => g.totalAmountCents)),
      },
    };
  }

  async checkout(userId: string, dto: CreateCheckoutDto) {
    const courier = dto.courier ?? CheckoutCourier.STANDARD;
    const shippingAddress = Object.fromEntries(
      Object.entries(dto.shippingAddress).filter(([, v]) => v !== undefined),
    );

    return this.prisma.$transaction(async (tx) => {
      const prepared = await this.prepareCheckout(tx, userId, { courier, items: dto.items, cartItemIds: dto.cartItemIds });

      for (const demand of prepared.variantDemands) {
        const decremented = await tx.productVariant.updateMany({
          where: { id: demand.variantId, inventoryQuantity: { gte: demand.requested } },
          data: { inventoryQuantity: { decrement: demand.requested } },
        });
        if (decremented.count === 0) {
          throw new BadRequestException(`Insufficient stock for ${demand.label}. Available: ${demand.available}, requested: ${demand.requested}`);
        }
      }

      const usedOrderNumbers = new Set<string>();
      const orders: ReturnType<typeof serializeOrderRecord>[] = [];
      let grandTotalCents = 0;

      for (const group of prepared.groups) {
        const totalAmount = fromCents(group.totalAmountCents);
        grandTotalCents += group.totalAmountCents;

        const order = await tx.order.create({
          data: {
            orderNumber: generateOrderNumber(usedOrderNumbers),
            buyerId: userId,
            shopId: group.shopId,
            status: OrderStatus.pending_payment,
            subtotal: fromCents(group.subtotalCents),
            shippingFee: fromCents(group.shippingFeeCents),
            platformFee: fromCents(group.platformFeeCents),
            taxAmount: fromCents(group.taxAmountCents),
            totalAmount,
            shippingAddress,
            shippingCarrier: prepared.courierLabel,
            items: {
              create: group.items.map((item) => ({
                productId: item.productId,
                variantId: item.variantId,
                itemTitle: item.itemTitle,
                variantTitle: item.variantTitle,
                unitPrice: fromCents(item.unitPriceCents),
                quantity: item.quantity,
                totalPrice: fromCents(item.totalPriceCents),
              })),
            },
          },
          include: orderIncludes,
        });

        const escrow = await tx.escrowTransaction.create({
          data: {
            orderId: order.id,
            paymentProcessorRef: `esc_${dto.paymentMethod}_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
            paymentStatus: PaymentStatus.initiated,
            grossAmount: totalAmount,
            netSellerPayout: fromCents(group.netSellerPayoutCents),
          },
        });

        orders.push(serializeOrderRecord(order, escrow));
      }

      if (prepared.cartItemIdsToClear.length > 0) {
        await tx.cartItem.deleteMany({ where: { userId, id: { in: prepared.cartItemIdsToClear } } });
      } else if (prepared.explicitPairsToClear.length > 0) {
        await tx.cartItem.deleteMany({ where: { userId, OR: prepared.explicitPairsToClear } });
      }

      const txMessage = (tx as Partial<PrismaService>).message;
      if (prepared.consumedOfferMessageIds.length > 0 && txMessage?.updateMany) {
        await txMessage.updateMany({
          where: {
            id: { in: prepared.consumedOfferMessageIds },
            offerStatus: OfferStatus.accepted,
          },
          data: { offerStatus: OfferStatus.expired },
        });
      }

      return { orderCount: orders.length, paymentMethod: dto.paymentMethod, courier: prepared.courier, totalAmount: fromCents(grandTotalCents), orders };
    });
  }

  async payOrder(userId: string, orderId: string, dto: PayOrderDto = {}) {
    const order = await this.prisma.order.findUnique({
      where: isUUID(orderId) ? { id: orderId } : { orderNumber: orderId },
      include: orderIncludes,
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.buyerId !== userId) throw new ForbiddenException('Only the order buyer can pay for this order');
    if (order.status !== OrderStatus.pending_payment) throw new BadRequestException(`Cannot pay order in "${order.status}" status`);
    if (order.escrowTransaction && order.escrowTransaction.paymentStatus !== PaymentStatus.initiated) {
      throw new BadRequestException(`Escrow transaction cannot be confirmed in "${order.escrowTransaction.paymentStatus}" status`);
    }

    const payoutReleaseDue = new Date(Date.now() + ESCROW_HOLD_DAYS * 24 * 60 * 60 * 1000);

    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.order.updateMany({ where: { id: order.id, status: OrderStatus.pending_payment }, data: { status: OrderStatus.paid } });
      if (result.count === 0) throw new ConflictException('Order status has changed and can no longer be paid');

      if (order.escrowTransaction) {
        await tx.escrowTransaction.update({
          where: { orderId: order.id },
          data: { paymentStatus: PaymentStatus.in_escrow, payoutReleaseDue, ...(dto.paymentProcessorRef ? { paymentProcessorRef: dto.paymentProcessorRef } : {}) },
        });
      } else {
        await tx.escrowTransaction.create({
          data: {
            orderId: order.id,
            paymentProcessorRef: dto.paymentProcessorRef || `esc_${dto.paymentMethod ?? 'va'}_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
            paymentStatus: PaymentStatus.in_escrow,
            grossAmount: Number(order.totalAmount),
            netSellerPayout: fromCents(toCents(Number(order.subtotal)) + toCents(Number(order.shippingFee ?? 0))),
            payoutReleaseDue,
          },
        });
      }

      return tx.order.findUniqueOrThrow({ where: { id: order.id }, include: orderIncludes });
    });

    return serializeOrderRecord(updated);
  }

  private async prepareCheckout(
    db: Pick<PrismaService, 'cartItem' | 'product'> & Partial<Pick<PrismaService, 'message'>>,
    userId: string,
    options: { courier: CheckoutCourier; items?: CheckoutItemInputDto[]; cartItemIds?: string[] },
  ) {
    const courierConfig = COURIER_CONFIG[options.courier];
    const { lines, cartItemIdsToClear, explicitPairsToClear } = await this.loadNormalizedLines(db, userId, options);
    const acceptedOffers = await this.findAcceptedOffersByProduct(
      db,
      userId,
      lines.map(({ product }) => ({
        productId: product.id,
        sellerId: product.shop?.ownerId ?? null,
      })),
    );
    const consumedOfferMessageIds = new Set<string>();

    const shopMap = new Map<string, {
      shopId: string; shopName: string; shopSlug: string; itemCount: number; subtotalCents: number;
      shippingFeeCents: number; platformFeeCents: number;
      items: Array<{ productId: string; variantId: string | null; itemTitle: string; variantTitle: string | null; unitPriceCents: number; listUnitPriceCents: number; isNegotiatedPrice: boolean; quantity: number; totalPriceCents: number; imageUrl: string | null }>;
    }>();
    const variantDemandMap = new Map<string, { variantId: string; label: string; available: number; requested: number }>();

    for (const { product, variant, quantity } of lines) {
      if (product.shop?.ownerId && product.shop.ownerId === userId) {
        throw new ForbiddenException(
          `Anda tidak dapat membeli produk "${product.title}" dari toko Anda sendiri`,
        );
      }
      if (product.status !== ProductStatus.active) {
        throw new BadRequestException(`Product "${product.title}" is not active and cannot be checked out`);
      }
      if (variant) {
        if (variant.isActive === false) throw new BadRequestException(`Variant "${variant.variantName}" for "${product.title}" is no longer available`);
        const requested = (variantDemandMap.get(variant.id)?.requested ?? 0) + quantity;
        if (variant.inventoryQuantity < requested) {
          throw new BadRequestException(`Insufficient stock for "${product.title}" (${variant.variantName}). Available: ${variant.inventoryQuantity}, requested: ${requested}`);
        }
        variantDemandMap.set(variant.id, { variantId: variant.id, label: `"${product.title}" (${variant.variantName})`, available: variant.inventoryQuantity, requested });
      }

      const listUnitPriceCents = toCents(Number(product.basePrice) + Number(variant?.priceAdjustment ?? 0));
      const acceptedOffer = acceptedOffers.get(product.id);
      const unitPriceCents = acceptedOffer ? acceptedOffer.amountCents : listUnitPriceCents;
      const isNegotiatedPrice = Boolean(acceptedOffer);
      if (acceptedOffer) consumedOfferMessageIds.add(acceptedOffer.id);
      const totalPriceCents = unitPriceCents * quantity;
      const shopId = product.shop?.id ?? product.shopId;
      let group = shopMap.get(shopId);
      if (!group) {
        group = {
          shopId, shopName: product.shop?.shopName ?? 'SocMark Store', shopSlug: product.shop?.slug ?? 'socmark-store',
          itemCount: 0, subtotalCents: 0, shippingFeeCents: courierConfig.feeCents, platformFeeCents: PLATFORM_FEE_CENTS, items: [],
        };
        shopMap.set(shopId, group);
      }
      group.itemCount += quantity;
      group.subtotalCents += totalPriceCents;
      group.items.push({
        productId: product.id, variantId: variant?.id ?? null, itemTitle: product.title, variantTitle: variant?.variantName ?? null,
        unitPriceCents, listUnitPriceCents, isNegotiatedPrice, quantity, totalPriceCents, imageUrl: product.images?.[0]?.imageUrl ?? null,
      });
    }

    const groups = Array.from(shopMap.values()).map((g) => {
      const taxAmountCents = Math.round(g.subtotalCents * TAX_RATE);
      const netSellerPayoutCents = g.subtotalCents + g.shippingFeeCents;
      return { ...g, taxAmountCents, totalAmountCents: netSellerPayoutCents + g.platformFeeCents + taxAmountCents, netSellerPayoutCents };
    });

    return {
      courier: options.courier,
      courierLabel: courierConfig.label,
      groups,
      variantDemands: Array.from(variantDemandMap.values()),
      cartItemIdsToClear,
      explicitPairsToClear,
      consumedOfferMessageIds: Array.from(consumedOfferMessageIds),
    };
  }

  private async findAcceptedOffersByProduct(
    db: Partial<Pick<PrismaService, 'message'>>,
    buyerId: string,
    targets: Array<{ productId: string; sellerId: string | null }>,
  ): Promise<Map<string, { id: string; amountCents: number }>> {
    const map = new Map<string, { id: string; amountCents: number }>();
    if (!db.message?.findMany || targets.length === 0) return map;

    const sellerByProduct = new Map<string, string | null>();
    for (const target of targets) {
      if (!sellerByProduct.has(target.productId)) {
        sellerByProduct.set(target.productId, target.sellerId);
      }
    }

    const offers = await db.message.findMany({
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

  private async loadNormalizedLines(
    db: Pick<PrismaService, 'cartItem' | 'product'>,
    userId: string,
    options: { items?: CheckoutItemInputDto[]; cartItemIds?: string[] },
  ) {
    if (options.items?.length) {
      const merged = new Map<string, { productId: string; variantId: string | null; quantity: number }>();
      for (const item of options.items) {
        const variantId = item.variantId ?? null;
        const key = `${item.productId}:${variantId ?? 'none'}`;
        const existing = merged.get(key);
        if (existing) existing.quantity += item.quantity;
        else merged.set(key, { productId: item.productId, variantId, quantity: item.quantity });
      }
      const pairs = Array.from(merged.values());
      const products = await db.product.findMany({
        where: { id: { in: Array.from(new Set(pairs.map((i) => i.productId))) } },
        include: { shop: { select: { id: true, ownerId: true, shopName: true, slug: true } }, images: { take: 1, orderBy: { sortOrder: 'asc' }, select: { imageUrl: true } }, variants: true },
      });
      const productById = new Map(products.map((p) => [p.id, p]));
      const lines = pairs.map((item) => {
        const product = productById.get(item.productId);
        if (!product) throw new NotFoundException(`Product ${item.productId} not found`);
        const variant = item.variantId ? (product.variants ?? []).find((v: any) => v.id === item.variantId) : null;
        if (item.variantId && !variant) throw new BadRequestException(`Invalid variant ${item.variantId} for product "${product.title}"`);
        return { product, variant, quantity: item.quantity };
      });
      return { lines, cartItemIdsToClear: [] as string[], explicitPairsToClear: pairs.map((i) => ({ productId: i.productId, variantId: i.variantId })) };
    }

    const cartItems = await db.cartItem.findMany({
      where: options.cartItemIds?.length ? { userId, id: { in: options.cartItemIds } } : { userId },
      include: {
        product: { include: { shop: { select: { id: true, ownerId: true, shopName: true, slug: true } }, images: { take: 1, orderBy: { sortOrder: 'asc' }, select: { imageUrl: true } } } },
        variant: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (cartItems.length === 0) throw new BadRequestException(options.cartItemIds?.length ? 'Selected cart items were not found' : 'Cart is empty');
    if (options.cartItemIds?.length && cartItems.length !== new Set(options.cartItemIds).size) {
      throw new BadRequestException('One or more selected cart items were not found');
    }

    return {
      lines: cartItems.map((ci) => ({ product: ci.product, variant: ci.variant, quantity: ci.quantity })),
      cartItemIdsToClear: cartItems.map((ci) => ci.id),
      explicitPairsToClear: [] as Array<{ productId: string; variantId: string | null }>,
    };
  }
}
