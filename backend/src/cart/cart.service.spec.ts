import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service.js';
import { CartService } from './cart.service.js';

describe('CartService', () => {
  let service: CartService;
  let prisma: {
    product: { findUnique: any };
    cartItem: {
      findFirst: any;
      findUnique: any;
      update: any;
      create: any;
      delete: any;
      deleteMany: any;
      aggregate: any;
      findMany: any;
    };
    feedAttributionEvent: { create: any };
  };

  beforeEach(async () => {
    prisma = {
      product: {
        findUnique: vi.fn(),
      },
      cartItem: {
        findFirst: vi.fn(),
        findUnique: vi.fn(),
        update: vi.fn(),
        create: vi.fn(),
        delete: vi.fn(),
        deleteMany: vi.fn(),
        aggregate: vi.fn(),
        findMany: vi.fn(),
      },
      feedAttributionEvent: {
        create: vi.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CartService,
        {
          provide: PrismaService,
          useValue: prisma,
        },
      ],
    }).compile();

    service = module.get<CartService>(CartService);
  });

  describe('addItem', () => {
    it('should throw NotFoundException if product is not found', async () => {
      prisma.product.findUnique.mockResolvedValue(null);

      await expect(
        service.addItem('user-1', {
          productId: 'non-existent',
          quantity: 1,
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw BadRequestException if product is not active', async () => {
      prisma.product.findUnique.mockResolvedValue({
        id: 'prod-1',
        status: 'draft',
        variants: [],
      });

      await expect(
        service.addItem('user-1', {
          productId: 'prod-1',
          quantity: 1,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should add item, record attribution telemetry, and return updated badge count', async () => {
      prisma.product.findUnique.mockResolvedValue({
        id: 'prod-1',
        title: 'Kemeja Flanel',
        status: 'active',
        shop: { id: 'shop-1', shopName: 'Flannel Store' },
        variants: [{ id: 'var-1', variantName: 'Size M' }],
      });

      prisma.cartItem.findFirst.mockResolvedValue(null);
      prisma.cartItem.create.mockResolvedValue({
        id: 'cart-item-1',
        userId: 'user-1',
        productId: 'prod-1',
        variantId: 'var-1',
        quantity: 2,
        sourcePostId: 'post-99',
      });
      prisma.cartItem.aggregate.mockResolvedValue({
        _sum: { quantity: 2 },
      });

      const result = await service.addItem('user-1', {
        productId: 'prod-1',
        variantId: 'var-1',
        quantity: 2,
        sourcePostId: 'post-99',
      });

      expect(result.success).toBe(true);
      expect(result.cartItemCount).toBe(2);
      expect(result.item.productName).toBe('Kemeja Flanel');
      expect(prisma.feedAttributionEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: 'user-1',
            postId: 'post-99',
            productId: 'prod-1',
            eventType: 'QUICK_CART_ADD',
          }),
        }),
      );
    });

    it('should reject when combined cart quantity exceeds variant stock', async () => {
      prisma.product.findUnique.mockResolvedValue({
        id: 'prod-1',
        title: 'Kemeja Flanel',
        status: 'active',
        shop: { id: 'shop-1', shopName: 'Flannel Store' },
        variants: [{ id: 'var-1', variantName: 'Size M', inventoryQuantity: 3 }],
      });
      prisma.cartItem.findFirst.mockResolvedValue({
        id: 'cart-item-1',
        quantity: 2,
        sourcePostId: null,
      });

      await expect(
        service.addItem('user-1', {
          productId: 'prod-1',
          variantId: 'var-1',
          quantity: 2,
        }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.cartItem.update).not.toHaveBeenCalled();
    });

    it('should forbid a merchant from adding their own shop product to cart', async () => {
      prisma.product.findUnique.mockResolvedValue({
        id: 'prod-own',
        title: 'My Own Shirt',
        status: 'active',
        shop: { id: 'shop-1', ownerId: 'merchant-1', shopName: 'My Store' },
        variants: [],
      });

      await expect(
        service.addItem('merchant-1', {
          productId: 'prod-own',
          quantity: 1,
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.cartItem.create).not.toHaveBeenCalled();
    });
  });

  describe('getCart', () => {
    const buildItem = (overrides: any) => ({
      id: 'ci',
      userId: 'user-1',
      productId: 'prod',
      variantId: null,
      quantity: 1,
      sourcePostId: null,
      product: {
        title: 'Produk',
        status: 'active',
        basePrice: 100,
        shopId: 'shop-1',
        shop: { id: 'shop-1', shopName: 'Shop One' },
        images: [{ imageUrl: 'img.jpg' }],
      },
      variant: null,
      ...overrides,
    });

    it('should group items by shop with live prices and subtotals', async () => {
      prisma.cartItem.findMany.mockResolvedValue([
        buildItem({
          id: 'ci-1',
          quantity: 2,
          variantId: 'var-1',
          sourcePostId: 'post-1',
          variant: {
            variantName: 'M',
            priceAdjustment: 10.1,
            inventoryQuantity: 5,
            isActive: true,
          },
        }),
        buildItem({
          id: 'ci-2',
          productId: 'prod-2',
          quantity: 1,
          product: {
            title: 'Produk B',
            status: 'active',
            basePrice: 50.2,
            shopId: 'shop-2',
            shop: { id: 'shop-2', shopName: 'Shop Two' },
            images: [],
          },
        }),
        buildItem({ id: 'ci-3', productId: 'prod-3', quantity: 3 }),
      ]);

      const result = await service.getCart('user-1');

      expect(result.cartItemCount).toBe(6);
      expect(result.shops).toHaveLength(2);

      const [shopOne, shopTwo] = result.shops;
      expect(shopOne.shopId).toBe('shop-1');
      expect(shopOne.itemCount).toBe(5);
      // (100 + 10.1) * 2 + 100 * 3
      expect(shopOne.subtotal).toBe(520.2);
      expect(shopOne.items).toHaveLength(2);
      expect(shopOne.items[0]).toMatchObject({
        id: 'ci-1',
        unitPrice: 110.1,
        lineTotal: 220.2,
        inventoryQuantity: 5,
        isAvailable: true,
        sourcePostId: 'post-1',
      });
      expect(shopTwo.subtotal).toBe(50.2);
      expect(shopTwo.items[0]).toMatchObject({
        inventoryQuantity: null,
        thumbnail: '',
      });
      expect(result.subtotal).toBe(570.4);
    });

    it('should flag items that are inactive or exceed current stock', async () => {
      prisma.cartItem.findMany.mockResolvedValue([
        buildItem({
          id: 'ci-1',
          quantity: 4,
          variantId: 'var-1',
          variant: {
            variantName: 'M',
            priceAdjustment: 0,
            inventoryQuantity: 2,
            isActive: true,
          },
        }),
      ]);

      const result = await service.getCart('user-1');

      expect(result.shops[0].items[0]).toMatchObject({ isAvailable: false });
    });

    it('should return an empty cart', async () => {
      prisma.cartItem.findMany.mockResolvedValue([]);

      await expect(service.getCart('user-1')).resolves.toEqual({
        cartItemCount: 0,
        subtotal: 0,
        shops: [],
      });
    });
  });

  describe('updateItem', () => {
    const ownedItem = (overrides: any = {}) => ({
      id: 'ci-1',
      userId: 'user-1',
      productId: 'prod-1',
      variantId: 'var-1',
      quantity: 1,
      product: { status: 'active', basePrice: 100 },
      variant: { inventoryQuantity: 5, isActive: true, priceAdjustment: 5 },
      ...overrides,
    });

    it('should throw NotFoundException when the item does not exist', async () => {
      prisma.cartItem.findUnique.mockResolvedValue(null);

      await expect(
        service.updateItem('user-1', 'ci-x', { quantity: 2 }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw ForbiddenException when the item belongs to another user', async () => {
      prisma.cartItem.findUnique.mockResolvedValue(
        ownedItem({ userId: 'user-2' }),
      );

      await expect(
        service.updateItem('user-1', 'ci-1', { quantity: 2 }),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.cartItem.update).not.toHaveBeenCalled();
    });

    it('should reject quantity below 1', async () => {
      await expect(
        service.updateItem('user-1', 'ci-1', { quantity: 0 }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.cartItem.findUnique).not.toHaveBeenCalled();
    });

    it('should reject quantity above variant stock', async () => {
      prisma.cartItem.findUnique.mockResolvedValue(ownedItem());

      await expect(
        service.updateItem('user-1', 'ci-1', { quantity: 6 }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.cartItem.update).not.toHaveBeenCalled();
    });

    it('should reject updates for inactive products', async () => {
      prisma.cartItem.findUnique.mockResolvedValue(
        ownedItem({ product: { status: 'archived', basePrice: 100 } }),
      );

      await expect(
        service.updateItem('user-1', 'ci-1', { quantity: 2 }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should update quantity and return line total and badge counter', async () => {
      prisma.cartItem.findUnique.mockResolvedValue(ownedItem());
      prisma.cartItem.update.mockResolvedValue({
        id: 'ci-1',
        productId: 'prod-1',
        variantId: 'var-1',
        quantity: 3,
      });
      prisma.cartItem.aggregate.mockResolvedValue({ _sum: { quantity: 4 } });

      const result = await service.updateItem('user-1', 'ci-1', { quantity: 3 });

      expect(prisma.cartItem.update).toHaveBeenCalledWith({
        where: { id: 'ci-1' },
        data: { quantity: 3 },
      });
      expect(result.cartItemCount).toBe(4);
      expect(result.item).toMatchObject({
        quantity: 3,
        unitPrice: 105,
        lineTotal: 315,
        inventoryQuantity: 5,
      });
    });
  });

  describe('removeItem', () => {
    it('should throw ForbiddenException when the item belongs to another user', async () => {
      prisma.cartItem.findUnique.mockResolvedValue({
        id: 'ci-1',
        userId: 'user-2',
      });

      await expect(service.removeItem('user-1', 'ci-1')).rejects.toThrow(
        ForbiddenException,
      );
      expect(prisma.cartItem.delete).not.toHaveBeenCalled();
    });

    it('should throw NotFoundException when the item does not exist', async () => {
      prisma.cartItem.findUnique.mockResolvedValue(null);

      await expect(service.removeItem('user-1', 'ci-1')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should delete the item and return the new badge counter', async () => {
      prisma.cartItem.findUnique.mockResolvedValue({
        id: 'ci-1',
        userId: 'user-1',
      });
      prisma.cartItem.aggregate.mockResolvedValue({ _sum: { quantity: null } });

      const result = await service.removeItem('user-1', 'ci-1');

      expect(prisma.cartItem.delete).toHaveBeenCalledWith({
        where: { id: 'ci-1' },
      });
      expect(result).toEqual({ success: true, cartItemCount: 0 });
    });
  });

  describe('clearCart', () => {
    it('should delete only the current user items', async () => {
      prisma.cartItem.deleteMany.mockResolvedValue({ count: 3 });

      const result = await service.clearCart('user-1');

      expect(prisma.cartItem.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
      });
      expect(result).toEqual({
        success: true,
        removedCount: 3,
        cartItemCount: 0,
      });
    });
  });
});