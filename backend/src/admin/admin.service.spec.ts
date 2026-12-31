import 'reflect-metadata';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ROLES_KEY } from '../common/decorators/roles.decorator.js';
import { RbacGuard } from '../common/guards/rbac.guard.js';
import { AccountStatus, OrderStatus, PaymentStatus } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AdminController } from './admin.controller.js';
import { AdminService } from './admin.service.js';
import { ListAdminUsersDto } from './dto/list-admin-users.dto.js';
import { ListKycDto } from './dto/list-kyc.dto.js';

describe('AdminService', () => {
  let service: AdminService;
  let prisma: PrismaService;

  let userFindMany: ReturnType<typeof vi.fn>;
  let userCount: ReturnType<typeof vi.fn>;
  let userFindUnique: ReturnType<typeof vi.fn>;
  let userUpdate: ReturnType<typeof vi.fn>;
  let roleFindMany: ReturnType<typeof vi.fn>;
  let userRoleUpsert: ReturnType<typeof vi.fn>;
  let userRoleUpdateMany: ReturnType<typeof vi.fn>;
  let userRoleCount: ReturnType<typeof vi.fn>;
  let merchantKycFindMany: ReturnType<typeof vi.fn>;
  let merchantKycCount: ReturnType<typeof vi.fn>;
  let merchantKycFindUnique: ReturnType<typeof vi.fn>;
  let merchantKycUpdateMany: ReturnType<typeof vi.fn>;
  let shopCount: ReturnType<typeof vi.fn>;
  let shopUpsert: ReturnType<typeof vi.fn>;
  let shopFindMany: ReturnType<typeof vi.fn>;
  let productCount: ReturnType<typeof vi.fn>;
  let orderFindUnique: ReturnType<typeof vi.fn>;
  let orderFindMany: ReturnType<typeof vi.fn>;
  let orderUpdateMany: ReturnType<typeof vi.fn>;
  let orderGroupBy: ReturnType<typeof vi.fn>;
  let orderCount: ReturnType<typeof vi.fn>;
  let escrowUpdate: ReturnType<typeof vi.fn>;
  let escrowAggregate: ReturnType<typeof vi.fn>;
  let transactionMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    userFindMany = vi.fn();
    userCount = vi.fn();
    userFindUnique = vi.fn();
    userUpdate = vi.fn();
    roleFindMany = vi.fn();
    userRoleUpsert = vi.fn();
    userRoleUpdateMany = vi.fn();
    userRoleCount = vi.fn();
    merchantKycFindMany = vi.fn();
    merchantKycCount = vi.fn();
    merchantKycFindUnique = vi.fn();
    merchantKycUpdateMany = vi.fn();
    shopCount = vi.fn();
    shopUpsert = vi.fn();
    shopFindMany = vi.fn();
    productCount = vi.fn();
    orderFindUnique = vi.fn();
    orderFindMany = vi.fn();
    orderUpdateMany = vi.fn();
    orderGroupBy = vi.fn();
    orderCount = vi.fn();
    escrowUpdate = vi.fn();
    escrowAggregate = vi.fn();

    const txClient = {
      user: { findUnique: userFindUnique, update: userUpdate },
      userRole: { upsert: userRoleUpsert, updateMany: userRoleUpdateMany },
      merchantKyc: { updateMany: merchantKycUpdateMany, findUnique: merchantKycFindUnique },
      shop: { upsert: shopUpsert },
      order: { updateMany: orderUpdateMany, findUnique: orderFindUnique },
      escrowTransaction: { update: escrowUpdate },
    };

    transactionMock = vi.fn(async (callback: (tx: typeof txClient) => unknown) =>
      callback(txClient),
    );

    prisma = {
      user: {
        findMany: userFindMany,
        count: userCount,
        findUnique: userFindUnique,
        update: userUpdate,
      },
      role: { findMany: roleFindMany },
      userRole: { upsert: userRoleUpsert, updateMany: userRoleUpdateMany, count: userRoleCount },
      merchantKyc: {
        findMany: merchantKycFindMany,
        count: merchantKycCount,
        findUnique: merchantKycFindUnique,
        updateMany: merchantKycUpdateMany,
      },
      shop: { count: shopCount, upsert: shopUpsert, findMany: shopFindMany },
      product: { count: productCount },
      order: {
        findUnique: orderFindUnique,
        findMany: orderFindMany,
        updateMany: orderUpdateMany,
        groupBy: orderGroupBy,
        count: orderCount,
      },
      escrowTransaction: {
        update: escrowUpdate,
        aggregate: escrowAggregate,
      },
      $transaction: transactionMock,
    } as unknown as PrismaService;

    service = new AdminService(prisma);
  });

  it('protects AdminController strictly with RbacGuard and ADMIN role', () => {
    const roles = Reflect.getMetadata(ROLES_KEY, AdminController);
    const guards = Reflect.getMetadata(GUARDS_METADATA, AdminController);

    expect(roles).toEqual(['ADMIN']);
    expect(guards).toContain(RbacGuard);
  });

  describe('listUsers', () => {
    it('returns paginated users with filters and excludes sensitive fields', async () => {
      userFindMany.mockResolvedValue([
        { id: 'u-1', username: 'alice', email: 'alice@example.com', status: AccountStatus.active },
      ]);
      userCount.mockResolvedValue(1);

      const query = Object.assign(new ListAdminUsersDto(), {
        page: 2,
        limit: 10,
        search: 'alice',
        role: 'merchant',
        status: AccountStatus.active,
      });

      const result = await service.listUsers(query);

      expect(userFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            status: AccountStatus.active,
            OR: [
              { username: { contains: 'alice', mode: 'insensitive' } },
              { email: { contains: 'alice', mode: 'insensitive' } },
              { displayName: { contains: 'alice', mode: 'insensitive' } },
            ],
            userRoles: {
              some: {
                roleId: 'MERCHANT',
                status: 'ACTIVE',
              },
            },
          },
          skip: 10,
          take: 10,
        }),
      );

      const selectArg = userFindMany.mock.calls[0][0].select;
      expect(selectArg.passwordHash).toBeUndefined();
      expect(selectArg.resetToken).toBeUndefined();
      expect(selectArg.resetTokenExpires).toBeUndefined();

      expect(result).toEqual({
        data: [
          { id: 'u-1', username: 'alice', email: 'alice@example.com', status: AccountStatus.active },
        ],
        meta: { page: 2, limit: 10, total: 1, totalPages: 1 },
      });
    });
  });

  describe('updateUserStatus', () => {
    it('updates account status for an existing user', async () => {
      userFindUnique.mockResolvedValue({ id: 'u-1' });
      userUpdate.mockResolvedValue({ id: 'u-1', status: AccountStatus.suspended });

      const result = await service.updateUserStatus('u-1', { status: AccountStatus.suspended });

      expect(userUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'u-1' },
          data: { status: AccountStatus.suspended },
        }),
      );
      const selectArg = userUpdate.mock.calls[0][0].select;
      expect(selectArg.passwordHash).toBeUndefined();
      expect(selectArg.resetToken).toBeUndefined();
      expect(result.user).toEqual({ id: 'u-1', status: AccountStatus.suspended });
    });

    it('throws NotFoundException when user does not exist', async () => {
      userFindUnique.mockResolvedValue(null);

      await expect(
        service.updateUserStatus('missing-user', { status: AccountStatus.suspended }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('updateUserRoles', () => {
    it('grants and revokes roles inside a transaction', async () => {
      userFindUnique
        .mockResolvedValueOnce({ id: 'u-1' })
        .mockResolvedValueOnce({ id: 'u-1', userRoles: [{ roleId: 'ADMIN', status: 'ACTIVE' }] });
      roleFindMany.mockResolvedValue([{ id: 'ADMIN' }]);

      const result = await service.updateUserRoles('u-1', {
        grant: ['admin'],
        revoke: ['content_creator'],
      });

      expect(transactionMock).toHaveBeenCalledTimes(1);
      expect(userRoleUpsert).toHaveBeenCalledWith({
        where: { userId_roleId: { userId: 'u-1', roleId: 'ADMIN' } },
        update: { status: 'ACTIVE' },
        create: { userId: 'u-1', roleId: 'ADMIN', status: 'ACTIVE' },
      });
      expect(userRoleUpdateMany).toHaveBeenCalledWith({
        where: { userId: 'u-1', roleId: { in: ['CONTENT_CREATOR'] } },
        data: { status: 'REVOKED' },
      });
      expect(result.user).toEqual({
        id: 'u-1',
        userRoles: [{ roleId: 'ADMIN', status: 'ACTIVE' }],
      });
    });

    it('throws BadRequestException when grant and revoke are both empty', async () => {
      await expect(service.updateUserRoles('u-1', {})).rejects.toThrow(BadRequestException);
    });

    it('throws BadRequestException when an unknown role ID is granted', async () => {
      userFindUnique.mockResolvedValue({ id: 'u-1' });
      roleFindMany.mockResolvedValue([]);

      await expect(
        service.updateUserRoles('u-1', { grant: ['SUPER_FAKE_ROLE'] }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('listKyc', () => {
    it('lists KYC applications filtered by status and omits encrypted account numbers', async () => {
      merchantKycFindMany.mockResolvedValue([
        {
          id: 'kyc-1',
          userId: 'u-1',
          storeName: 'Soft Sounds',
          storeSlug: 'soft-sounds',
          bankAccount: {
            bankName: 'BCA',
            accountNumber: 'encrypted-secret',
            holderName: 'Alice',
          },
          status: 'PENDING',
        },
      ]);
      merchantKycCount.mockResolvedValue(1);

      const query = Object.assign(new ListKycDto(), { status: 'PENDING' as const });
      const result = await service.listKyc(query);

      expect(merchantKycFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { status: 'PENDING' },
        }),
      );
      expect(result.data[0].bankAccount).toEqual({
        bankName: 'BCA',
        holderName: 'Alice',
      });
      expect(result.meta.total).toBe(1);
    });
  });

  describe('reviewKyc', () => {
    it('approves KYC inside prisma.$transaction and activates MERCHANT role + provisions Shop', async () => {
      merchantKycFindUnique
        .mockResolvedValueOnce({
          id: 'kyc-1',
          userId: 'u-2',
          storeName: 'Sunday Supply',
          storeSlug: 'sunday-supply',
          status: 'PENDING',
        })
        .mockResolvedValueOnce({
          id: 'kyc-1',
          userId: 'u-2',
          storeName: 'Sunday Supply',
          storeSlug: 'sunday-supply',
          status: 'APPROVED',
          reviewedBy: 'admin-1',
          rejectionReason: null,
        });
      merchantKycUpdateMany.mockResolvedValue({ count: 1 });
      userRoleUpsert.mockResolvedValue({ userId: 'u-2', roleId: 'MERCHANT', status: 'ACTIVE' });
      shopUpsert.mockResolvedValue({
        id: 'shop-1',
        ownerId: 'u-2',
        shopName: 'Sunday Supply',
        slug: 'sunday-supply',
      });

      const result = await service.reviewKyc('kyc-1', 'admin-1', { decision: 'APPROVED' });

      expect(transactionMock).toHaveBeenCalledTimes(1);
      expect(merchantKycUpdateMany).toHaveBeenCalledWith({
        where: { id: 'kyc-1', status: 'PENDING' },
        data: { status: 'APPROVED', reviewedBy: 'admin-1', rejectionReason: null },
      });
      expect(userRoleUpsert).toHaveBeenCalledWith({
        where: { userId_roleId: { userId: 'u-2', roleId: 'MERCHANT' } },
        update: {
          status: 'ACTIVE',
          metadata: { kycId: 'kyc-1', storeName: 'Sunday Supply' },
        },
        create: {
          userId: 'u-2',
          roleId: 'MERCHANT',
          status: 'ACTIVE',
          metadata: { kycId: 'kyc-1', storeName: 'Sunday Supply' },
        },
      });
      expect(shopUpsert).toHaveBeenCalledWith({
        where: { ownerId: 'u-2' },
        update: { shopName: 'Sunday Supply', slug: 'sunday-supply' },
        create: { ownerId: 'u-2', shopName: 'Sunday Supply', slug: 'sunday-supply' },
      });
      expect(result.kyc.status).toBe('APPROVED');
      expect(result.shop).toMatchObject({ id: 'shop-1', slug: 'sunday-supply' });
    });

    it('rejects KYC with rejectionReason and marks MERCHANT role as REJECTED', async () => {
      merchantKycFindUnique
        .mockResolvedValueOnce({
          id: 'kyc-1',
          userId: 'u-2',
          storeName: 'Sunday Supply',
          storeSlug: 'sunday-supply',
          status: 'PENDING',
        })
        .mockResolvedValueOnce({
          id: 'kyc-1',
          userId: 'u-2',
          storeName: 'Sunday Supply',
          storeSlug: 'sunday-supply',
          status: 'REJECTED',
          reviewedBy: 'admin-1',
          rejectionReason: 'KTP tidak terbaca',
        });
      merchantKycUpdateMany.mockResolvedValue({ count: 1 });

      const result = await service.reviewKyc('kyc-1', 'admin-1', {
        decision: 'REJECTED',
        rejectionReason: '  KTP tidak terbaca  ',
      });

      expect(transactionMock).toHaveBeenCalledTimes(1);
      expect(merchantKycUpdateMany).toHaveBeenCalledWith({
        where: { id: 'kyc-1', status: 'PENDING' },
        data: {
          status: 'REJECTED',
          reviewedBy: 'admin-1',
          rejectionReason: 'KTP tidak terbaca',
        },
      });
      expect(userRoleUpdateMany).toHaveBeenCalledWith({
        where: { userId: 'u-2', roleId: 'MERCHANT' },
        data: { status: 'REJECTED' },
      });
      expect(result.kyc.rejectionReason).toBe('KTP tidak terbaca');
    });

    it('throws BadRequestException when rejecting without rejectionReason', async () => {
      await expect(
        service.reviewKyc('kyc-1', 'admin-1', { decision: 'REJECTED' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws ConflictException when KYC was already reviewed', async () => {
      merchantKycFindUnique.mockResolvedValue({ id: 'kyc-1', status: 'APPROVED' });

      await expect(
        service.reviewKyc('kyc-1', 'admin-1', { decision: 'APPROVED' }),
      ).rejects.toThrow(ConflictException);
    });

    it('throws ConflictException and skips role/shop upsert on concurrent KYC review race', async () => {
      merchantKycFindUnique.mockResolvedValue({
        id: 'kyc-1',
        userId: 'u-2',
        storeName: 'Sunday Supply',
        storeSlug: 'sunday-supply',
        status: 'PENDING',
      });
      merchantKycUpdateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.reviewKyc('kyc-1', 'admin-1', { decision: 'APPROVED' }),
      ).rejects.toThrow(ConflictException);

      expect(userRoleUpsert).not.toHaveBeenCalled();
      expect(shopUpsert).not.toHaveBeenCalled();
    });
  });

  describe('resolveDispute', () => {
    it('refunds buyer and cancels order for REFUND_BUYER', async () => {
      orderFindUnique
        .mockResolvedValueOnce({
          id: 'ord-1',
          status: OrderStatus.disputed,
          escrowTransaction: { id: 'esc-1', orderId: 'ord-1', paymentStatus: PaymentStatus.in_escrow },
        })
        .mockResolvedValueOnce({ id: 'ord-1', status: OrderStatus.cancelled });
      orderUpdateMany.mockResolvedValue({ count: 1 });
      escrowUpdate.mockResolvedValue({ id: 'esc-1', paymentStatus: PaymentStatus.refunded });

      const result = await service.resolveDispute('ord-1', {
        resolution: 'REFUND_BUYER',
        note: 'Damaged item',
      });

      expect(transactionMock).toHaveBeenCalledTimes(1);
      expect(orderUpdateMany).toHaveBeenCalledWith({
        where: { id: 'ord-1', status: OrderStatus.disputed },
        data: { status: OrderStatus.cancelled },
      });
      expect(escrowUpdate).toHaveBeenCalledWith({
        where: { orderId: 'ord-1' },
        data: { paymentStatus: PaymentStatus.refunded },
      });
      expect(result.order.status).toBe(OrderStatus.cancelled);
      expect(result.escrowTransaction?.paymentStatus).toBe(PaymentStatus.refunded);
    });

    it('releases escrow to seller and completes order for RELEASE_TO_SELLER', async () => {
      orderFindUnique
        .mockResolvedValueOnce({
          id: 'ord-2',
          status: OrderStatus.disputed,
          escrowTransaction: { id: 'esc-2', orderId: 'ord-2', paymentStatus: PaymentStatus.in_escrow },
        })
        .mockResolvedValueOnce({ id: 'ord-2', status: OrderStatus.completed });
      orderUpdateMany.mockResolvedValue({ count: 1 });
      escrowUpdate.mockResolvedValue({
        id: 'esc-2',
        paymentStatus: PaymentStatus.released_to_seller,
        releasedAt: new Date(),
      });

      const result = await service.resolveDispute('ord-2', {
        resolution: 'RELEASE_TO_SELLER',
      });

      expect(transactionMock).toHaveBeenCalledTimes(1);
      expect(orderUpdateMany).toHaveBeenCalledWith({
        where: { id: 'ord-2', status: OrderStatus.disputed },
        data: { status: OrderStatus.completed },
      });
      expect(escrowUpdate).toHaveBeenCalledWith({
        where: { orderId: 'ord-2' },
        data: {
          paymentStatus: PaymentStatus.released_to_seller,
          releasedAt: expect.any(Date),
        },
      });
      expect(result.order.status).toBe(OrderStatus.completed);
      expect(result.escrowTransaction?.paymentStatus).toBe(PaymentStatus.released_to_seller);
    });

    it('throws ConflictException and skips escrow update on concurrent dispute resolution race', async () => {
      orderFindUnique.mockResolvedValue({
        id: 'ord-race',
        status: OrderStatus.disputed,
        escrowTransaction: { id: 'esc-r', orderId: 'ord-race', paymentStatus: PaymentStatus.in_escrow },
      });
      orderUpdateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.resolveDispute('ord-race', { resolution: 'REFUND_BUYER' }),
      ).rejects.toThrow(ConflictException);

      expect(escrowUpdate).not.toHaveBeenCalled();
    });

    it('throws BadRequestException when order is not disputed', async () => {
      orderFindUnique.mockResolvedValue({ id: 'ord-3', status: OrderStatus.shipped });

      await expect(
        service.resolveDispute('ord-3', { resolution: 'REFUND_BUYER' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws NotFoundException when order does not exist', async () => {
      orderFindUnique.mockResolvedValue(null);

      await expect(
        service.resolveDispute('missing-ord', { resolution: 'REFUND_BUYER' }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('getPlatformStats', () => {
    it('aggregates platform counts, order statuses, and total escrow volume', async () => {
      userCount.mockResolvedValue(42);
      shopCount.mockResolvedValue(7);
      orderGroupBy.mockResolvedValue([
        { status: OrderStatus.paid, _count: { _all: 5 } },
        { status: OrderStatus.completed, _count: { _all: 12 } },
        { status: OrderStatus.disputed, _count: { _all: 2 } },
      ]);
      escrowAggregate.mockResolvedValue({ _sum: { grossAmount: '15400.50' } });
      merchantKycCount.mockResolvedValue(3);
      orderCount.mockResolvedValue(2);

      const stats = await service.getPlatformStats();

      expect(stats).toEqual({
        totalUsers: 42,
        activeShops: 7,
        totalOrders: 19,
        ordersByStatus: {
          pending_payment: 0,
          paid: 5,
          processing: 0,
          shipped: 0,
          delivered: 0,
          completed: 12,
          disputed: 2,
          cancelled: 0,
        },
        totalEscrowVolume: 15400.5,
        pendingKycCount: 3,
        openDisputes: 2,
      });
    });
  });

  describe('getMasterOverview', () => {
    it('returns platform summary, 7-day trend, shops, recent orders, and disputed orders', async () => {
      userCount.mockResolvedValue(20);
      shopCount.mockResolvedValue(2);
      orderGroupBy.mockResolvedValue([
        { status: OrderStatus.completed, _count: { _all: 4 } },
        { status: OrderStatus.disputed, _count: { _all: 1 } },
      ]);
      escrowAggregate
        .mockResolvedValueOnce({ _sum: { grossAmount: '500.00' } })
        .mockResolvedValueOnce({ _sum: { grossAmount: '120.00' } })
        .mockResolvedValueOnce({ _sum: { grossAmount: '380.00' } });
      merchantKycCount.mockResolvedValue(1);
      orderCount.mockResolvedValue(1);
      productCount.mockResolvedValueOnce(15).mockResolvedValueOnce(12);
      userRoleCount.mockResolvedValue(3);
      shopFindMany.mockResolvedValue([
        {
          id: 'shop-1',
          shopName: 'Sunday Supply',
          slug: 'sunday-supply',
          logoUrl: null,
          ratingAvg: 4.9,
          reviewCount: 18,
          createdAt: new Date(),
          owner: {
            id: 'u-1',
            username: 'merchant',
            displayName: 'Merchant User',
            email: 'merchant@socmark.id',
            status: AccountStatus.active,
          },
          _count: { products: 8, orders: 5 },
        },
      ]);
      orderFindMany
        .mockResolvedValueOnce([
          {
            id: 'ord-1',
            orderNumber: 'SOC-1001',
            status: OrderStatus.completed,
            totalAmount: '120.00',
            createdAt: new Date(),
            buyer: { id: 'u-2', username: 'buyer', displayName: 'Buyer One' },
            shop: { id: 'shop-1', shopName: 'Sunday Supply', slug: 'sunday-supply' },
          },
        ])
        .mockResolvedValueOnce([
          {
            id: 'ord-2',
            orderNumber: 'SOC-1002',
            status: OrderStatus.disputed,
            totalAmount: '85.00',
            createdAt: new Date(),
            buyer: { id: 'u-2', username: 'buyer', displayName: 'Buyer One' },
            shop: { id: 'shop-1', shopName: 'Sunday Supply', slug: 'sunday-supply' },
          },
        ])
        .mockResolvedValueOnce([
          {
            status: OrderStatus.completed,
            totalAmount: '120.00',
            createdAt: new Date(),
          },
        ]);

      const overview = await service.getMasterOverview();

      expect(overview.stats.totalProducts).toBe(15);
      expect(overview.stats.activeProducts).toBe(12);
      expect(overview.stats.totalCreators).toBe(3);
      expect(overview.stats.heldEscrowVolume).toBe(120);
      expect(overview.stats.releasedEscrowVolume).toBe(380);
      expect(overview.revenueTrend).toHaveLength(7);
      expect(overview.shops).toHaveLength(1);
      expect(overview.shops[0].shopName).toBe('Sunday Supply');
      expect(overview.disputedOrders).toHaveLength(1);
      expect(overview.disputedOrders[0].orderNumber).toBe('SOC-1002');
    });
  });
});
