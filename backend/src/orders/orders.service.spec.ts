import {
  BadRequestException,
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
  let orderUpdate: ReturnType<typeof vi.fn>;
  let escrowUpdate: ReturnType<typeof vi.fn>;
  let transactionMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    orderFindMany = vi.fn();
    orderCount = vi.fn();
    orderFindUnique = vi.fn();
    orderUpdate = vi.fn();
    escrowUpdate = vi.fn();
    transactionMock = vi.fn(async (callback: (tx: any) => Promise<any>) =>
      callback({
        order: { update: orderUpdate },
        escrowTransaction: { update: escrowUpdate },
      }),
    );

    prisma = {
      order: {
        findMany: orderFindMany,
        count: orderCount,
        findUnique: orderFindUnique,
        update: orderUpdate,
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
        orderUpdate.mockResolvedValue(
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

        expect(orderUpdate).toHaveBeenCalledWith(
          expect.objectContaining({
            where: { id: order.id },
            data: {
              status: OrderStatus.shipped,
              shippingCarrier: 'SiCepat',
              trackingNumber: 'SC123456',
            },
          }),
        );
        expect(result.status).toBe(OrderStatus.shipped);
        expect(result.shippingCarrier).toBe('SiCepat');
        expect(result.trackingNumber).toBe('SC123456');
      }
    });

    it('throws ForbiddenException if merchant does not own the shop', async () => {
      orderFindUnique.mockResolvedValue(makeOrder({ status: OrderStatus.paid }));

      await expect(
        service.shipOrder('other-merchant', 'SOC-2026-9081', {
          shippingCarrier: 'JNE',
          trackingNumber: 'JNE001',
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(orderUpdate).not.toHaveBeenCalled();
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
      expect(orderUpdate).not.toHaveBeenCalled();
    });
  });

  describe('confirmDelivery', () => {
    it.each([OrderStatus.shipped, OrderStatus.delivered])(
      'transitions %s order to completed and releases escrow to seller',
      async (status) => {
        const order = makeOrder({ status });
        orderFindUnique.mockResolvedValue(order);
        orderUpdate.mockResolvedValue(
          makeOrder({ status: OrderStatus.completed }),
        );
        escrowUpdate.mockResolvedValue({
          ...order.escrowTransaction,
          paymentStatus: PaymentStatus.released_to_seller,
          releasedAt: new Date('2026-10-26T10:00:00.000Z'),
        });

        const result = await service.confirmDelivery('buyer-1', order.id);

        expect(transactionMock).toHaveBeenCalled();
        expect(orderUpdate).toHaveBeenCalledWith(
          expect.objectContaining({
            where: { id: order.id },
            data: { status: OrderStatus.completed },
          }),
        );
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
        orderUpdate.mockResolvedValue(
          makeOrder({ status: OrderStatus.disputed }),
        );
        escrowUpdate.mockResolvedValue({
          ...order.escrowTransaction,
          paymentStatus: PaymentStatus.in_escrow,
          payoutReleaseDue: null,
          releasedAt: null,
        });

        const result = await service.disputeOrder('buyer-1', order.id, {
          reason: '  Item arrived damaged and missing accessories.  ',
        });

        expect(transactionMock).toHaveBeenCalled();
        expect(orderUpdate).toHaveBeenCalledWith(
          expect.objectContaining({
            where: { id: order.id },
            data: { status: OrderStatus.disputed },
          }),
        );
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
});
