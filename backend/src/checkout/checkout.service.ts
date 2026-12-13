import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import {
  OrderStatus,
  PaymentStatus,
  ProductStatus,
} from '../generated/prisma/enums.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CheckoutCourier } from './dto/checkout-shared.dto.js';
import { CreateCheckoutDto } from './dto/create-checkout.dto.js';
import { PayCheckoutOrderDto } from './dto/pay-checkout-order.dto.js';
import { PreviewCheckoutDto } from './dto/preview-checkout.dto.js';

const COURIER_CONFIG: Record<
  CheckoutCourier,
  { label: string; shippingFee: number }
> = {
  express: {
    label: 'Express Escrow Courier (1-2 Days)',
    shippingFee: 12,
  },
  standard: {
    label: 'Standard Postal Delivery (3-5 Days)',
    shippingFee: 5,
  },
};

const PLATFORM_FEE_RATE = 0.03;
const MIN_PLATFORM_FEE = 1.5;
const ESCROW_AUTO_RELEASE_MS = 48 * 60 * 60 * 1000;

interface ResolvedCheckoutLine {
  cartItemId: string | null;
  productId: string;
  variantId: string | null;
  shopId: string;
  shopName: string;
  shopSlug: string;
  shopLogoUrl: string | null;
  itemTitle: string;
  variantTitle: string | null;
  unitPrice: number;
  quantity: number;
  totalPrice: number;
  imageUrl: string | null;
  currency: string;
}

export interface ShopGroupSummary {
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
  items: Array<{
    productId: string;
    variantId: string | null;
    itemTitle: string;
    variantTitle: string | null;
    unitPrice: number;
    quantity: number;
    totalPrice: number;
    imageUrl: string | null;
  }>;
}

const ORDER_INCLUDE = {
  shop: {
    select: {
      id: true,
      shopName: true,
      slug: true,
      logoUrl: true,
    },
  },
  items: {
    include: {
      product: {
        select: {
          images: {
            select: { imageUrl: true },
            orderBy: { sortOrder: 'asc' as const },
            take: 1,
          },
        },
      },
    },
  },
  escrowTransaction: true,
} as const;

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function generateOrderNumber(): string {
  const year = new Date().getUTCFullYear();
  const suffix = randomBytes(3).toString('hex').toUpperCase();
  return `SOC-${year}-${suffix}`;
}

function generatePaymentRef(paymentMethod: string): string {
  const suffix = randomBytes(4).toString('hex').toUpperCase();
  return `ESCROW-${paymentMethod.toUpperCase()}-${Date.now()}-${suffix}`;
}

@Injectable()
export class CheckoutService {
  constructor(private readonly prisma: PrismaService) {}

  async preview(userId: string, dto: PreviewCheckoutDto) {
    const courier: CheckoutCourier = dto.courier ?? 'express';
    const resolved = await this.resolveCheckoutLines(userId, dto);
    const shops = this.groupByShop(resolved.lines, courier);

    const summary = shops.reduce(
      (acc, shop) => ({
        subtotal: roundMoney(acc.subtotal + shop.subtotal),
        shippingFee: roundMoney(acc.shippingFee + shop.shippingFee),
        platformFee: roundMoney(acc.platformFee + shop.platformFee),
        taxAmount: roundMoney(acc.taxAmount + shop.taxAmount),
        totalAmount: roundMoney(acc.totalAmount + shop.totalAmount),
      }),
      {
        subtotal: 0,
        shippingFee: 0,
        platformFee: 0,
        taxAmount: 0,
        totalAmount: 0,
      },
    );

    return {
      courier,
      courierLabel: COURIER_CONFIG[courier].label,
      paymentMethod: dto.paymentMethod ?? null,
      currency: resolved.lines[0]?.currency ?? 'USD',
      shopCount: shops.length,
      itemCount: resolved.lines.reduce((sum, item) => sum + item.quantity, 0),
      shops,
      summary,
    };
  }

  async createCheckout(userId: string, dto: CreateCheckoutDto) {
    const courier: CheckoutCourier = dto.courier ?? 'express';
    const resolved = await this.resolveCheckoutLines(userId, dto);
    const shops = this.groupByShop(resolved.lines, courier);

    const shippingAddressJson: Prisma.InputJsonValue = {
      name: dto.shippingAddress.name.trim(),
      phone: dto.shippingAddress.phone.trim(),
      full: dto.shippingAddress.full.trim(),
      ...(dto.shippingAddress.city
        ? { city: dto.shippingAddress.city.trim() }
        : {}),
      ...(dto.shippingAddress.postalCode
        ? { postalCode: dto.shippingAddress.postalCode.trim() }
        : {}),
      ...(dto.shippingAddress.country
        ? { country: dto.shippingAddress.country.trim() }
        : {}),
      ...(dto.shippingAddress.notes
        ? { notes: dto.shippingAddress.notes.trim() }
        : {}),
    };

    const createdOrders = await this.prisma.$transaction(async (tx) => {
      for (const line of resolved.lines) {
        if (!line.variantId) continue;
        const decremented = await tx.productVariant.updateMany({
          where: {
            id: line.variantId,
            productId: line.productId,
            isActive: true,
            inventoryQuantity: { gte: line.quantity },
          },
          data: {
            inventoryQuantity: { decrement: line.quantity },
          },
        });

        if (decremented.count === 0) {
          throw new BadRequestException(
            `Insufficient stock for "${line.itemTitle}"${line.variantTitle ? ` (${line.variantTitle})` : ''}.`,
          );
        }
      }

      const persistedOrders = [];

      for (const shop of shops) {
        const orderNumber = generateOrderNumber();
        const paymentProcessorRef = generatePaymentRef(dto.paymentMethod);

        const order = await tx.order.create({
          data: {
            orderNumber,
            buyerId: userId,
            shopId: shop.shopId,
            status: OrderStatus.pending_payment,
            subtotal: shop.subtotal,
            shippingFee: shop.shippingFee,
            platformFee: shop.platformFee,
            taxAmount: shop.taxAmount,
            totalAmount: shop.totalAmount,
            shippingAddress: shippingAddressJson,
            shippingCarrier: COURIER_CONFIG[courier].label,
            items: {
              create: shop.items.map((item) => ({
                productId: item.productId,
                variantId: item.variantId,
                itemTitle: item.itemTitle,
                variantTitle: item.variantTitle,
                unitPrice: item.unitPrice,
                quantity: item.quantity,
                totalPrice: item.totalPrice,
              })),
            },
            escrowTransaction: {
              create: {
                paymentProcessorRef,
                paymentStatus: PaymentStatus.initiated,
                grossAmount: shop.totalAmount,
                netSellerPayout: shop.netSellerPayout,
              },
            },
          },
          include: ORDER_INCLUDE,
        });

        persistedOrders.push(order);
      }

      if (resolved.cartItemIdsToClear.length > 0) {
        await tx.cartItem.deleteMany({
          where: {
            userId,
            id: { in: resolved.cartItemIdsToClear },
          },
        });
      }

      return persistedOrders;
    });

    const serializedOrders = createdOrders.map((order) =>
      this.serializeOrder(order),
    );
    const totalAmount = roundMoney(
      serializedOrders.reduce((sum, order) => sum + order.totalAmount, 0),
    );

    return {
      orderCount: serializedOrders.length,
      paymentMethod: dto.paymentMethod,
      courier,
      totalAmount,
      orders: serializedOrders,
    };
  }

  async payOrder(userId: string, orderId: string, dto: PayCheckoutOrderDto) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: ORDER_INCLUDE,
    });

    if (!order) {
      throw new NotFoundException('Order not found.');
    }

    if (order.buyerId !== userId) {
      throw new ForbiddenException('You are not allowed to pay for this order.');
    }

    if (order.status !== OrderStatus.pending_payment) {
      throw new BadRequestException(
        `Order cannot be paid from status "${order.status}".`,
      );
    }

    const payoutReleaseDue = new Date(Date.now() + ESCROW_AUTO_RELEASE_MS);

    const updatedOrder = await this.prisma.$transaction(async (tx) => {
      const transitioned = await tx.order.updateMany({
        where: {
          id: orderId,
          buyerId: userId,
          status: OrderStatus.pending_payment,
        },
        data: {
          status: OrderStatus.paid,
        },
      });

      if (transitioned.count === 0) {
        throw new ConflictException(
          'Order payment status has already changed.',
        );
      }

      const processorRef =
        dto.paymentProcessorRef?.trim() ||
        order.escrowTransaction?.paymentProcessorRef ||
        generatePaymentRef(dto.paymentMethod ?? 'va');

      if (order.escrowTransaction) {
        await tx.escrowTransaction.update({
          where: { orderId },
          data: {
            paymentStatus: PaymentStatus.in_escrow,
            paymentProcessorRef: processorRef,
            payoutReleaseDue,
          },
        });
      } else {
        const netSellerPayout = roundMoney(
          Math.max(0, Number(order.subtotal) - Number(order.platformFee ?? 0)),
        );
        await tx.escrowTransaction.create({
          data: {
            orderId,
            paymentProcessorRef: processorRef,
            paymentStatus: PaymentStatus.in_escrow,
            grossAmount: Number(order.totalAmount),
            netSellerPayout,
            payoutReleaseDue,
          },
        });
      }

      return tx.order.findUniqueOrThrow({
        where: { id: orderId },
        include: ORDER_INCLUDE,
      });
    });

    return this.serializeOrder(updatedOrder);
  }

  private async resolveCheckoutLines(
    userId: string,
    dto: Pick<PreviewCheckoutDto, 'cartItemIds' | 'items'>,
  ): Promise<{ lines: ResolvedCheckoutLine[]; cartItemIdsToClear: string[] }> {
    if (dto.items && dto.items.length > 0) {
      const productIds = [...new Set(dto.items.map((item) => item.productId))];
      const products = await this.prisma.product.findMany({
        where: { id: { in: productIds } },
        include: {
          shop: {
            select: { id: true, shopName: true, slug: true, logoUrl: true },
          },
          images: {
            select: { imageUrl: true },
            orderBy: { sortOrder: 'asc' },
            take: 1,
          },
          variants: true,
        },
      });

      const productMap = new Map(products.map((product) => [product.id, product]));
      const lines: ResolvedCheckoutLine[] = [];

      for (const requested of dto.items) {
        const product = productMap.get(requested.productId);
        if (!product || product.status !== ProductStatus.active) {
          throw new BadRequestException(
            'One or more requested products are unavailable.',
          );
        }

        const variant = requested.variantId
          ? product.variants.find(
              (v) => v.id === requested.variantId && v.isActive !== false,
            )
          : null;

        if (requested.variantId && !variant) {
          throw new BadRequestException(
            `Selected variant for "${product.title}" is invalid or inactive.`,
          );
        }

        if (variant && variant.inventoryQuantity < requested.quantity) {
          throw new BadRequestException(
            `Insufficient stock for "${product.title}" (${variant.variantName}).`,
          );
        }

        const unitPrice = roundMoney(
          Number(product.basePrice) + Number(variant?.priceAdjustment ?? 0),
        );

        lines.push({
          cartItemId: null,
          productId: product.id,
          variantId: variant?.id ?? null,
          shopId: product.shop.id,
          shopName: product.shop.shopName,
          shopSlug: product.shop.slug,
          shopLogoUrl: product.shop.logoUrl,
          itemTitle: product.title,
          variantTitle: variant?.variantName ?? null,
          unitPrice,
          quantity: requested.quantity,
          totalPrice: roundMoney(unitPrice * requested.quantity),
          imageUrl: product.images[0]?.imageUrl ?? null,
          currency: product.currency ?? 'USD',
        });
      }

      return { lines, cartItemIdsToClear: [] };
    }

    const cartItems = await this.prisma.cartItem.findMany({
      where: {
        userId,
        ...(dto.cartItemIds && dto.cartItemIds.length > 0
          ? { id: { in: dto.cartItemIds } }
          : {}),
      },
      include: {
        product: {
          include: {
            shop: {
              select: { id: true, shopName: true, slug: true, logoUrl: true },
            },
            images: {
              select: { imageUrl: true },
              orderBy: { sortOrder: 'asc' },
              take: 1,
            },
          },
        },
        variant: true,
      },
      orderBy: { createdAt: 'asc' },
    });

    if (cartItems.length === 0) {
      throw new BadRequestException('Your shopping cart is empty.');
    }

    const lines: ResolvedCheckoutLine[] = [];
    const cartItemIdsToClear: string[] = [];

    for (const item of cartItems) {
      if (item.product.status !== ProductStatus.active) {
        throw new BadRequestException(
          `Product "${item.product.title}" is no longer active.`,
        );
      }

      if (item.variant) {
        if (item.variant.isActive === false) {
          throw new BadRequestException(
            `Variant "${item.variant.variantName}" for "${item.product.title}" is no longer active.`,
          );
        }
        if (item.variant.inventoryQuantity < item.quantity) {
          throw new BadRequestException(
            `Insufficient stock for "${item.product.title}" (${item.variant.variantName}).`,
          );
        }
      }

      const unitPrice = roundMoney(
        Number(item.product.basePrice) +
          Number(item.variant?.priceAdjustment ?? 0),
      );

      lines.push({
        cartItemId: item.id,
        productId: item.productId,
        variantId: item.variantId,
        shopId: item.product.shop.id,
        shopName: item.product.shop.shopName,
        shopSlug: item.product.shop.slug,
        shopLogoUrl: item.product.shop.logoUrl,
        itemTitle: item.product.title,
        variantTitle: item.variant?.variantName ?? null,
        unitPrice,
        quantity: item.quantity,
        totalPrice: roundMoney(unitPrice * item.quantity),
        imageUrl: item.product.images[0]?.imageUrl ?? null,
        currency: item.product.currency ?? 'USD',
      });
      cartItemIdsToClear.push(item.id);
    }

    return { lines, cartItemIdsToClear };
  }

  private groupByShop(
    lines: ResolvedCheckoutLine[],
    courier: CheckoutCourier,
  ): ShopGroupSummary[] {
    const grouped = new Map<string, ResolvedCheckoutLine[]>();
    for (const line of lines) {
      const list = grouped.get(line.shopId) ?? [];
      list.push(line);
      grouped.set(line.shopId, list);
    }

    const perShopShipping = COURIER_CONFIG[courier].shippingFee;
    const shops: ShopGroupSummary[] = [];

    for (const [shopId, shopLines] of grouped.entries()) {
      const subtotal = roundMoney(
        shopLines.reduce((sum, item) => sum + item.totalPrice, 0),
      );
      const platformFee = roundMoney(
        Math.max(MIN_PLATFORM_FEE, subtotal * PLATFORM_FEE_RATE),
      );
      const taxAmount = 0;
      const totalAmount = roundMoney(
        subtotal + perShopShipping + platformFee + taxAmount,
      );
      const netSellerPayout = roundMoney(Math.max(0, subtotal - platformFee));

      shops.push({
        shopId,
        shopName: shopLines[0].shopName,
        shopSlug: shopLines[0].shopSlug,
        itemCount: shopLines.reduce((sum, item) => sum + item.quantity, 0),
        subtotal,
        shippingFee: perShopShipping,
        platformFee,
        taxAmount,
        totalAmount,
        netSellerPayout,
        items: shopLines.map((line) => ({
          productId: line.productId,
          variantId: line.variantId,
          itemTitle: line.itemTitle,
          variantTitle: line.variantTitle,
          unitPrice: line.unitPrice,
          quantity: line.quantity,
          totalPrice: line.totalPrice,
          imageUrl: line.imageUrl,
        })),
      });
    }

    return shops;
  }

  private serializeOrder(order: {
    id: string;
    orderNumber: string;
    buyerId: string;
    shopId: string;
    status: string;
    subtotal: unknown;
    shippingFee: unknown;
    platformFee: unknown;
    taxAmount: unknown;
    totalAmount: unknown;
    shippingAddress: unknown;
    shippingCarrier: string | null;
    trackingNumber: string | null;
    createdAt: Date;
    updatedAt: Date;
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
      unitPrice: unknown;
      quantity: number;
      totalPrice: unknown;
      product?: { images?: Array<{ imageUrl: string }> } | null;
    }>;
    escrowTransaction: {
      id: string;
      orderId: string;
      paymentProcessorRef: string;
      paymentStatus: string;
      grossAmount: unknown;
      netSellerPayout: unknown;
      payoutReleaseDue: Date | null;
      releasedAt: Date | null;
      createdAt: Date;
    } | null;
  }) {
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
      shippingCarrier: order.shippingCarrier,
      trackingNumber: order.trackingNumber,
      createdAt: order.createdAt.toISOString(),
      updatedAt: order.updatedAt.toISOString(),
      shop: order.shop,
      items: order.items.map((item) => ({
        id: item.id,
        productId: item.productId,
        variantId: item.variantId,
        itemTitle: item.itemTitle,
        variantTitle: item.variantTitle,
        unitPrice: Number(item.unitPrice),
        quantity: item.quantity,
        totalPrice: Number(item.totalPrice),
        imageUrl: item.product?.images?.[0]?.imageUrl ?? null,
      })),
      escrowTransaction: order.escrowTransaction
        ? {
            id: order.escrowTransaction.id,
            orderId: order.escrowTransaction.orderId,
            paymentProcessorRef: order.escrowTransaction.paymentProcessorRef,
            paymentStatus: order.escrowTransaction.paymentStatus,
            grossAmount: Number(order.escrowTransaction.grossAmount),
            netSellerPayout: Number(order.escrowTransaction.netSellerPayout),
            payoutReleaseDue:
              order.escrowTransaction.payoutReleaseDue?.toISOString() ?? null,
            releasedAt:
              order.escrowTransaction.releasedAt?.toISOString() ?? null,
            createdAt: order.escrowTransaction.createdAt.toISOString(),
          }
        : null,
      escrowStatus: order.escrowTransaction?.paymentStatus ?? null,
    };
  }
}
