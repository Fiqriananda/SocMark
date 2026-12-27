import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, ValidationPipe } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OrderStatus, PaymentStatus, ProductStatus } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CheckoutService } from './checkout.service.js';
import { CreateCheckoutDto } from './dto/create-checkout.dto.js';
import { CheckoutCourier, PaymentMethod } from './dto/shipping-address.dto.js';

function makeCartItem(o: {
  id: string; productId: string; variantId?: string | null; quantity: number;
  shopId: string; shopName: string; title: string; basePrice: string;
  variantName?: string; priceAdjustment?: string; inventoryQuantity?: number;
}) {
  return {
    id: o.id,
    userId: 'buyer-1',
    productId: o.productId,
    variantId: o.variantId ?? null,
    quantity: o.quantity,
    product: {
      id: o.productId,
      shopId: o.shopId,
      title: o.title,
      status: ProductStatus.active,
      basePrice: o.basePrice,
      shop: { id: o.shopId, shopName: o.shopName, slug: o.shopId },
      images: [{ imageUrl: `https://example.com/${o.productId}.jpg` }],
    },
    variant: o.variantId
      ? {
          id: o.variantId,
          productId: o.productId,
          variantName: o.variantName ?? 'Default',
          priceAdjustment: o.priceAdjustment ?? '0.00',
          inventoryQuantity: o.inventoryQuantity ?? 10,
          isActive: true,
        }
      : null,
  };
}

function makeOrder(overrides: Record<string, any> = {}) {
  const now = new Date('2026-12-13T10:00:00Z');
  return {
    id: '11111111-1111-4111-8111-111111111111',
    orderNumber: 'SOC-2026-4F9A',
    buyerId: 'buyer-1',
    shopId: 'shop-1',
    status: OrderStatus.pending_payment,
    subtotal: '38.00',
    shippingFee: '5.00',
    platformFee: '1.50',
    taxAmount: '3.80',
    totalAmount: '48.30',
    shippingAddress: { name: 'John Doe', phone: '+62 812-3456-7890', full: 'Jl. Sudirman No. 45' },
    shippingCarrier: 'Standard Postal Delivery (3-5 Days)',
    trackingNumber: null,
    createdAt: now,
    updatedAt: now,
    shop: { id: 'shop-1', ownerId: 'seller-1', shopName: 'Alpha Shop', slug: 'alpha-shop', logoUrl: null },
    items: [],
    escrowTransaction: {
      id: 'esc-1',
      orderId: '11111111-1111-4111-8111-111111111111',
      paymentProcessorRef: 'esc_va_abc',
      paymentStatus: PaymentStatus.initiated,
      grossAmount: '48.30',
      netSellerPayout: '43.00',
      payoutReleaseDue: null,
      releasedAt: null,
      createdAt: now,
    },
    ...overrides,
  };
}

describe('CheckoutService', () => {
  let service: CheckoutService;
  let mocks: Record<string, ReturnType<typeof vi.fn>>;

  beforeEach(() => {
    mocks = {
      cartFindMany: vi.fn(),
      cartDeleteMany: vi.fn(),
      productFindMany: vi.fn(),
      variantUpdateMany: vi.fn(),
      orderCreate: vi.fn(),
      orderFindUnique: vi.fn(),
      orderFindUniqueOrThrow: vi.fn(),
      orderUpdateMany: vi.fn(),
      escrowCreate: vi.fn(),
      escrowUpdate: vi.fn(),
    };

    const tx = {
      cartItem: { findMany: mocks.cartFindMany, deleteMany: mocks.cartDeleteMany },
      product: { findMany: mocks.productFindMany },
      productVariant: { updateMany: mocks.variantUpdateMany },
      order: { create: mocks.orderCreate, findUnique: mocks.orderFindUnique, findUniqueOrThrow: mocks.orderFindUniqueOrThrow, updateMany: mocks.orderUpdateMany },
      escrowTransaction: { create: mocks.escrowCreate, update: mocks.escrowUpdate },
    };

    mocks.transaction = vi.fn(async (cb: (client: any) => Promise<any>) => cb(tx));
    service = new CheckoutService({ ...tx, $transaction: mocks.transaction } as unknown as PrismaService);
  });

  describe('preview', () => {
    it('groups cart items by shopId and calculates subtotal, shipping, platform fee, tax, and total', async () => {
      mocks.cartFindMany.mockResolvedValue([
        makeCartItem({ id: 'ci-1', productId: 'prod-1', variantId: 'var-1', quantity: 2, shopId: 'shop-1', shopName: 'Urban Streetwear', title: 'Heavyweight Tee', basePrice: '20.00', priceAdjustment: '5.00', inventoryQuantity: 8 }),
        makeCartItem({ id: 'ci-2', productId: 'prod-2', variantId: 'var-2', quantity: 1, shopId: 'shop-2', shopName: 'Studio Gear', title: 'Canvas Tote', basePrice: '15.00', inventoryQuantity: 5 }),
      ]);

      const result = await service.preview('buyer-1', { courier: CheckoutCourier.EXPRESS, paymentMethod: PaymentMethod.VA });

      expect(result.shopCount).toBe(2);
      expect(result.itemCount).toBe(3);
      expect(result.shops[0]).toMatchObject({ shopId: 'shop-1', subtotal: 50, shippingFee: 12, platformFee: 1.5, taxAmount: 5, totalAmount: 68.5, netSellerPayout: 62 });
      expect(result.shops[1]).toMatchObject({ shopId: 'shop-2', subtotal: 15, shippingFee: 12, platformFee: 1.5, taxAmount: 1.5, totalAmount: 30, netSellerPayout: 27 });
      expect(result.summary).toEqual({ subtotal: 65, shippingFee: 24, platformFee: 3, taxAmount: 6.5, totalAmount: 98.5 });
    });

    it('calculates preview from explicit item list and merges duplicate variant rows', async () => {
      mocks.productFindMany.mockResolvedValue([
        {
          id: '11111111-1111-4111-8111-111111111111',
          shopId: 'shop-1',
          title: 'Denim Jacket',
          status: ProductStatus.active,
          basePrice: '40.00',
          shop: { id: 'shop-1', shopName: 'Denim Lab', slug: 'denim-lab' },
          images: [{ imageUrl: 'https://example.com/jacket.jpg' }],
          variants: [{ id: '22222222-2222-4222-8222-222222222222', variantName: 'Indigo / M', priceAdjustment: '0.00', inventoryQuantity: 5, isActive: true }],
        },
      ]);

      const result = await service.preview('buyer-1', {
        courier: CheckoutCourier.STANDARD,
        items: [
          { productId: '11111111-1111-4111-8111-111111111111', variantId: '22222222-2222-4222-8222-222222222222', quantity: 1 },
          { productId: '11111111-1111-4111-8111-111111111111', variantId: '22222222-2222-4222-8222-222222222222', quantity: 2 },
        ],
      });

      expect(result.itemCount).toBe(3);
      expect(result.summary).toEqual({ subtotal: 120, shippingFee: 5, platformFee: 1.5, taxAmount: 12, totalAmount: 138.5 });
    });

    it('throws BadRequestException when cart is empty', async () => {
      mocks.cartFindMany.mockResolvedValue([]);
      await expect(service.preview('buyer-1', {})).rejects.toThrow(BadRequestException);
    });

    it('throws ForbiddenException when a merchant attempts to preview checkout of their own product', async () => {
      mocks.productFindMany.mockResolvedValue([
        {
          id: '11111111-1111-4111-8111-111111111111',
          shopId: 'shop-1',
          title: 'Own Jacket',
          status: ProductStatus.active,
          basePrice: '40.00',
          shop: { id: 'shop-1', ownerId: 'merchant-1', shopName: 'Own Lab', slug: 'own-lab' },
          images: [{ imageUrl: 'https://example.com/jacket.jpg' }],
          variants: [],
        },
      ]);

      await expect(
        service.preview('merchant-1', {
          courier: CheckoutCourier.STANDARD,
          items: [{ productId: '11111111-1111-4111-8111-111111111111', quantity: 1 }],
        }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('checkout', () => {
    const validDto: CreateCheckoutDto = {
      shippingAddress: { name: 'John Doe', phone: '+62 812-3456-7890', full: 'Jl. Sudirman No. 45, Jakarta Selatan' },
      paymentMethod: PaymentMethod.VA,
      courier: CheckoutCourier.STANDARD,
    };

    it('splits multi-shop cart into separate Orders, decrements inventory, creates EscrowTransactions, and clears cart_items in one transaction', async () => {
      mocks.cartFindMany.mockResolvedValue([
        makeCartItem({ id: 'ci-1', productId: 'prod-1', variantId: 'var-1', quantity: 2, shopId: 'shop-1', shopName: 'Alpha Shop', title: 'Alpha Hoodie', basePrice: '30.00', variantName: 'Charcoal / L', priceAdjustment: '2.50', inventoryQuantity: 5 }),
        makeCartItem({ id: 'ci-2', productId: 'prod-2', variantId: 'var-2', quantity: 1, shopId: 'shop-2', shopName: 'Beta Goods', title: 'Beta Cap', basePrice: '18.00', variantName: 'Navy', inventoryQuantity: 4 }),
      ]);
      mocks.variantUpdateMany.mockResolvedValue({ count: 1 });
      mocks.orderCreate
        .mockResolvedValueOnce(makeOrder({ id: 'order-1', orderNumber: 'SOC-2026-1001', shopId: 'shop-1', totalAmount: '78.00', escrowTransaction: null }))
        .mockResolvedValueOnce(makeOrder({ id: 'order-2', orderNumber: 'SOC-2026-1002', shopId: 'shop-2', totalAmount: '26.30', escrowTransaction: null }));
      mocks.escrowCreate
        .mockResolvedValueOnce({ id: 'esc-1', orderId: 'order-1', paymentProcessorRef: 'esc_va_1', paymentStatus: PaymentStatus.initiated, grossAmount: '78.00', netSellerPayout: '70.00' })
        .mockResolvedValueOnce({ id: 'esc-2', orderId: 'order-2', paymentProcessorRef: 'esc_va_2', paymentStatus: PaymentStatus.initiated, grossAmount: '26.30', netSellerPayout: '23.00' });
      mocks.cartDeleteMany.mockResolvedValue({ count: 2 });

      const result = await service.checkout('buyer-1', validDto);

      expect(mocks.transaction).toHaveBeenCalledTimes(1);
      expect(mocks.variantUpdateMany).toHaveBeenNthCalledWith(1, { where: { id: 'var-1', inventoryQuantity: { gte: 2 } }, data: { inventoryQuantity: { decrement: 2 } } });
      expect(mocks.variantUpdateMany).toHaveBeenNthCalledWith(2, { where: { id: 'var-2', inventoryQuantity: { gte: 1 } }, data: { inventoryQuantity: { decrement: 1 } } });

      expect(mocks.orderCreate).toHaveBeenCalledTimes(2);
      const firstOrder = mocks.orderCreate.mock.calls[0][0].data;
      const secondOrder = mocks.orderCreate.mock.calls[1][0].data;
      expect(firstOrder.shopId).toBe('shop-1');
      expect(secondOrder.shopId).toBe('shop-2');
      expect(firstOrder.orderNumber).toMatch(/^SOC-\d{4}-[A-Z0-9]{4,}$/);
      expect(firstOrder.orderNumber).not.toBe(secondOrder.orderNumber);
      expect(firstOrder.items.create).toEqual([{ productId: 'prod-1', variantId: 'var-1', itemTitle: 'Alpha Hoodie', variantTitle: 'Charcoal / L', unitPrice: 32.5, quantity: 2, totalPrice: 65 }]);

      expect(mocks.escrowCreate).toHaveBeenNthCalledWith(1, expect.objectContaining({ data: expect.objectContaining({ orderId: 'order-1', paymentStatus: PaymentStatus.initiated, grossAmount: 78, netSellerPayout: 70 }) }));
      expect(mocks.escrowCreate).toHaveBeenNthCalledWith(2, expect.objectContaining({ data: expect.objectContaining({ orderId: 'order-2', paymentStatus: PaymentStatus.initiated, grossAmount: 26.3, netSellerPayout: 23 }) }));
      expect(mocks.cartDeleteMany).toHaveBeenCalledWith({ where: { userId: 'buyer-1', id: { in: ['ci-1', 'ci-2'] } } });
      expect(result.orderCount).toBe(2);
      expect(result.totalAmount).toBe(104.3);
    });

    it('throws BadRequestException and aborts writes when stock is insufficient', async () => {
      mocks.cartFindMany.mockResolvedValue([
        makeCartItem({ id: 'ci-1', productId: 'prod-1', variantId: 'var-1', quantity: 1, shopId: 'shop-1', shopName: 'Alpha', title: 'Hoodie', basePrice: '30.00', inventoryQuantity: 5 }),
        makeCartItem({ id: 'ci-2', productId: 'prod-2', variantId: 'var-2', quantity: 5, shopId: 'shop-2', shopName: 'Beta', title: 'Cap', basePrice: '18.00', inventoryQuantity: 2 }),
      ]);

      await expect(service.checkout('buyer-1', validDto)).rejects.toThrow(BadRequestException);
      expect(mocks.variantUpdateMany).not.toHaveBeenCalled();
      expect(mocks.orderCreate).not.toHaveBeenCalled();
      expect(mocks.escrowCreate).not.toHaveBeenCalled();
      expect(mocks.cartDeleteMany).not.toHaveBeenCalled();
    });

    it('throws BadRequestException and rolls back transaction when concurrent atomic decrement fails', async () => {
      mocks.cartFindMany.mockResolvedValue([
        makeCartItem({ id: 'ci-1', productId: 'prod-1', variantId: 'var-1', quantity: 1, shopId: 'shop-1', shopName: 'Alpha', title: 'Hoodie', basePrice: '30.00', inventoryQuantity: 5 }),
        makeCartItem({ id: 'ci-2', productId: 'prod-2', variantId: 'var-2', quantity: 2, shopId: 'shop-2', shopName: 'Beta', title: 'Cap', basePrice: '18.00', inventoryQuantity: 2 }),
      ]);
      mocks.variantUpdateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });

      await expect(service.checkout('buyer-1', validDto)).rejects.toThrow(BadRequestException);
      expect(mocks.orderCreate).not.toHaveBeenCalled();
      expect(mocks.escrowCreate).not.toHaveBeenCalled();
      expect(mocks.cartDeleteMany).not.toHaveBeenCalled();
    });
  });

  describe('payOrder', () => {
    it('marks order as paid, escrow as in_escrow, sets payoutReleaseDue, and returns updated state', async () => {
      const pending = makeOrder();
      const due = new Date('2026-12-16T10:00:00Z');
      mocks.orderFindUnique.mockResolvedValue(pending);
      mocks.orderUpdateMany.mockResolvedValue({ count: 1 });
      mocks.orderFindUniqueOrThrow.mockResolvedValue(
        makeOrder({ status: OrderStatus.paid, escrowTransaction: { ...pending.escrowTransaction, paymentStatus: PaymentStatus.in_escrow, payoutReleaseDue: due } }),
      );

      const result = await service.payOrder('buyer-1', pending.id, { paymentMethod: PaymentMethod.VA });

      expect(mocks.orderUpdateMany).toHaveBeenCalledWith({ where: { id: pending.id, status: OrderStatus.pending_payment }, data: { status: OrderStatus.paid } });
      expect(mocks.escrowUpdate).toHaveBeenCalledWith({ where: { orderId: pending.id }, data: { paymentStatus: PaymentStatus.in_escrow, payoutReleaseDue: expect.any(Date) } });
      expect(result.status).toBe(OrderStatus.paid);
      expect(result.escrowStatus).toBe(PaymentStatus.in_escrow);
      expect(result.escrowTransaction?.payoutReleaseDue).toBeInstanceOf(Date);
    });

    it('throws NotFoundException when order does not exist', async () => {
      mocks.orderFindUnique.mockResolvedValue(null);
      await expect(service.payOrder('buyer-1', 'SOC-2026-NONE', {})).rejects.toThrow(NotFoundException);
    });

    it('throws ForbiddenException when another user attempts to pay', async () => {
      mocks.orderFindUnique.mockResolvedValue(makeOrder());
      await expect(service.payOrder('other-user', '11111111-1111-4111-8111-111111111111', {})).rejects.toThrow(ForbiddenException);
    });

    it('throws BadRequestException when order is already paid', async () => {
      mocks.orderFindUnique.mockResolvedValue(makeOrder({ status: OrderStatus.paid }));
      await expect(service.payOrder('buyer-1', '11111111-1111-4111-8111-111111111111', {})).rejects.toThrow(BadRequestException);
    });

    it('throws ConflictException when order status changes concurrently', async () => {
      mocks.orderFindUnique.mockResolvedValue(makeOrder());
      mocks.orderUpdateMany.mockResolvedValue({ count: 0 });
      await expect(service.payOrder('buyer-1', '11111111-1111-4111-8111-111111111111', {})).rejects.toThrow(ConflictException);
    });
  });

  describe('DTO validation', () => {
    const validationPipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });

    it('rejects missing shippingAddress fields and invalid paymentMethod', async () => {
      await expect(
        validationPipe.transform({ shippingAddress: { name: '', phone: '123' }, paymentMethod: 'crypto' }, { type: 'body', metatype: CreateCheckoutDto }),
      ).rejects.toThrow(BadRequestException);
    });

    it('accepts valid CreateCheckoutDto payload', async () => {
      const dto = await validationPipe.transform(
        { shippingAddress: { name: '  John Doe  ', phone: '+62 812-3456-7890', full: 'Jl. Sudirman No. 45, Jakarta' }, paymentMethod: 'va', courier: 'express' },
        { type: 'body', metatype: CreateCheckoutDto },
      );
      expect(dto.shippingAddress.name).toBe('John Doe');
      expect(dto.paymentMethod).toBe(PaymentMethod.VA);
      expect(dto.courier).toBe(CheckoutCourier.EXPRESS);
    });
  });
});
