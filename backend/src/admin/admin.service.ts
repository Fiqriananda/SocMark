import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { OrderStatus, PaymentStatus } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ListAdminUsersDto } from './dto/list-admin-users.dto.js';
import { ListKycDto } from './dto/list-kyc.dto.js';
import { ResolveDisputeDto } from './dto/resolve-dispute.dto.js';
import { ReviewKycDto } from './dto/review-kyc.dto.js';
import { UpdateUserRolesDto } from './dto/update-user-roles.dto.js';
import { UpdateUserStatusDto } from './dto/update-user-status.dto.js';

const DAY_LABELS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

function toLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function buildLast7DayBuckets(): Array<{ date: string; label: string }> {
  const now = new Date();
  const buckets: Array<{ date: string; label: string }> = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    buckets.push({
      date: toLocalDateKey(d),
      label: `${DAY_LABELS[d.getDay()]} ${d.getDate()}`,
    });
  }
  return buckets;
}

const SAFE_USER_SELECT = {
  id: true,
  username: true,
  email: true,
  displayName: true,
  bio: true,
  avatarUrl: true,
  coverPhotoUrl: true,
  role: true,
  status: true,
  isVerified: true,
  createdAt: true,
  updatedAt: true,
  userRoles: {
    select: {
      id: true,
      roleId: true,
      status: true,
      grantedAt: true,
      role: {
        select: {
          id: true,
          name: true,
        },
      },
    },
    orderBy: { grantedAt: 'asc' as const },
  },
  shop: {
    select: {
      id: true,
      shopName: true,
      slug: true,
    },
  },
};

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  async listUsers(query: ListAdminUsersDto) {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 20));
    const search = query.search?.trim();
    const roleFilter = query.role?.trim().toUpperCase();

    const where: Record<string, unknown> = {};

    if (query.status) {
      where.status = query.status;
    }

    if (search) {
      where.OR = [
        { username: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { displayName: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (roleFilter) {
      where.userRoles = {
        some: {
          roleId: roleFilter,
          status: 'ACTIVE',
        },
      };
    }

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: SAFE_USER_SELECT,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.user.count({ where }),
    ]);

    return {
      data: users,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async updateUserStatus(userId: string, dto: UpdateUserStatusDto) {
    const existing = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });

    if (!existing) {
      throw new NotFoundException('User tidak ditemukan');
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { status: dto.status },
      select: SAFE_USER_SELECT,
    });

    return {
      message: 'Status user berhasil diperbarui',
      user: updated,
    };
  }

  async updateUserRoles(userId: string, dto: UpdateUserRolesDto) {
    const grantRoles = (dto.grant ?? [])
      .map((role) => role.trim().toUpperCase())
      .filter(Boolean);
    const revokeRoles = (dto.revoke ?? [])
      .map((role) => role.trim().toUpperCase())
      .filter(Boolean);

    if (grantRoles.length === 0 && revokeRoles.length === 0) {
      throw new BadRequestException('Minimal satu role untuk grant atau revoke harus diisi');
    }

    const overlap = grantRoles.filter((role) => revokeRoles.includes(role));
    if (overlap.length > 0) {
      throw new BadRequestException(
        `Role tidak boleh berada di grant dan revoke sekaligus: ${overlap.join(', ')}`,
      );
    }

    const existingUser = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });

    if (!existingUser) {
      throw new NotFoundException('User tidak ditemukan');
    }

    if (grantRoles.length > 0) {
      const validRoles = await this.prisma.role.findMany({
        where: { id: { in: grantRoles } },
        select: { id: true },
      });
      const validRoleIds = new Set(validRoles.map((role) => role.id));
      const invalidRoles = grantRoles.filter((role) => !validRoleIds.has(role));

      if (invalidRoles.length > 0) {
        throw new BadRequestException(`Role tidak valid: ${invalidRoles.join(', ')}`);
      }
    }

    const updatedUser = await this.prisma.$transaction(async (tx) => {
      for (const roleId of grantRoles) {
        await tx.userRole.upsert({
          where: {
            userId_roleId: { userId, roleId },
          },
          update: { status: 'ACTIVE' },
          create: {
            userId,
            roleId,
            status: 'ACTIVE',
          },
        });
      }

      if (revokeRoles.length > 0) {
        await tx.userRole.updateMany({
          where: {
            userId,
            roleId: { in: revokeRoles },
          },
          data: { status: 'REVOKED' },
        });
      }

      return tx.user.findUnique({
        where: { id: userId },
        select: SAFE_USER_SELECT,
      });
    });

    return {
      message: 'Role user berhasil diperbarui',
      user: updatedUser,
    };
  }

  async listKyc(query: ListKycDto) {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 20));
    const where = query.status ? { status: query.status } : {};

    const [applications, total] = await Promise.all([
      this.prisma.merchantKyc.findMany({
        where,
        select: {
          id: true,
          userId: true,
          storeName: true,
          storeSlug: true,
          bankAccount: true,
          warehouseAddress: true,
          documents: true,
          status: true,
          rejectionReason: true,
          reviewedBy: true,
          createdAt: true,
          updatedAt: true,
          user: {
            select: {
              id: true,
              username: true,
              email: true,
              displayName: true,
              avatarUrl: true,
              status: true,
            },
          },
          reviewer: {
            select: {
              id: true,
              username: true,
              displayName: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.merchantKyc.count({ where }),
    ]);

    return {
      data: applications.map((item) => {
        const bank = (item.bankAccount ?? {}) as Record<string, unknown>;
        return {
          ...item,
          bankAccount: {
            bankName: bank.bankName ?? null,
            holderName: bank.holderName ?? null,
          },
        };
      }),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async reviewKyc(kycId: string, adminId: string, dto: ReviewKycDto) {
    if (dto.decision === 'REJECTED' && !dto.rejectionReason?.trim()) {
      throw new BadRequestException('Alasan penolakan (rejectionReason) wajib diisi saat menolak KYC');
    }

    const kyc = await this.prisma.merchantKyc.findUnique({
      where: { id: kycId },
    });

    if (!kyc) {
      throw new NotFoundException('Pengajuan Merchant KYC tidak ditemukan');
    }

    if (kyc.status !== 'PENDING') {
      throw new ConflictException(`Pengajuan KYC sudah ditinjau dengan status ${kyc.status}`);
    }

    if (dto.decision === 'APPROVED') {
      const result = await this.prisma.$transaction(async (tx) => {
        const updated = await tx.merchantKyc.updateMany({
          where: { id: kycId, status: 'PENDING' },
          data: {
            status: 'APPROVED',
            reviewedBy: adminId,
            rejectionReason: null,
          },
        });

        if (updated.count === 0) {
          throw new ConflictException('Pengajuan KYC sudah ditinjau oleh admin lain');
        }

        const updatedKyc = await tx.merchantKyc.findUnique({
          where: { id: kycId },
        });

        const userRole = await tx.userRole.upsert({
          where: {
            userId_roleId: {
              userId: kyc.userId,
              roleId: 'MERCHANT',
            },
          },
          update: {
            status: 'ACTIVE',
            metadata: {
              kycId: kyc.id,
              storeName: kyc.storeName,
            },
          },
          create: {
            userId: kyc.userId,
            roleId: 'MERCHANT',
            status: 'ACTIVE',
            metadata: {
              kycId: kyc.id,
              storeName: kyc.storeName,
            },
          },
        });

        const shop = await tx.shop.upsert({
          where: { ownerId: kyc.userId },
          update: {
            shopName: kyc.storeName,
            slug: kyc.storeSlug,
          },
          create: {
            ownerId: kyc.userId,
            shopName: kyc.storeName,
            slug: kyc.storeSlug,
          },
        });

        return { kyc: updatedKyc ?? { ...kyc, status: 'APPROVED', reviewedBy: adminId, rejectionReason: null }, userRole, shop };
      });

      return {
        message: 'Merchant KYC disetujui. Role MERCHANT dan toko telah diaktifkan.',
        kyc: {
          id: result.kyc.id,
          userId: result.kyc.userId,
          storeName: result.kyc.storeName,
          storeSlug: result.kyc.storeSlug,
          status: result.kyc.status,
          reviewedBy: result.kyc.reviewedBy,
          rejectionReason: result.kyc.rejectionReason,
          updatedAt: result.kyc.updatedAt,
        },
        shop: result.shop,
      };
    }

    const rejectionReason = dto.rejectionReason!.trim();

    const updatedKyc = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.merchantKyc.updateMany({
        where: { id: kycId, status: 'PENDING' },
        data: {
          status: 'REJECTED',
          reviewedBy: adminId,
          rejectionReason,
        },
      });

      if (updated.count === 0) {
        throw new ConflictException('Pengajuan KYC sudah ditinjau oleh admin lain');
      }

      await tx.userRole.updateMany({
        where: {
          userId: kyc.userId,
          roleId: 'MERCHANT',
        },
        data: {
          status: 'REJECTED',
        },
      });

      const kycRecord = await tx.merchantKyc.findUnique({
        where: { id: kycId },
      });

      return kycRecord ?? { ...kyc, status: 'REJECTED', reviewedBy: adminId, rejectionReason };
    });

    return {
      message: 'Merchant KYC ditolak.',
      kyc: {
        id: updatedKyc.id,
        userId: updatedKyc.userId,
        storeName: updatedKyc.storeName,
        storeSlug: updatedKyc.storeSlug,
        status: updatedKyc.status,
        reviewedBy: updatedKyc.reviewedBy,
        rejectionReason: updatedKyc.rejectionReason,
        updatedAt: updatedKyc.updatedAt,
      },
    };
  }

  async resolveDispute(orderId: string, dto: ResolveDisputeDto) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { escrowTransaction: true },
    });

    if (!order) {
      throw new NotFoundException('Order tidak ditemukan');
    }

    if (order.status !== OrderStatus.disputed) {
      throw new BadRequestException(
        `Order tidak dalam status disputed (status saat ini: ${order.status})`,
      );
    }

    const isRefund = dto.resolution === 'REFUND_BUYER';
    const nextOrderStatus = isRefund ? OrderStatus.cancelled : OrderStatus.completed;
    const nextPaymentStatus = isRefund
      ? PaymentStatus.refunded
      : PaymentStatus.released_to_seller;

    const result = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.order.updateMany({
        where: { id: orderId, status: OrderStatus.disputed },
        data: { status: nextOrderStatus },
      });

      if (updated.count === 0) {
        throw new ConflictException('Dispute order ini sudah diselesaikan oleh admin lain');
      }

      const updatedOrder =
        (await tx.order.findUnique({ where: { id: orderId } })) ?? {
          ...order,
          status: nextOrderStatus,
        };

      let updatedEscrow = order.escrowTransaction;
      if (order.escrowTransaction) {
        updatedEscrow = await tx.escrowTransaction.update({
          where: { orderId },
          data: {
            paymentStatus: nextPaymentStatus,
            ...(isRefund ? {} : { releasedAt: new Date() }),
          },
        });
      }

      return { order: updatedOrder, escrowTransaction: updatedEscrow };
    });

    return {
      message: isRefund
        ? 'Dispute diselesaikan dengan refund ke pembeli.'
        : 'Dispute diselesaikan dengan pelepasan dana escrow ke penjual.',
      resolution: dto.resolution,
      note: dto.note?.trim() || null,
      order: result.order,
      escrowTransaction: result.escrowTransaction,
    };
  }

  async getPlatformStats() {
    const [
      totalUsers,
      activeShops,
      orderGroups,
      escrowAggregate,
      pendingKycCount,
      openDisputes,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.shop.count(),
      this.prisma.order.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      this.prisma.escrowTransaction.aggregate({
        _sum: { grossAmount: true },
      }),
      this.prisma.merchantKyc.count({
        where: { status: 'PENDING' },
      }),
      this.prisma.order.count({
        where: { status: OrderStatus.disputed },
      }),
    ]);

    const ordersByStatus: Record<OrderStatus, number> = {
      pending_payment: 0,
      paid: 0,
      processing: 0,
      shipped: 0,
      delivered: 0,
      completed: 0,
      disputed: 0,
      cancelled: 0,
    };

    let totalOrders = 0;
    for (const group of orderGroups) {
      ordersByStatus[group.status] = group._count._all;
      totalOrders += group._count._all;
    }

    return {
      totalUsers,
      activeShops,
      totalOrders,
      ordersByStatus,
      totalEscrowVolume: Number(escrowAggregate._sum.grossAmount ?? 0),
      pendingKycCount,
      openDisputes,
    };
  }

  async getMasterOverview() {
    const baseStats = await this.getPlatformStats();
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setHours(0, 0, 0, 0);
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);

    const [
      totalProducts,
      activeProducts,
      totalCreators,
      heldEscrow,
      releasedEscrow,
      shopsRaw,
      recentOrdersRaw,
      disputedOrdersRaw,
      windowOrdersRaw,
    ] = await Promise.all([
      this.prisma.product.count(),
      this.prisma.product.count({ where: { status: 'active' } }),
      this.prisma.userRole.count({
        where: { roleId: 'CONTENT_CREATOR', status: 'ACTIVE' },
      }),
      this.prisma.escrowTransaction.aggregate({
        where: { paymentStatus: PaymentStatus.in_escrow },
        _sum: { grossAmount: true },
      }),
      this.prisma.escrowTransaction.aggregate({
        where: { paymentStatus: PaymentStatus.released_to_seller },
        _sum: { grossAmount: true },
      }),
      this.prisma.shop.findMany({
        orderBy: { createdAt: 'desc' },
        take: 30,
        include: {
          owner: {
            select: {
              id: true,
              username: true,
              displayName: true,
              email: true,
              status: true,
            },
          },
          _count: {
            select: {
              products: true,
              orders: true,
            },
          },
        },
      }),
      this.prisma.order.findMany({
        orderBy: { createdAt: 'desc' },
        take: 12,
        include: {
          buyer: {
            select: { id: true, username: true, displayName: true },
          },
          shop: {
            select: { id: true, shopName: true, slug: true },
          },
        },
      }),
      this.prisma.order.findMany({
        where: { status: OrderStatus.disputed },
        orderBy: { updatedAt: 'desc' },
        take: 20,
        include: {
          buyer: {
            select: { id: true, username: true, displayName: true },
          },
          shop: {
            select: { id: true, shopName: true, slug: true },
          },
        },
      }),
      this.prisma.order.findMany({
        where: { createdAt: { gte: sevenDaysAgo } },
        select: {
          status: true,
          totalAmount: true,
          createdAt: true,
        },
      }),
    ]);

    const buckets = buildLast7DayBuckets();
    const trendMap = new Map(
      buckets.map((b) => [b.date, { date: b.date, label: b.label, revenueCents: 0, orders: 0 }]),
    );

    for (const ord of windowOrdersRaw) {
      if (ord.status === OrderStatus.cancelled) continue;
      const key = toLocalDateKey(ord.createdAt);
      const bucket = trendMap.get(key);
      if (bucket) {
        bucket.revenueCents += Math.round(Number(ord.totalAmount ?? 0) * 100);
        bucket.orders += 1;
      }
    }

    const revenueTrend = buckets.map((b) => {
      const row = trendMap.get(b.date);
      return {
        date: b.date,
        label: b.label,
        revenue: (row?.revenueCents ?? 0) / 100,
        orders: row?.orders ?? 0,
      };
    });

    const shops = shopsRaw.map((shop) => ({
      id: shop.id,
      shopName: shop.shopName,
      slug: shop.slug,
      logoUrl: shop.logoUrl,
      ratingAvg: Number(shop.ratingAvg ?? 5),
      reviewCount: shop.reviewCount ?? 0,
      productsCount: shop._count.products,
      ordersCount: shop._count.orders,
      ownerName: shop.owner.displayName || shop.owner.username,
      ownerUsername: shop.owner.username,
      ownerEmail: shop.owner.email,
      ownerStatus: shop.owner.status,
      createdAt: shop.createdAt,
    }));

    const recentOrders = recentOrdersRaw.map((ord) => ({
      id: ord.id,
      orderNumber: ord.orderNumber,
      status: ord.status,
      totalAmount: Number(ord.totalAmount ?? 0),
      shopName: ord.shop.shopName,
      shopSlug: ord.shop.slug,
      buyerName: ord.buyer.displayName || ord.buyer.username,
      buyerUsername: ord.buyer.username,
      createdAt: ord.createdAt,
    }));

    const disputedOrders = disputedOrdersRaw.map((ord) => ({
      id: ord.id,
      orderNumber: ord.orderNumber,
      status: ord.status,
      totalAmount: Number(ord.totalAmount ?? 0),
      shopName: ord.shop.shopName,
      buyerName: ord.buyer.displayName || ord.buyer.username,
      buyerUsername: ord.buyer.username,
      createdAt: ord.createdAt,
    }));

    return {
      stats: {
        ...baseStats,
        totalProducts,
        activeProducts,
        totalCreators,
        heldEscrowVolume: Number(heldEscrow._sum.grossAmount ?? 0),
        releasedEscrowVolume: Number(releasedEscrow._sum.grossAmount ?? 0),
      },
      revenueTrend,
      shops,
      recentOrders,
      disputedOrders,
    };
  }
}
