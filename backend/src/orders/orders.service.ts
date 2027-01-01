import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import { OrderStatus, PaymentStatus } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DisputeOrderDto } from './dto/dispute-order.dto.js';
import { ListOrdersDto } from './dto/list-orders.dto.js';
import { ShipOrderDto } from './dto/ship-order.dto.js';
import {
  BulkUpdateOrderStatusDto,
  UpdateOrderStatusDto,
} from './dto/update-order-status.dto.js';

const orderIncludes = {
  items: {
    include: {
      product: {
        select: {
          id: true,
          slug: true,
          images: {
            take: 1,
            orderBy: { sortOrder: 'asc' as const },
            select: { imageUrl: true },
          },
        },
      },
    },
  },
  shop: {
    select: {
      id: true,
      ownerId: true,
      shopName: true,
      slug: true,
      logoUrl: true,
    },
  },
  escrowTransaction: true,
};

const SHIPPABLE_STATUSES: readonly OrderStatus[] = [
  OrderStatus.paid,
  OrderStatus.processing,
];

const CONFIRMABLE_STATUSES: readonly OrderStatus[] = [
  OrderStatus.shipped,
  OrderStatus.delivered,
];

const DISPUTABLE_STATUSES: readonly OrderStatus[] = [
  OrderStatus.paid,
  OrderStatus.processing,
  OrderStatus.shipped,
  OrderStatus.delivered,
];

const MERCHANT_STATUS_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  [OrderStatus.pending_payment]: [OrderStatus.cancelled],
  [OrderStatus.paid]: [OrderStatus.processing, OrderStatus.shipped, OrderStatus.cancelled],
  [OrderStatus.processing]: [OrderStatus.shipped, OrderStatus.cancelled],
  [OrderStatus.shipped]: [OrderStatus.delivered],
  [OrderStatus.delivered]: [OrderStatus.completed],
  [OrderStatus.completed]: [],
  [OrderStatus.disputed]: [],
  [OrderStatus.cancelled]: [],
};

function formatShortTimestamp(value?: Date | string | null): string {
  if (!value) return '--';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '--';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function buildTrackingTimeline(order: {
  status: OrderStatus;
  trackingNumber: string | null;
  createdAt: Date;
  updatedAt: Date;
  escrowTransaction?: {
    createdAt?: Date;
    releasedAt?: Date | null;
  } | null;
}) {
  if (
    order.status === OrderStatus.pending_payment ||
    order.status === OrderStatus.cancelled
  ) {
    return {
      currentStep: 0,
      events: [],
    };
  }

  const paidTime = formatShortTimestamp(
    order.escrowTransaction?.createdAt ?? order.createdAt,
  );
  const updatedTime = formatShortTimestamp(order.updatedAt);

  if (order.status === OrderStatus.paid) {
    return {
      currentStep: 0,
      events: [
        { label: 'Order Paid', time: paidTime },
        { label: 'Being prepared by seller', time: 'Waiting' },
        { label: 'Handed to courier', time: 'Waiting' },
        { label: 'Out for Delivery', time: 'Waiting' },
        { label: 'Received & Escrow Released', time: 'Waiting' },
      ],
    };
  }

  if (order.status === OrderStatus.processing) {
    return {
      currentStep: 1,
      events: [
        { label: 'Order Paid', time: paidTime },
        { label: 'Being prepared by seller', time: updatedTime },
        { label: 'Handed to courier', time: 'Waiting' },
        { label: 'Out for Delivery', time: 'Waiting' },
        { label: 'Received & Escrow Released', time: 'Waiting' },
      ],
    };
  }

  if (order.status === OrderStatus.shipped) {
    return {
      currentStep: 2,
      events: [
        { label: 'Order Paid', time: paidTime },
        { label: 'Packed by Seller', time: paidTime },
        { label: 'In Transit', time: updatedTime },
        { label: 'Out for Delivery', time: 'In progress' },
        { label: 'Received & Escrow Released', time: '--' },
      ],
    };
  }

  if (order.status === OrderStatus.delivered) {
    return {
      currentStep: 3,
      events: [
        { label: 'Order Paid', time: paidTime },
        { label: 'Packed by Seller', time: paidTime },
        { label: 'In Transit', time: paidTime },
        { label: 'Delivered', time: updatedTime },
        { label: 'Received & Escrow Released', time: 'Awaiting confirmation' },
      ],
    };
  }

  if (order.status === OrderStatus.disputed) {
    const wasShipped = Boolean(order.trackingNumber);
    return {
      currentStep: wasShipped ? 3 : 1,
      events: [
        { label: 'Order Paid', time: paidTime },
        { label: 'Packed by Seller', time: paidTime },
        { label: 'In Transit', time: wasShipped ? paidTime : '--' },
        { label: 'Delivered', time: wasShipped ? updatedTime : '--' },
        { label: 'Received & Escrow Released', time: 'On hold' },
      ],
    };
  }

  // completed
  const releasedTime = formatShortTimestamp(
    order.escrowTransaction?.releasedAt ?? order.updatedAt,
  );
  return {
    currentStep: 4,
    events: [
      { label: 'Order Paid', time: paidTime },
      { label: 'Packed by Seller', time: paidTime },
      { label: 'In Transit', time: paidTime },
      { label: 'Out for Delivery', time: releasedTime },
      { label: 'Received & Escrow Released', time: releasedTime },
    ],
  };
}

function serializeOrder(order: any) {
  const tracking = buildTrackingTimeline(order);
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    buyerId: order.buyerId,
    sellerId: order.shop?.ownerId ?? null,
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
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    shop: order.shop
      ? {
          id: order.shop.id,
          shopName: order.shop.shopName,
          slug: order.shop.slug,
          logoUrl: order.shop.logoUrl ?? null,
        }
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
    escrowTransaction: order.escrowTransaction
      ? {
          id: order.escrowTransaction.id,
          paymentStatus: order.escrowTransaction.paymentStatus,
          grossAmount: Number(order.escrowTransaction.grossAmount),
          netSellerPayout: Number(order.escrowTransaction.netSellerPayout),
          payoutReleaseDue: order.escrowTransaction.payoutReleaseDue ?? null,
          releasedAt: order.escrowTransaction.releasedAt ?? null,
          createdAt: order.escrowTransaction.createdAt,
        }
      : null,
    escrowStatus: order.escrowTransaction?.paymentStatus ?? null,
    tracking,
  };
}

@Injectable()
export class OrdersService {
  constructor(private readonly prisma: PrismaService) {}

  private async findOrderOrThrow(idOrOrderNumber: string) {
    const where = isUUID(idOrOrderNumber)
      ? { id: idOrOrderNumber }
      : { orderNumber: idOrOrderNumber };

    const order = await this.prisma.order.findUnique({
      where,
      include: orderIncludes,
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    return order;
  }

  private assertValidTransition(
    currentStatus: OrderStatus,
    allowedStatuses: readonly OrderStatus[],
    actionLabel: string,
  ) {
    if (!allowedStatuses.includes(currentStatus)) {
      throw new BadRequestException(
        `Cannot ${actionLabel} order in "${currentStatus}" status`,
      );
    }
  }

  /**
   * List orders for the authenticated buyer or merchant shop (when X-Active-Role is MERCHANT).
   */
  async listOrders(userId: string, activeRole: string, query: ListOrdersDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const isMerchant = activeRole === 'MERCHANT';

    const where = {
      ...(isMerchant ? { shop: { ownerId: userId } } : { buyerId: userId }),
      ...(query.status ? { status: query.status } : {}),
    };

    const [orders, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: orderIncludes,
      }),
      this.prisma.order.count({ where }),
    ]);

    return {
      data: orders.map(serializeOrder),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Retrieve full order details & tracking timeline.
   * Accessible only to the order buyer, shop owner, or ADMIN.
   */
  async getOrderById(userId: string, activeRole: string, orderId: string) {
    const order = await this.findOrderOrThrow(orderId);

    const isBuyer = order.buyerId === userId;
    const isShopOwner = order.shop?.ownerId === userId;
    const isAdmin = activeRole === 'ADMIN';

    if (!isBuyer && !isShopOwner && !isAdmin) {
      throw new ForbiddenException(
        'You do not have permission to view this order',
      );
    }

    return serializeOrder(order);
  }

  /**
   * Update shipment carrier & tracking number and transition order from paid/processing to shipped.
   * Restricted to the shop owner (MERCHANT).
   */
  async shipOrder(userId: string, orderId: string, dto: ShipOrderDto) {
    const order = await this.findOrderOrThrow(orderId);

    if (order.shop?.ownerId !== userId) {
      throw new ForbiddenException('You can only ship orders from your own shop');
    }

    this.assertValidTransition(order.status, SHIPPABLE_STATUSES, 'ship');

    const shippingCarrier = dto.shippingCarrier.trim();
    const trackingNumber = dto.trackingNumber.trim();
    if (!shippingCarrier || !trackingNumber) {
      throw new BadRequestException(
        'Shipping carrier and tracking number are required',
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.order.updateMany({
        where: {
          id: order.id,
          status: { in: [...SHIPPABLE_STATUSES] },
        },
        data: {
          status: OrderStatus.shipped,
          shippingCarrier,
          trackingNumber,
        },
      });

      if (result.count === 0) {
        throw new ConflictException(
          'Order status has changed and can no longer be shipped',
        );
      }

      return tx.order.findUniqueOrThrow({
        where: { id: order.id },
        include: orderIncludes,
      });
    });

    return serializeOrder(updated);
  }

  async updateOrderStatus(
    userId: string,
    orderId: string,
    dto: UpdateOrderStatusDto,
  ) {
    const order = await this.findOrderOrThrow(orderId);

    if (order.shop?.ownerId !== userId) {
      throw new ForbiddenException(
        'You can only update orders from your own shop',
      );
    }

    const targetStatus = dto.status;
    if (order.status === targetStatus) {
      throw new BadRequestException(
        `Order is already in "${targetStatus}" status`,
      );
    }

    const allowedNext = MERCHANT_STATUS_TRANSITIONS[order.status] ?? [];
    if (!allowedNext.includes(targetStatus)) {
      throw new BadRequestException(
        `Cannot transition order from "${order.status}" to "${targetStatus}"`,
      );
    }

    const nextCarrier =
      dto.shippingCarrier?.trim() || order.shippingCarrier?.trim() || null;
    const nextTracking =
      dto.trackingNumber?.trim() || order.trackingNumber?.trim() || null;

    if (targetStatus === OrderStatus.shipped && (!nextCarrier || !nextTracking)) {
      throw new BadRequestException(
        'Shipping carrier and tracking number are required when marking order as shipped',
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const updateData: {
        status: OrderStatus;
        shippingCarrier?: string;
        trackingNumber?: string;
      } = { status: targetStatus };

      if (targetStatus === OrderStatus.shipped && nextCarrier && nextTracking) {
        updateData.shippingCarrier = nextCarrier;
        updateData.trackingNumber = nextTracking;
      }

      const result = await tx.order.updateMany({
        where: {
          id: order.id,
          status: order.status,
        },
        data: updateData,
      });

      if (result.count === 0) {
        throw new ConflictException(
          'Order status has changed concurrently and could not be updated',
        );
      }

      if (targetStatus === OrderStatus.cancelled) {
        for (const item of order.items ?? []) {
          if (item.variantId && item.quantity > 0) {
            await tx.productVariant.update({
              where: { id: item.variantId },
              data: { inventoryQuantity: { increment: item.quantity } },
            });
          }
        }
        if (order.escrowTransaction) {
          await tx.escrowTransaction.update({
            where: { orderId: order.id },
            data: {
              paymentStatus: PaymentStatus.refunded,
              payoutReleaseDue: null,
              releasedAt: null,
            },
          });
        }
      }

      if (targetStatus === OrderStatus.completed && order.escrowTransaction) {
        await tx.escrowTransaction.update({
          where: { orderId: order.id },
          data: {
            paymentStatus: PaymentStatus.released_to_seller,
            releasedAt: new Date(),
          },
        });
      }

      return tx.order.findUniqueOrThrow({
        where: { id: order.id },
        include: orderIncludes,
      });
    });

    return serializeOrder(updated);
  }

  async bulkUpdateOrderStatus(userId: string, dto: BulkUpdateOrderStatusDto) {
    const uniqueIds = Array.from(
      new Set(dto.orderIds.map((id) => id.trim()).filter(Boolean)),
    );
    const results: Array<{
      orderId: string;
      ok: boolean;
      status?: OrderStatus;
      error?: string;
    }> = [];

    for (const orderId of uniqueIds) {
      try {
        const updated = await this.updateOrderStatus(userId, orderId, {
          status: dto.status,
          shippingCarrier: dto.shippingCarrier,
          trackingNumber: dto.trackingNumber,
        });
        results.push({ orderId, ok: true, status: updated.status });
      } catch (err) {
        results.push({
          orderId,
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to update order',
        });
      }
    }

    const updatedCount = results.filter((r) => r.ok).length;
    return {
      updatedCount,
      failedCount: results.length - updatedCount,
      results,
    };
  }

  /**
   * Confirm delivery as the buyer, transition order to completed, and release escrow funds.
   */
  async confirmDelivery(userId: string, orderId: string) {
    const order = await this.findOrderOrThrow(orderId);

    if (order.buyerId !== userId) {
      throw new ForbiddenException('Only the order buyer can confirm delivery');
    }

    this.assertValidTransition(
      order.status,
      CONFIRMABLE_STATUSES,
      'confirm delivery for',
    );

    const releasedAt = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.order.updateMany({
        where: {
          id: order.id,
          status: { in: [...CONFIRMABLE_STATUSES] },
        },
        data: { status: OrderStatus.completed },
      });

      if (result.count === 0) {
        throw new ConflictException(
          'Order status has changed and delivery can no longer be confirmed',
        );
      }

      if (order.escrowTransaction) {
        await tx.escrowTransaction.update({
          where: { orderId: order.id },
          data: {
            paymentStatus: PaymentStatus.released_to_seller,
            releasedAt,
          },
        });
      }

      return tx.order.findUniqueOrThrow({
        where: { id: order.id },
        include: orderIncludes,
      });
    });

    return serializeOrder(updated);
  }

  /**
   * Raise a dispute as the buyer, transition order to disputed, and hold escrow release.
   */
  async disputeOrder(userId: string, orderId: string, dto: DisputeOrderDto) {
    const order = await this.findOrderOrThrow(orderId);

    if (order.buyerId !== userId) {
      throw new ForbiddenException('Only the order buyer can raise a dispute');
    }

    this.assertValidTransition(order.status, DISPUTABLE_STATUSES, 'dispute');

    const reason = dto.reason?.trim() ?? '';
    if (reason.length < 10 || reason.length > 1000) {
      throw new BadRequestException(
        'Dispute reason must be between 10 and 1000 characters',
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.order.updateMany({
        where: {
          id: order.id,
          status: { in: [...DISPUTABLE_STATUSES] },
        },
        data: { status: OrderStatus.disputed },
      });

      if (result.count === 0) {
        throw new ConflictException(
          'Order status has changed and can no longer be disputed',
        );
      }

      if (order.escrowTransaction) {
        await tx.escrowTransaction.update({
          where: { orderId: order.id },
          data: {
            paymentStatus: PaymentStatus.in_escrow,
            payoutReleaseDue: null,
            releasedAt: null,
          },
        });
      }

      return tx.order.findUniqueOrThrow({
        where: { id: order.id },
        include: orderIncludes,
      });
    });

    return {
      ...serializeOrder(updated),
      disputeReason: reason,
    };
  }
}
