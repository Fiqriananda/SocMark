import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OrderStatus, PaymentStatus } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ListOrdersDto } from './dto/list-orders.dto.js';
import { OrdersService } from './orders.service.js';

function makeOrder(overrides: Record<string, any> = {}) {
  const createdAt = new Date('2026-10-24T14:30:00.000Z');
  const updatedAt = new Date('2026-10-25T09:15:00.000Z');
  return {
    id: '11111111-1111-4111-8111-111111111111',
    orderNumber: 'SOC-2026-9081',
    buyerId: 'buyer-1',
    shopId: 'shop-1',
    status: OrderStatus.shipped,
    subtotal: '38.00',
    shippingFee: '7.00',
    platformFee: '1.50',
    taxAmount: '0.00',
    totalAmount: '46.50',
    shippingAddress: {
      name: 'John Doe',
      phone: '+62 812-3456-7890',
      full: 'Jl. Sudirman No. 45, Jakarta',
    },
    shippingCarrier: 'J&T Express',
    trackingNumber: 'JT889210293',
    createdAt,
    updatedAt,
    shop: {
      id: 'shop-1',
      ownerId: 'merchant-1',
      shopName: 'Urban Streetwear Official',
      slug: 'urban-streetwear-official',
      logoUrl: null,
    },
    items: [
      {
        id: 'item-1',
        productId: 'prod-1',
        variantId: 'var-1',
        itemTitle: 'Oversized Heavyweight Tee',
        variantTitle: 'Color: Black | Size: XL',
        unitPrice: '38.00',
        quantity: 1,
        totalPrice: '38.00',
        product: {
          id: 'prod-1',
          slug: 'oversized-heavyweight-tee',
          images: [{ imageUrl: 'https://example.com/tee.jpg' }],
        },
      },
    ],
    escrowTransaction: {
      id: 'escrow-1',
      orderId: '11111111-1111-4111-8111-111111111111',
      paymentProcessorRef: 'pi_123',
      paymentStatus: PaymentStatus.in_escrow,
      grossAmount: '46.50',
      netSellerPayout: '45.00',
      payoutReleaseDue: new Date('2026-10-27T09:15:00.000Z'),
      releasedAt: null,
      createdAt,
    },
    ...overrides,
  };
}

describe('OrdersService', () => {
  let service: OrdersService;
  let prisma: PrismaService;
  let orderFindMany: ReturnType<typeof vi.fn>;
  let orderCount: ReturnType<typeof vi.fn>;
  let orderFindUnique: ReturnType<typeof vi.fn>;
  let orderFindUniqueOrThrow: ReturnType<typeof vi.fn>;
  let orderUpdateMany: ReturnType<typeof vi.fn>;
  let escrowUpdate: ReturnType<typeof vi.fn>;
  let variantUpdate: ReturnType<typeof vi.fn>;
  let transactionMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    orderFindMany = vi.fn();
    orderCount = vi.fn();
    orderFindUnique = vi.fn();
    orderFindUniqueOrThrow = vi.fn();
    orderUpdateMany = vi.fn();
    escrowUpdate = vi.fn();
    variantUpdate = vi.fn();
    transactionMock = vi.fn(async (callback: (tx: any) => Promise<any>) =>
      callback({
        order: {
          updateMany: orderUpdateMany,
          findUniqueOrThrow: orderFindUniqueOrThrow,
        },
        escrowTransaction: { update: escrowUpdate },
        productVariant: { update: variantUpdate },
      }),
    );

    prisma = {
      order: {
        findMany: orderFindMany,
        count: orderCount,
        findUnique: orderFindUnique,
        findUniqueOrThrow: orderFindUniqueOrThrow,
        updateMany: orderUpdateMany,
      },
      escrowTransaction: {
        update: escrowUpdate,
      },
      $transaction: transactionMock,
    } as unknown as PrismaService;

    service = new OrdersService(prisma);
  });

  describe('listOrders', () => {
    it('lists buyer orders with status filter, pagination, and serialized fields', async () => {
      const order = makeOrder();
      orderFindMany.mockResolvedValue([order]);
      orderCount.mockResolvedValue(1);

      const query = Object.assign(new ListOrdersDto(), {
        status: OrderStatus.shipped,
        page: 2,
        limit: 5,
      });

      const result = await service.listOrders('buyer-1', 'REGULAR_USER', query);

      expect(orderFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            buyerId: 'buyer-1',
            status: OrderStatus.shipped,
          },
          skip: 5,
          take: 5,
          orderBy: { createdAt: 'desc' },
        }),
      );
      expect(result.meta).toEqual({
        page: 2,
        limit: 5,
        total: 1,
        totalPages: 1,
      });
      expect(result.data[0]).toMatchObject({
        orderNumber: 'SOC-2026-9081',
        totalAmount: 46.5,
        shippingCarrier: 'J&T Express',
        trackingNumber: 'JT889210293',
        escrowStatus: PaymentStatus.in_escrow,
      });
      expect(result.data[0].shop).not.toHaveProperty('ownerId');
      expect(result.data[0].tracking.currentStep).toBe(2);
    });

    it('lists merchant shop orders when X-Active-Role is MERCHANT', async () => {
      orderFindMany.mockResolvedValue([makeOrder()]);
      orderCount.mockResolvedValue(1);

      const query = new ListOrdersDto();
      await service.listOrders('merchant-1', 'MERCHANT', query);

      expect(orderFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            shop: { ownerId: 'merchant-1' },
          },
        }),
      );
    });
  });

  describe('getOrderById', () => {
    it('returns order details for the buyer, shop owner, or ADMIN', async () => {
      const order = makeOrder();
      orderFindUnique.mockResolvedValue(order);

      await expect(
        service.getOrderById('buyer-1', 'REGULAR_USER', order.id),
      ).resolves.toMatchObject({ orderNumber: 'SOC-2026-9081' });

      await expect(
        service.getOrderById('merchant-1', 'MERCHANT', 'SOC-2026-9081'),
      ).resolves.toMatchObject({ orderNumber: 'SOC-2026-9081' });

      await expect(
        service.getOrderById('admin-99', 'ADMIN', order.id),
      ).resolves.toMatchObject({ orderNumber: 'SOC-2026-9081' });

      expect(orderFindUnique).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ where: { id: order.id } }),
      );
      expect(orderFindUnique).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ where: { orderNumber: 'SOC-2026-9081' } }),
      );
    });

    it('throws NotFoundException if order does not exist', async () => {
      orderFindUnique.mockResolvedValue(null);

      await expect(
        service.getOrderById('buyer-1', 'REGULAR_USER', 'missing-id'),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws ForbiddenException if user does not own order and is not ADMIN', async () => {
      orderFindUnique.mockResolvedValue(makeOrder());

      await expect(
        service.getOrderById('stranger-1', 'REGULAR_USER', 'SOC-2026-9081'),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('shipOrder', () => {
    it('updates carrier & tracking and transitions paid/processing orders to shipped', async () => {
      for (const initialStatus of [OrderStatus.paid, OrderStatus.processing]) {
        const order = makeOrder({
          status: initialStatus,
          shippingCarrier: null,
          trackingNumber: null,
        });
        orderFindUnique.mockResolvedValue(order);
        orderUpdateMany.mockResolvedValue({ count: 1 });
        orderFindUniqueOrThrow.mockResolvedValue(
          makeOrder({
            status: OrderStatus.shipped,
            shippingCarrier: 'SiCepat',
            trackingNumber: 'SC123456',
          }),
        );

        const result = await service.shipOrder('merchant-1', order.id, {
          shippingCarrier: '  SiCepat  ',
          trackingNumber: '  SC123456  ',
        });

        expect(transactionMock).toHaveBeenCalled();
        expect(orderUpdateMany).toHaveBeenCalledWith({
          where: {
            id: order.id,
            status: { in: [OrderStatus.paid, OrderStatus.processing] },
          },
          data: {
            status: OrderStatus.shipped,
            shippingCarrier: 'SiCepat',
            trackingNumber: 'SC123456',
          },
        });
        expect(result.status).toBe(OrderStatus.shipped);
        expect(result.shippingCarrier).toBe('SiCepat');
        expect(result.trackingNumber).toBe('SC123456');
      }
    });

    it('throws ConflictException if order status changed concurrently before shipping', async () => {
      orderFindUnique.mockResolvedValue(makeOrder({ status: OrderStatus.paid }));
      orderUpdateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.shipOrder('merchant-1', 'SOC-2026-9081', {
          shippingCarrier: 'JNE',
          trackingNumber: 'JNE001',
        }),
      ).rejects.toThrow(ConflictException);
      expect(orderFindUniqueOrThrow).not.toHaveBeenCalled();
    });

    it('throws ForbiddenException if merchant does not own the shop', async () => {
      orderFindUnique.mockResolvedValue(makeOrder({ status: OrderStatus.paid }));

      await expect(
        service.shipOrder('other-merchant', 'SOC-2026-9081', {
          shippingCarrier: 'JNE',
          trackingNumber: 'JNE001',
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(orderUpdateMany).not.toHaveBeenCalled();
    });

    it.each([
      OrderStatus.pending_payment,
      OrderStatus.shipped,
      OrderStatus.delivered,
      OrderStatus.completed,
      OrderStatus.disputed,
      OrderStatus.cancelled,
    ])('throws BadRequestException when shipping order in %s status', async (status) => {
      orderFindUnique.mockResolvedValue(makeOrder({ status }));

      await expect(
        service.shipOrder('merchant-1', 'SOC-2026-9081', {
          shippingCarrier: 'JNE',
          trackingNumber: 'JNE001',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(orderUpdateMany).not.toHaveBeenCalled();
    });
  });

  describe('confirmDelivery', () => {
    it.each([OrderStatus.shipped, OrderStatus.delivered])(
      'transitions %s order to completed and releases escrow to seller',
      async (status) => {
        const order = makeOrder({ status });
        const releasedAt = new Date('2026-10-26T10:00:00.000Z');
        orderFindUnique.mockResolvedValue(order);
        orderUpdateMany.mockResolvedValue({ count: 1 });
        escrowUpdate.mockResolvedValue({
          ...order.escrowTransaction,
          paymentStatus: PaymentStatus.released_to_seller,
          releasedAt,
        });
        orderFindUniqueOrThrow.mockResolvedValue(
          makeOrder({
            status: OrderStatus.completed,
            escrowTransaction: {
              ...order.escrowTransaction,
              paymentStatus: PaymentStatus.released_to_seller,
              releasedAt,
            },
          }),
        );

        const result = await service.confirmDelivery('buyer-1', order.id);

        expect(transactionMock).toHaveBeenCalled();
        expect(orderUpdateMany).toHaveBeenCalledWith({
          where: {
            id: order.id,
            status: { in: [OrderStatus.shipped, OrderStatus.delivered] },
          },
          data: { status: OrderStatus.completed },
        });
        expect(escrowUpdate).toHaveBeenCalledWith({
          where: { orderId: order.id },
          data: {
            paymentStatus: PaymentStatus.released_to_seller,
            releasedAt: expect.any(Date),
          },
        });
        expect(result.status).toBe(OrderStatus.completed);
        expect(result.escrowStatus).toBe(PaymentStatus.released_to_seller);
      },
    );

    it('throws ConflictException and does not release escrow if order status changed concurrently', async () => {
      orderFindUnique.mockResolvedValue(makeOrder({ status: OrderStatus.shipped }));
      orderUpdateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.confirmDelivery('buyer-1', 'SOC-2026-9081'),
      ).rejects.toThrow(ConflictException);
      expect(escrowUpdate).not.toHaveBeenCalled();
    });

    it('throws ForbiddenException when non-buyer attempts delivery confirmation', async () => {
      orderFindUnique.mockResolvedValue(makeOrder({ status: OrderStatus.shipped }));

      await expect(
        service.confirmDelivery('merchant-1', 'SOC-2026-9081'),
      ).rejects.toThrow(ForbiddenException);
      expect(transactionMock).not.toHaveBeenCalled();
    });

    it.each([
      OrderStatus.pending_payment,
      OrderStatus.paid,
      OrderStatus.processing,
      OrderStatus.completed,
      OrderStatus.disputed,
      OrderStatus.cancelled,
    ])(
      'throws BadRequestException when confirming delivery on %s order',
      async (status) => {
        orderFindUnique.mockResolvedValue(makeOrder({ status }));

        await expect(
          service.confirmDelivery('buyer-1', 'SOC-2026-9081'),
        ).rejects.toThrow(BadRequestException);
        expect(transactionMock).not.toHaveBeenCalled();
      },
    );
  });

  describe('disputeOrder', () => {
    it.each([
      OrderStatus.paid,
      OrderStatus.processing,
      OrderStatus.shipped,
      OrderStatus.delivered,
    ])(
      'transitions %s order to disputed and holds escrow release',
      async (status) => {
        const order = makeOrder({ status });
        orderFindUnique.mockResolvedValue(order);
        orderUpdateMany.mockResolvedValue({ count: 1 });
        escrowUpdate.mockResolvedValue({
          ...order.escrowTransaction,
          paymentStatus: PaymentStatus.in_escrow,
          payoutReleaseDue: null,
          releasedAt: null,
        });
        orderFindUniqueOrThrow.mockResolvedValue(
          makeOrder({
            status: OrderStatus.disputed,
            escrowTransaction: {
              ...order.escrowTransaction,
              paymentStatus: PaymentStatus.in_escrow,
              payoutReleaseDue: null,
              releasedAt: null,
            },
          }),
        );

        const result = await service.disputeOrder('buyer-1', order.id, {
          reason: '  Item arrived damaged and missing accessories.  ',
        });

        expect(transactionMock).toHaveBeenCalled();
        expect(orderUpdateMany).toHaveBeenCalledWith({
          where: {
            id: order.id,
            status: {
              in: [
                OrderStatus.paid,
                OrderStatus.processing,
                OrderStatus.shipped,
                OrderStatus.delivered,
              ],
            },
          },
          data: { status: OrderStatus.disputed },
        });
        expect(escrowUpdate).toHaveBeenCalledWith({
          where: { orderId: order.id },
          data: {
            paymentStatus: PaymentStatus.in_escrow,
            payoutReleaseDue: null,
            releasedAt: null,
          },
        });
        expect(result.status).toBe(OrderStatus.disputed);
        expect(result.escrowStatus).toBe(PaymentStatus.in_escrow);
        expect(result.escrowTransaction?.payoutReleaseDue).toBeNull();
        expect(result.disputeReason).toBe(
          'Item arrived damaged and missing accessories.',
        );
      },
    );

    it('throws ConflictException and does not reset escrow if order status changed concurrently', async () => {
      orderFindUnique.mockResolvedValue(makeOrder({ status: OrderStatus.shipped }));
      orderUpdateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.disputeOrder('buyer-1', 'SOC-2026-9081', {
          reason: 'Valid reason longer than 10 characters.',
        }),
      ).rejects.toThrow(ConflictException);
      expect(escrowUpdate).not.toHaveBeenCalled();
    });

    it('throws ForbiddenException when non-buyer raises a dispute', async () => {
      orderFindUnique.mockResolvedValue(makeOrder({ status: OrderStatus.shipped }));

      await expect(
        service.disputeOrder('merchant-1', 'SOC-2026-9081', {
          reason: 'Valid reason longer than 10 characters.',
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(transactionMock).not.toHaveBeenCalled();
    });

    it.each([
      OrderStatus.pending_payment,
      OrderStatus.completed,
      OrderStatus.disputed,
      OrderStatus.cancelled,
    ])('throws BadRequestException when disputing %s order', async (status) => {
      orderFindUnique.mockResolvedValue(makeOrder({ status }));

      await expect(
        service.disputeOrder('buyer-1', 'SOC-2026-9081', {
          reason: 'Valid reason longer than 10 characters.',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(transactionMock).not.toHaveBeenCalled();
    });

    it('throws BadRequestException if dispute reason is shorter than 10 chars or over 1000 chars', async () => {
      orderFindUnique.mockResolvedValue(makeOrder({ status: OrderStatus.shipped }));

      await expect(
        service.disputeOrder('buyer-1', 'SOC-2026-9081', {
          reason: '   too short   ',
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.disputeOrder('buyer-1', 'SOC-2026-9081', {
          reason: 'a'.repeat(1001),
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('updateOrderStatus', () => {
    it('transitions paid order to processing for shop owner', async () => {
      orderFindUnique.mockResolvedValue(makeOrder({ status: OrderStatus.paid }));
      orderUpdateMany.mockResolvedValue({ count: 1 });
      orderFindUniqueOrThrow.mockResolvedValue(makeOrder({ status: OrderStatus.processing }));

      const result = await service.updateOrderStatus('merchant-1', 'SOC-2026-9081', {
        status: OrderStatus.processing,
      });

      expect(result.status).toBe(OrderStatus.processing);
      expect(orderUpdateMany).toHaveBeenCalledWith({
        where: { id: '11111111-1111-4111-8111-111111111111', status: OrderStatus.paid },
        data: { status: OrderStatus.processing },
      });
    });

    it('restores variant stock and marks escrow refunded when cancelling order', async () => {
      orderFindUnique.mockResolvedValue(makeOrder({ status: OrderStatus.paid }));
      orderUpdateMany.mockResolvedValue({ count: 1 });
      orderFindUniqueOrThrow.mockResolvedValue(
        makeOrder({
          status: OrderStatus.cancelled,
          escrowTransaction: {
            ...makeOrder().escrowTransaction,
            paymentStatus: PaymentStatus.refunded,
          },
        }),
      );

      const result = await service.updateOrderStatus('merchant-1', 'SOC-2026-9081', {
        status: OrderStatus.cancelled,
      });

      expect(result.status).toBe(OrderStatus.cancelled);
      expect(variantUpdate).toHaveBeenCalledWith({
        where: { id: 'var-1' },
        data: { inventoryQuantity: { increment: 1 } },
      });
      expect(escrowUpdate).toHaveBeenCalledWith({
        where: { orderId: '11111111-1111-4111-8111-111111111111' },
        data: {
          paymentStatus: PaymentStatus.refunded,
          payoutReleaseDue: null,
          releasedAt: null,
        },
      });
    });

    it('rejects shipped transition without carrier and tracking number', async () => {
      orderFindUnique.mockResolvedValue(
        makeOrder({
          status: OrderStatus.processing,
          shippingCarrier: null,
          trackingNumber: null,
        }),
      );

      await expect(
        service.updateOrderStatus('merchant-1', 'SOC-2026-9081', {
          status: OrderStatus.shipped,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects invalid transition from paid directly to completed', async () => {
      orderFindUnique.mockResolvedValue(makeOrder({ status: OrderStatus.paid }));

      await expect(
        service.updateOrderStatus('merchant-1', 'SOC-2026-9081', {
          status: OrderStatus.completed,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws ForbiddenException when non-owner tries to update status', async () => {
      orderFindUnique.mockResolvedValue(makeOrder({ status: OrderStatus.paid }));

      await expect(
        service.updateOrderStatus('other-user', 'SOC-2026-9081', {
          status: OrderStatus.processing,
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('bulk updates multiple orders and reports updated vs failed counts', async () => {
      orderFindUnique
        .mockResolvedValueOnce(makeOrder({ id: 'o1', status: OrderStatus.paid }))
        .mockResolvedValueOnce(makeOrder({ id: 'o2', status: OrderStatus.completed }));
      orderUpdateMany.mockResolvedValue({ count: 1 });
      orderFindUniqueOrThrow.mockResolvedValue(
        makeOrder({ id: 'o1', status: OrderStatus.processing }),
      );

      const res = await service.bulkUpdateOrderStatus('merchant-1', {
        orderIds: ['o1', 'o2'],
        status: OrderStatus.processing,
      });

      expect(res.updatedCount).toBe(1);
      expect(res.failedCount).toBe(1);
      expect(res.results[0].ok).toBe(true);
      expect(res.results[1].ok).toBe(false);
    });
  });
});
