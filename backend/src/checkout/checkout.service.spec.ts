import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  OrderStatus,
  PaymentStatus,
  ProductStatus,
} from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CheckoutService } from './checkout.service.js';

describe('CheckoutService', () => {
  let service: CheckoutService;
  let prisma: {
    cartItem: {
      findMany: ReturnType<typeof vi.fn>;
      deleteMany: ReturnType<typeof vi.fn>;
    };
    product: {
      findMany: ReturnType<typeof vi.fn>;
    };
    productVariant: {
      updateMany: ReturnType<typeof vi.fn>;
    };
    order: {
      create: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
      findUniqueOrThrow: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
    };
    escrowTransaction: {
      update: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
    };
    $transaction: ReturnType<typeof vi.fn>;
  };

  const buyerId = '11111111-1111-4111-8111-111111111111';
  const otherUserId = '22222222-2222-4222-8222-222222222222';
  const orderId = '33333333-3333-4333-8333-333333333333';

  const makeCartItem = (overrides: {
    id: string;
    shopId: string;
    shopName: string;
    productId: string;
    variantId: string;
    title: string;
    basePrice: number;
    quantity: number;
    inventoryQuantity?: number;
  }) => ({
    id: overrides.id,
    userId: buyerId,
    productId: overrides.productId,
    variantId: overrides.variantId,
    quantity: overrides.quantity,
    product: {
      id: overrides.productId,
      title: overrides.title,
      basePrice: overrides.basePrice,
      currency: 'USD',
      status: ProductStatus.active,
      shop: {
        id: overrides.shopId,
        shopName: overrides.shopName,
        slug: overrides.shopName.toLowerCase().replace(/\s+/g, '-'),
        logoUrl: null,
      },
      images: [{ imageUrl: 'https://images.unsplash.com/photo-1' }],
    },
    variant: {
      id: overrides.variantId,
      productId: overrides.productId,
      variantName: 'Default',
      priceAdjustment: 0,
      inventoryQuantity: overrides.inventoryQuantity ?? 10,
      isActive: true,
    },
  });

  const makeOrderRecord = (overrides?: Partial<{
    id: string;
    orderNumber: string;
    buyerId: string;
    shopId: string;
    status: OrderStatus;
    paymentStatus: PaymentStatus;
    totalAmount: number;
  }>) => {
    const now = new Date('2026-12-13T10:00:00.000Z');
    return {
      id: overrides?.id ?? orderId,
      orderNumber: overrides?.orderNumber ?? 'SOC-2026-AABBCC',
      buyerId: overrides?.buyerId ?? buyerId,
      shopId: overrides?.shopId ?? 'shop-1',
      status: overrides?.status ?? OrderStatus.pending_payment,
      subtotal: 100,
      shippingFee: 12,
      platformFee: 3,
      taxAmount: 0,
      totalAmount: overrides?.totalAmount ?? 115,
      shippingAddress: {
        name: 'John Doe',
        phone: '+62 812-3456-7890',
        full: 'Jl. Sudirman No. 45, Jakarta',
      },
      shippingCarrier: 'Express Escrow Courier (1-2 Days)',
      trackingNumber: null,
      createdAt: now,
      updatedAt: now,
      shop: {
        id: overrides?.shopId ?? 'shop-1',
        shopName: 'Urban Streetwear',
        slug: 'urban-streetwear',
        logoUrl: null,
      },
      items: [
        {
          id: 'oi-1',
          productId: 'prod-1',
          variantId: 'var-1',
          itemTitle: 'Heavyweight Tee',
          variantTitle: 'Default',
          unitPrice: 50,
          quantity: 2,
          totalPrice: 100,
          product: { images: [{ imageUrl: 'https://images.unsplash.com/photo-1' }] },
        },
      ],
      escrowTransaction: {
        id: 'esc-1',
        orderId: overrides?.id ?? orderId,
        paymentProcessorRef: 'ESCROW-VA-123',
        paymentStatus: overrides?.paymentStatus ?? PaymentStatus.initiated,
        grossAmount: overrides?.totalAmount ?? 115,
        netSellerPayout: 97,
        payoutReleaseDue: null,
        releasedAt: null,
        createdAt: now,
      },
    };
  };

  beforeEach(async () => {
    prisma = {
      cartItem: {
        findMany: vi.fn(),
        deleteMany: vi.fn(),
      },
      product: {
        findMany: vi.fn(),
      },
      productVariant: {
        updateMany: vi.fn(),
      },
      order: {
        create: vi.fn(),
        findUnique: vi.fn(),
        findUniqueOrThrow: vi.fn(),
        updateMany: vi.fn(),
      },
      escrowTransaction: {
        update: vi.fn(),
        create: vi.fn(),
      },
      $transaction: vi.fn(async (callback: (tx: typeof prisma) => Promise<unknown>) =>
        callback(prisma),
      ),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CheckoutService,
        {
          provide: PrismaService,
          useValue: prisma,
        },
      ],
    }).compile();

    service = module.get<CheckoutService>(CheckoutService);
  });

  describe('preview', () => {
    it('throws BadRequestException when shopping cart is empty', async () => {
      prisma.cartItem.findMany.mockResolvedValue([]);

      await expect(service.preview(buyerId, {})).rejects.toThrow(
        BadRequestException,
      );
    });

    it('groups cart items by shop and computes multi-shop totals', async () => {
      prisma.cartItem.findMany.mockResolvedValue([
        makeCartItem({
          id: 'ci-1',
          shopId: 'shop-1',
          shopName: 'Urban Streetwear',
          productId: 'prod-1',
          variantId: 'var-1',
          title: 'Heavyweight Tee',
          basePrice: 50,
          quantity: 2,
        }),
        makeCartItem({
          id: 'ci-2',
          shopId: 'shop-2',
          shopName: 'AudioHub',
          productId: 'prod-2',
          variantId: 'var-2',
          title: 'Studio Headphones',
          basePrice: 80,
          quantity: 1,
        }),
      ]);

      const result = await service.preview(buyerId, {
        courier: 'standard',
        paymentMethod: 'va',
      });

      expect(result.shopCount).toBe(2);
      expect(result.itemCount).toBe(3);
      expect(result.summary.subtotal).toBe(180);
      expect(result.summary.shippingFee).toBe(10);
      expect(result.summary.platformFee).toBe(5.4);
      expect(result.summary.totalAmount).toBe(195.4);
    });
  });

  describe('createCheckout', () => {
    const address = {
      name: 'John Doe',
      phone: '+62 812-3456-7890',
      full: 'Jl. Sudirman No. 45, Jakarta Selatan',
    };

    it('splits orders per shop atomically, decrements stock, creates escrow, and clears cart', async () => {
      prisma.cartItem.findMany.mockResolvedValue([
        makeCartItem({
          id: 'ci-1',
          shopId: 'shop-1',
          shopName: 'Urban Streetwear',
          productId: 'prod-1',
          variantId: 'var-1',
          title: 'Heavyweight Tee',
          basePrice: 50,
          quantity: 2,
        }),
        makeCartItem({
          id: 'ci-2',
          shopId: 'shop-2',
          shopName: 'AudioHub',
          productId: 'prod-2',
          variantId: 'var-2',
          title: 'Studio Headphones',
          basePrice: 80,
          quantity: 1,
        }),
      ]);

      prisma.productVariant.updateMany.mockResolvedValue({ count: 1 });
      prisma.order.create
        .mockResolvedValueOnce(
          makeOrderRecord({ id: 'ord-1', shopId: 'shop-1', totalAmount: 115 }),
        )
        .mockResolvedValueOnce(
          makeOrderRecord({ id: 'ord-2', shopId: 'shop-2', totalAmount: 94.4 }),
        );
      prisma.cartItem.deleteMany.mockResolvedValue({ count: 2 });

      const result = await service.createCheckout(buyerId, {
        shippingAddress: address,
        paymentMethod: 'va',
        courier: 'express',
      });

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.productVariant.updateMany).toHaveBeenCalledTimes(2);
      expect(prisma.order.create).toHaveBeenCalledTimes(2);
      expect(prisma.cartItem.deleteMany).toHaveBeenCalledWith({
        where: { userId: buyerId, id: { in: ['ci-1', 'ci-2'] } },
      });
      expect(result.orderCount).toBe(2);
      expect(result.totalAmount).toBe(209.4);
    });

    it('throws BadRequestException and aborts order creation when stock decrement fails', async () => {
      prisma.cartItem.findMany.mockResolvedValue([
        makeCartItem({
          id: 'ci-1',
          shopId: 'shop-1',
          shopName: 'Urban Streetwear',
          productId: 'prod-1',
          variantId: 'var-1',
          title: 'Heavyweight Tee',
          basePrice: 50,
          quantity: 2,
          inventoryQuantity: 5,
        }),
      ]);

      prisma.productVariant.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.createCheckout(buyerId, {
          shippingAddress: address,
          paymentMethod: 'card',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.order.create).not.toHaveBeenCalled();
      expect(prisma.cartItem.deleteMany).not.toHaveBeenCalled();
    });
  });

  describe('payOrder', () => {
    it('throws NotFoundException when order does not exist', async () => {
      prisma.order.findUnique.mockResolvedValue(null);

      await expect(service.payOrder(buyerId, orderId, {})).rejects.toThrow(
        NotFoundException,
      );
    });

    it('throws ForbiddenException when order belongs to another user', async () => {
      prisma.order.findUnique.mockResolvedValue(
        makeOrderRecord({ buyerId: otherUserId }),
      );

      await expect(service.payOrder(buyerId, orderId, {})).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('throws BadRequestException when order is not pending_payment', async () => {
      prisma.order.findUnique.mockResolvedValue(
        makeOrderRecord({ status: OrderStatus.paid }),
      );

      await expect(service.payOrder(buyerId, orderId, {})).rejects.toThrow(
        BadRequestException,
      );
    });

    it('throws ConflictException when concurrent request already paid the order', async () => {
      prisma.order.findUnique.mockResolvedValue(makeOrderRecord());
      prisma.order.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.payOrder(buyerId, orderId, {})).rejects.toThrow(
        ConflictException,
      );
      expect(prisma.escrowTransaction.update).not.toHaveBeenCalled();
    });

    it('transitions order to paid and moves escrow transaction to in_escrow', async () => {
      prisma.order.findUnique.mockResolvedValue(makeOrderRecord());
      prisma.order.updateMany.mockResolvedValue({ count: 1 });
      prisma.escrowTransaction.update.mockResolvedValue({});
      prisma.order.findUniqueOrThrow.mockResolvedValue(
        makeOrderRecord({
          status: OrderStatus.paid,
          paymentStatus: PaymentStatus.in_escrow,
        }),
      );

      const result = await service.payOrder(buyerId, orderId, {
        paymentMethod: 'va',
      });

      expect(prisma.order.updateMany).toHaveBeenCalledWith({
        where: {
          id: orderId,
          buyerId,
          status: OrderStatus.pending_payment,
        },
        data: { status: OrderStatus.paid },
      });
      expect(prisma.escrowTransaction.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { orderId },
          data: expect.objectContaining({
            paymentStatus: PaymentStatus.in_escrow,
          }),
        }),
      );
      expect(result.status).toBe(OrderStatus.paid);
      expect(result.escrowStatus).toBe(PaymentStatus.in_escrow);
    });
  });
});
