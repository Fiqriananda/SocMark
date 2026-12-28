import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service.js';
import { EncryptionService } from '../common/crypto/encryption.service.js';
import { CreatorOnboardingDTO } from './dto/creator-onboarding.dto.js';
import { MerchantKycDTO } from './dto/merchant-kyc.dto.js';
import { UpdateShopDto } from './dto/update-shop.dto.js';

const CREATOR_COMMISSION_RATE = 0.05;
const SHORT_DAYS_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

function buildLast7DayBuckets() {
  const today = new Date();
  const buckets: Array<{ date: string; label: string }> = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const d = new Date(today);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - offset);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    buckets.push({
      date: `${yyyy}-${mm}-${dd}`,
      label: `${SHORT_DAYS_ID[d.getDay()]} ${dd}`,
    });
  }
  return buckets;
}

function toLocalDateKey(value: Date | string): string {
  const d = value instanceof Date ? value : new Date(value);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

@Injectable()
export class RbacService {
  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private encryptionService: EncryptionService,
  ) {}

  /**
   * Get all assigned roles for user and identify active role
   */
  async getUserRoles(userId: string, currentActiveRole?: string) {
    const userRoles = await this.prisma.userRole.findMany({
      where: { userId },
      include: {
        role: true,
      },
      orderBy: { grantedAt: 'asc' },
    });

    const activeRoles = userRoles.filter((ur) => ur.status === 'ACTIVE');
    const roleIds = activeRoles.map((ur) => ur.roleId);

    // Determine active role
    let activeRole = currentActiveRole;
    if (!activeRole || !roleIds.includes(activeRole)) {
      activeRole = roleIds.includes('REGULAR_USER') ? 'REGULAR_USER' : roleIds[0] || 'REGULAR_USER';
    }

    // If MERCHANT, check if shop exists
    let storeInfo: any = null;
    if (roleIds.includes('MERCHANT')) {
      storeInfo = await this.prisma.shop.findUnique({
        where: { ownerId: userId },
        select: { id: true, shopName: true, slug: true },
      });
    }

    return {
      activeRole,
      roles: userRoles.map((ur) => ({
        roleId: ur.roleId,
        name: ur.role?.name || ur.roleId,
        description: ur.role?.description || '',
        status: ur.status,
        metadata: ur.metadata,
      })),
      context: {
        store: storeInfo,
      },
    };
  }

  /**
   * Switch the active role context
   */
  async switchRole(userId: string, targetRole: string) {
    const roleUpper = targetRole.toUpperCase();

    // Verify user has this role with ACTIVE status
    const userRole = await this.prisma.userRole.findFirst({
      where: {
        userId,
        roleId: roleUpper,
        status: 'ACTIVE',
      },
    });

    if (!userRole) {
      throw new ForbiddenException('INSUFFICIENT_ROLE_PERMISSIONS');
    }

    // Fetch user basic info
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        userRoles: {
          where: { status: 'ACTIVE' },
          select: { roleId: true },
        },
      },
    });

    if (!user) throw new NotFoundException('User tidak ditemukan');

    const activeRoles = user.userRoles.map((ur) => ur.roleId);

    // Generate refreshed token with updated activeRole
    const payload = {
      sub: user.id,
      username: user.username,
      role: user.role,
      roles: activeRoles,
      activeRole: roleUpper,
    };

    const newAccessToken = this.jwtService.sign(payload);

    let context: any = {};
    if (roleUpper === 'MERCHANT') {
      const shop = await this.prisma.shop.findUnique({
        where: { ownerId: userId },
        select: { id: true, shopName: true, slug: true },
      });
      context = { storeId: shop?.id, storeName: shop?.shopName };
    }

    return {
      message: 'Role berhasil diganti',
      activeRole: roleUpper,
      accessToken: newAccessToken,
      context,
    };
  }

  /**
   * Submit Creator onboarding application
   */
  async onboardCreator(userId: string, dto: CreatorOnboardingDTO) {
    // 1. Create or update creator profile
    const profile = await this.prisma.creatorProfile.upsert({
      where: { userId },
      update: {
        contentNiche: dto.contentNiche,
        socialLinks: dto.socialLinks || {},
        portfolioUrl: dto.portfolioUrl || null,
        status: 'APPROVED',
      },
      create: {
        userId,
        contentNiche: dto.contentNiche,
        socialLinks: dto.socialLinks || {},
        portfolioUrl: dto.portfolioUrl || null,
        status: 'APPROVED',
      },
    });

    // 2. Grant or activate CONTENT_CREATOR role
    await this.prisma.userRole.upsert({
      where: {
        userId_roleId: {
          userId,
          roleId: 'CONTENT_CREATOR',
        },
      },
      update: {
        status: 'ACTIVE',
      },
      create: {
        userId,
        roleId: 'CONTENT_CREATOR',
        status: 'ACTIVE',
        metadata: {
          creatorProfileId: profile.id,
        },
      },
    });

    return {
      message: 'Onboarding Creator berhasil',
      profile,
      role: 'CONTENT_CREATOR',
      status: 'ACTIVE',
    };
  }

  /**
   * Submit Merchant KYC application
   */
  async submitMerchantKyc(userId: string, dto: MerchantKycDTO) {
    // Check if storeSlug is already taken in shops or merchant_kyc
    const existingKyc = await this.prisma.merchantKyc.findUnique({
      where: { storeSlug: dto.storeSlug },
    });
    if (existingKyc && existingKyc.userId !== userId) {
      throw new ConflictException('Slug toko sudah digunakan oleh toko lain');
    }

    const existingShop = await this.prisma.shop.findUnique({
      where: { slug: dto.storeSlug },
    });
    if (existingShop && existingShop.ownerId !== userId) {
      throw new ConflictException('Slug toko sudah digunakan');
    }

    // Encrypt sensitive PII
    const encryptedKtp = this.encryptionService.encrypt(dto.idCardNumber);
    const encryptedTaxId = dto.taxIdNumber ? this.encryptionService.encrypt(dto.taxIdNumber) : null;
    const encryptedBankAccount = {
      bankName: dto.bankAccount.bankName,
      accountNumber: this.encryptionService.encrypt(dto.bankAccount.accountNumber),
      holderName: dto.bankAccount.holderName,
    };

    // Save or update merchant_kyc application
    const kyc = await this.prisma.merchantKyc.create({
      data: {
        userId,
        storeName: dto.storeName,
        storeSlug: dto.storeSlug,
        idCardNumber: encryptedKtp,
        taxIdNumber: encryptedTaxId,
        bankAccount: encryptedBankAccount,
        warehouseAddress: dto.warehouseAddress as any,
        documents: dto.documents as any,
        status: 'PENDING',
      },
    });

    // Record PENDING_VERIFICATION user_role
    await this.prisma.userRole.upsert({
      where: {
        userId_roleId: {
          userId,
          roleId: 'MERCHANT',
        },
      },
      update: {
        status: 'PENDING_VERIFICATION',
        metadata: { kycId: kyc.id, storeName: dto.storeName },
      },
      create: {
        userId,
        roleId: 'MERCHANT',
        status: 'PENDING_VERIFICATION',
        metadata: { kycId: kyc.id, storeName: dto.storeName },
      },
    });

    return {
      message: 'Dokumen toko Anda berhasil dikirim dan sedang dalam peninjauan admin 1x24 jam.',
      kycId: kyc.id,
      status: 'PENDING',
    };
  }

  async updateMerchantShop(userId: string, dto: UpdateShopDto) {
    const shop = await this.prisma.shop.findUnique({ where: { ownerId: userId } });
    if (!shop) {
      throw new NotFoundException('Toko merchant tidak ditemukan');
    }

    const nextSlug = dto.slug?.trim().toLowerCase();
    if (nextSlug && nextSlug !== shop.slug) {
      const existing = await this.prisma.shop.findUnique({ where: { slug: nextSlug } });
      if (existing && existing.id !== shop.id) {
        throw new ConflictException('Slug toko sudah digunakan oleh toko lain');
      }
    }

    const updated = await this.prisma.shop.update({
      where: { id: shop.id },
      data: {
        ...(dto.shopName !== undefined ? { shopName: dto.shopName.trim() } : {}),
        ...(nextSlug ? { slug: nextSlug } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description?.trim() || null }
          : {}),
        ...(dto.logoUrl !== undefined
          ? { logoUrl: dto.logoUrl?.trim() || null }
          : {}),
        ...(dto.bannerUrl !== undefined
          ? { bannerUrl: dto.bannerUrl?.trim() || null }
          : {}),
      },
      select: {
        id: true,
        shopName: true,
        slug: true,
        description: true,
        logoUrl: true,
        bannerUrl: true,
        ratingAvg: true,
        reviewCount: true,
        createdAt: true,
      },
    });

    return {
      ...updated,
      ratingAvg: Number(updated.ratingAvg ?? 0),
      reviewCount: updated.reviewCount ?? 0,
    };
  }

  async getMerchantDashboard(userId: string) {
    const shop = await this.prisma.shop.findUnique({
      where: { ownerId: userId },
      select: {
        id: true,
        shopName: true,
        slug: true,
        description: true,
        logoUrl: true,
        bannerUrl: true,
        ratingAvg: true,
        reviewCount: true,
        createdAt: true,
      },
    });

    const categories = await this.prisma.category.findMany({
      orderBy: { name: 'asc' },
      select: { id: true, name: true, slug: true },
    });

    if (!shop) {
      return {
        shop: null,
        categories,
        stats: {
          totalRevenue: 0,
          escrowHeldAmount: 0,
          totalOrders: 0,
          pendingPaymentCount: 0,
          pendingShipmentCount: 0,
          shippedCount: 0,
          completedCount: 0,
          disputedCount: 0,
          cancelledCount: 0,
          totalProducts: 0,
          activeProducts: 0,
          draftProducts: 0,
          archivedProducts: 0,
          outOfStockProducts: 0,
          lowStockCount: 0,
          totalPosts: 0,
          totalPostLikes: 0,
          totalPostComments: 0,
          tagClicks: 0,
          quickCartAdds: 0,
          ordersByStatus: {},
        },
        recentOrders: [],
        revenueTrend: buildLast7DayBuckets().map((b) => ({
          date: b.date,
          label: b.label,
          revenue: 0,
          orders: 0,
        })),
        products: [],
        lowStockVariants: [],
        recentPosts: [],
        recentChats: [],
      };
    }

    const [
      allShopOrders,
      recentOrdersRaw,
      shopProductsRaw,
      merchantPostsRaw,
      conversationsRaw,
    ] = await Promise.all([
      this.prisma.order.findMany({
        where: { shopId: shop.id },
        select: {
          status: true,
          totalAmount: true,
          createdAt: true,
          escrowTransaction: {
            select: {
              paymentStatus: true,
              netSellerPayout: true,
            },
          },
        },
      }),
      this.prisma.order.findMany({
        where: { shopId: shop.id },
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: {
          buyer: {
            select: {
              id: true,
              username: true,
              displayName: true,
              avatarUrl: true,
            },
          },
          items: {
            include: {
              product: {
                select: {
                  id: true,
                  images: {
                    take: 1,
                    orderBy: { sortOrder: 'asc' },
                    select: { imageUrl: true },
                  },
                },
              },
            },
          },
          escrowTransaction: true,
        },
      }),
      this.prisma.product.findMany({
        where: { shopId: shop.id },
        orderBy: { createdAt: 'desc' },
        include: {
          category: { select: { id: true, name: true } },
          images: {
            orderBy: { sortOrder: 'asc' },
            select: { imageUrl: true },
          },
          variants: {
            where: { isActive: true },
            select: {
              id: true,
              sku: true,
              variantName: true,
              priceAdjustment: true,
              inventoryQuantity: true,
            },
          },
          orderItems: {
            select: { quantity: true },
          },
        },
      }),
      this.prisma.post.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 10,
        include: {
          productTags: {
            where: { isActive: true },
            select: { id: true },
          },
        },
      }),
      this.prisma.conversation.findMany({
        where: {
          OR: [{ participantOne: userId }, { participantTwo: userId }],
        },
        orderBy: { updatedAt: 'desc' },
        take: 6,
        include: {
          userOne: {
            select: { id: true, username: true, displayName: true, avatarUrl: true },
          },
          userTwo: {
            select: { id: true, username: true, displayName: true, avatarUrl: true },
          },
          product: {
            select: { id: true, title: true },
          },
          messages: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: {
              id: true,
              body: true,
              isOffer: true,
              offerAmount: true,
              offerStatus: true,
              createdAt: true,
            },
          },
        },
      }),
    ]);

    const productIds = shopProductsRaw.map((p) => p.id);
    const attributionCounts =
      productIds.length > 0
        ? await this.prisma.feedAttributionEvent.groupBy({
            by: ['eventType'],
            where: { productId: { in: productIds } },
            _count: { _all: true },
          })
        : [];

    const ordersByStatus: Record<string, number> = {};
    let totalRevenueCents = 0;
    let escrowHeldCents = 0;

    for (const order of allShopOrders) {
      ordersByStatus[order.status] = (ordersByStatus[order.status] ?? 0) + 1;
      const payout = Number(order.escrowTransaction?.netSellerPayout ?? order.totalAmount ?? 0);
      const payoutCents = Math.round(payout * 100);
      if (
        order.escrowTransaction?.paymentStatus === 'released_to_seller' ||
        order.status === 'completed'
      ) {
        totalRevenueCents += payoutCents;
      } else if (order.escrowTransaction?.paymentStatus === 'in_escrow') {
        escrowHeldCents += payoutCents;
      }
    }

    let activeProducts = 0;
    let draftProducts = 0;
    let archivedProducts = 0;
    let outOfStockProducts = 0;
    const lowStockVariants: Array<{
      variantId: string;
      productId: string;
      productTitle: string;
      variantName: string;
      sku: string | null;
      stock: number;
      thumbnail: string | null;
    }> = [];

    const products = shopProductsRaw.map((product) => {
      if (product.status === 'active') activeProducts += 1;
      else if (product.status === 'draft') draftProducts += 1;
      else if (product.status === 'archived') archivedProducts += 1;
      else if (product.status === 'out_of_stock') outOfStockProducts += 1;

      const totalStock =
        product.variants.length > 0
          ? product.variants.reduce((acc, v) => acc + v.inventoryQuantity, 0)
          : null;

      if (product.status === 'active' && totalStock !== null && totalStock <= 0) {
        outOfStockProducts += 1;
      }

      if (product.status === 'active') {
        for (const variant of product.variants) {
          if (variant.inventoryQuantity <= 5) {
            lowStockVariants.push({
              variantId: variant.id,
              productId: product.id,
              productTitle: product.title,
              variantName: variant.variantName,
              sku: variant.sku,
              stock: variant.inventoryQuantity,
              thumbnail: product.images[0]?.imageUrl ?? null,
            });
          }
        }
      }

      const soldUnits = product.orderItems.reduce((acc, item) => acc + item.quantity, 0);

      return {
        id: product.id,
        title: product.title,
        slug: product.slug,
        description: product.description,
        condition: product.condition,
        basePrice: Number(product.basePrice),
        currency: product.currency ?? 'USD',
        status: product.status,
        categoryId: product.category?.id ?? null,
        categoryName: product.category?.name ?? 'Uncategorized',
        thumbnail: product.images[0]?.imageUrl ?? null,
        images: product.images.map((img) => img.imageUrl),
        primarySku: product.variants[0]?.sku ?? null,
        variantCount: product.variants.length,
        totalStock,
        soldUnits,
        createdAt: product.createdAt,
      };
    });

    lowStockVariants.sort((a, b) => a.stock - b.stock);

    const recentOrders = recentOrdersRaw.map((order) => {
      const itemCount = order.items.reduce((acc, item) => acc + item.quantity, 0);
      const firstItem = order.items[0];
      return {
        id: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        buyerId: order.buyerId,
        buyerName: order.buyer.displayName || order.buyer.username,
        buyerUsername: order.buyer.username,
        totalAmount: Number(order.totalAmount),
        netSellerPayout: Number(order.escrowTransaction?.netSellerPayout ?? order.totalAmount),
        escrowStatus: order.escrowTransaction?.paymentStatus ?? null,
        shippingCarrier: order.shippingCarrier ?? null,
        trackingNumber: order.trackingNumber ?? null,
        itemCount,
        firstItemTitle: firstItem?.itemTitle ?? 'Order item',
        firstItemImage: firstItem?.product?.images?.[0]?.imageUrl ?? null,
        createdAt: order.createdAt,
      };
    });

    const totalPostLikes = merchantPostsRaw.reduce((acc, p) => acc + (p.likesCount ?? 0), 0);
    const totalPostComments = merchantPostsRaw.reduce((acc, p) => acc + (p.commentsCount ?? 0), 0);
    const tagClicks =
      attributionCounts.find((row) => row.eventType === 'TAG_CLICK')?._count._all ?? 0;
    const quickCartAdds =
      attributionCounts.find((row) => row.eventType === 'QUICK_CART_ADD')?._count._all ?? 0;

    const recentPosts = merchantPostsRaw.slice(0, 6).map((post) => ({
      id: post.id,
      caption: post.caption ?? '',
      mediaType: post.mediaType,
      thumbnailUrl: post.thumbnailUrl,
      likesCount: post.likesCount ?? 0,
      commentsCount: post.commentsCount ?? 0,
      taggedProductsCount: post.productTags.length,
      createdAt: post.createdAt,
    }));

    const recentChats = conversationsRaw.map((conv) => {
      const partner = conv.participantOne === userId ? conv.userTwo : conv.userOne;
      const lastMsg = conv.messages[0] ?? null;
      return {
        id: conv.id,
        partnerId: partner.id,
        partnerName: partner.displayName || partner.username,
        partnerUsername: partner.username,
        partnerAvatarUrl: partner.avatarUrl,
        productId: conv.product?.id ?? null,
        productTitle: conv.product?.title ?? null,
        lastMessage: lastMsg?.body ?? null,
        isOffer: Boolean(lastMsg?.isOffer),
        offerAmount: lastMsg?.offerAmount ? Number(lastMsg.offerAmount) : null,
        offerStatus: lastMsg?.offerStatus ?? null,
        updatedAt: lastMsg?.createdAt ?? conv.updatedAt,
      };
    });

    const trendBuckets = buildLast7DayBuckets();
    const trendMap = new Map(
      trendBuckets.map((b) => [b.date, { date: b.date, label: b.label, revenueCents: 0, orders: 0 }]),
    );
    for (const order of allShopOrders) {
      const key = toLocalDateKey(order.createdAt);
      const bucket = trendMap.get(key);
      if (bucket && order.status !== 'cancelled') {
        bucket.orders += 1;
        const payout = Number(order.escrowTransaction?.netSellerPayout ?? order.totalAmount ?? 0);
        bucket.revenueCents += Math.round(payout * 100);
      }
    }
    const revenueTrend = trendBuckets.map((b) => {
      const row = trendMap.get(b.date);
      return {
        date: b.date,
        label: b.label,
        revenue: (row?.revenueCents ?? 0) / 100,
        orders: row?.orders ?? 0,
      };
    });

    return {
      shop: {
        id: shop.id,
        shopName: shop.shopName,
        slug: shop.slug,
        description: shop.description,
        logoUrl: shop.logoUrl,
        bannerUrl: shop.bannerUrl,
        ratingAvg: Number(shop.ratingAvg ?? 0),
        reviewCount: shop.reviewCount ?? 0,
        createdAt: shop.createdAt,
      },
      categories,
      revenueTrend,
      stats: {
        totalRevenue: totalRevenueCents / 100,
        escrowHeldAmount: escrowHeldCents / 100,
        totalOrders: allShopOrders.length,
        pendingPaymentCount: ordersByStatus.pending_payment ?? 0,
        pendingShipmentCount: (ordersByStatus.paid ?? 0) + (ordersByStatus.processing ?? 0),
        shippedCount: (ordersByStatus.shipped ?? 0) + (ordersByStatus.delivered ?? 0),
        completedCount: ordersByStatus.completed ?? 0,
        disputedCount: ordersByStatus.disputed ?? 0,
        cancelledCount: ordersByStatus.cancelled ?? 0,
        totalProducts: products.length,
        activeProducts,
        draftProducts,
        archivedProducts,
        outOfStockProducts,
        lowStockCount: lowStockVariants.length,
        totalPosts: merchantPostsRaw.length,
        totalPostLikes,
        totalPostComments,
        tagClicks,
        quickCartAdds,
        ordersByStatus,
      },
      recentOrders,
      products: products.slice(0, 100),
      lowStockVariants: lowStockVariants.slice(0, 10),
      recentPosts,
      recentChats,
    };
  }

  async getCreatorDashboard(userId: string) {
    const [user, postsRaw, affiliateProductsRaw, conversationsRaw] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          username: true,
          displayName: true,
          avatarUrl: true,
          bio: true,
          isVerified: true,
          creatorProfile: {
            select: {
              id: true,
              contentNiche: true,
              socialLinks: true,
              portfolioUrl: true,
              status: true,
            },
          },
          _count: {
            select: {
              followers: true,
              following: true,
            },
          },
        },
      }),
      this.prisma.post.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 40,
        include: {
          productTags: {
            where: { isActive: true },
            include: {
              product: {
                select: {
                  id: true,
                  title: true,
                  basePrice: true,
                  status: true,
                  images: {
                    take: 1,
                    orderBy: { sortOrder: 'asc' },
                    select: { imageUrl: true },
                  },
                  shop: {
                    select: { shopName: true, slug: true },
                  },
                },
              },
            },
          },
        },
      }),
      this.prisma.product.findMany({
        where: { status: 'active' },
        orderBy: { createdAt: 'desc' },
        take: 24,
        include: {
          category: { select: { name: true } },
          images: {
            take: 1,
            orderBy: { sortOrder: 'asc' },
            select: { imageUrl: true },
          },
          shop: {
            select: { id: true, ownerId: true, shopName: true, slug: true },
          },
          variants: {
            where: { isActive: true },
            select: { inventoryQuantity: true },
          },
        },
      }),
      this.prisma.conversation.findMany({
        where: {
          OR: [{ participantOne: userId }, { participantTwo: userId }],
        },
        orderBy: { updatedAt: 'desc' },
        take: 6,
        include: {
          userOne: {
            select: { id: true, username: true, displayName: true, avatarUrl: true },
          },
          userTwo: {
            select: { id: true, username: true, displayName: true, avatarUrl: true },
          },
          product: { select: { id: true, title: true } },
          messages: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: {
              body: true,
              isOffer: true,
              offerAmount: true,
              createdAt: true,
            },
          },
        },
      }),
    ]);

    if (!user) {
      throw new NotFoundException('User tidak ditemukan');
    }

    const postIds = postsRaw.map((p) => p.id);
    const [attributionEvents, attributedCartItems] =
      postIds.length > 0
        ? await Promise.all([
            this.prisma.feedAttributionEvent.findMany({
              where: { postId: { in: postIds } },
              select: {
                postId: true,
                productId: true,
                eventType: true,
                createdAt: true,
              },
            }),
            this.prisma.cartItem.findMany({
              where: { sourcePostId: { in: postIds } },
              select: {
                productId: true,
                quantity: true,
                product: { select: { basePrice: true } },
              },
            }),
          ])
        : [[], []];

    const clicksByPost = new Map<string, number>();
    const cartsByPost = new Map<string, number>();
    const clicksByProduct = new Map<string, number>();
    const cartsByProduct = new Map<string, number>();

    const buckets = buildLast7DayBuckets();
    const dailyMap = new Map(
      buckets.map((b) => [b.date, { date: b.date, label: b.label, clicks: 0, cartAdds: 0, posts: 0 }]),
    );

    let totalClicks = 0;
    let totalQuickCartAdds = 0;

    for (const ev of attributionEvents) {
      const dateKey = toLocalDateKey(ev.createdAt);
      const bucket = dailyMap.get(dateKey);
      if (ev.eventType === 'TAG_CLICK') {
        totalClicks += 1;
        clicksByPost.set(ev.postId, (clicksByPost.get(ev.postId) ?? 0) + 1);
        clicksByProduct.set(ev.productId, (clicksByProduct.get(ev.productId) ?? 0) + 1);
        if (bucket) bucket.clicks += 1;
      } else if (ev.eventType === 'QUICK_CART_ADD') {
        totalQuickCartAdds += 1;
        cartsByPost.set(ev.postId, (cartsByPost.get(ev.postId) ?? 0) + 1);
        cartsByProduct.set(ev.productId, (cartsByProduct.get(ev.productId) ?? 0) + 1);
        if (bucket) bucket.cartAdds += 1;
      }
    }

    let totalLikes = 0;
    let totalComments = 0;
    let totalShares = 0;
    let shoppablePosts = 0;
    const uniqueProductMap = new Map<
      string,
      {
        productId: string;
        title: string;
        shopName: string;
        basePrice: number;
        thumbnail: string | null;
        postsCount: number;
      }
    >();

    for (const post of postsRaw) {
      totalLikes += post.likesCount ?? 0;
      totalComments += post.commentsCount ?? 0;
      totalShares += post.sharesCount ?? 0;
      if (post.productTags.length > 0) shoppablePosts += 1;
      const postDateKey = toLocalDateKey(post.createdAt);
      const dayBucket = dailyMap.get(postDateKey);
      if (dayBucket) dayBucket.posts += 1;

      for (const tag of post.productTags) {
        const existing = uniqueProductMap.get(tag.productId);
        if (existing) {
          existing.postsCount += 1;
        } else {
          uniqueProductMap.set(tag.productId, {
            productId: tag.productId,
            title: tag.product.title,
            shopName: tag.product.shop?.shopName ?? 'SocMark Shop',
            basePrice: Number(tag.product.basePrice ?? 0),
            thumbnail: tag.product.images[0]?.imageUrl ?? null,
            postsCount: 1,
          });
        }
      }
    }

    let attributedGmvCents = 0;
    const priceByProduct = new Map<string, number>();
    for (const [productId, info] of uniqueProductMap.entries()) {
      priceByProduct.set(productId, info.basePrice);
    }

    for (const item of attributedCartItems) {
      const unit = Number(item.product?.basePrice ?? priceByProduct.get(item.productId) ?? 0);
      attributedGmvCents += Math.round(unit * item.quantity * 100);
    }
    if (attributedGmvCents === 0 && totalQuickCartAdds > 0) {
      for (const [productId, addCount] of cartsByProduct.entries()) {
        const unit = priceByProduct.get(productId) ?? 0;
        attributedGmvCents += Math.round(unit * addCount * 100);
      }
    }

    const attributedGmv = attributedGmvCents / 100;
    const estimatedCommission =
      Math.round(attributedGmv * CREATOR_COMMISSION_RATE * 100) / 100;
    const clickToCartRate =
      totalClicks > 0 ? Math.round((totalQuickCartAdds / totalClicks) * 1000) / 10 : 0;

    const topTaggedProducts = Array.from(uniqueProductMap.values())
      .map((item) => {
        const clicks = clicksByProduct.get(item.productId) ?? 0;
        const cartAdds = cartsByProduct.get(item.productId) ?? 0;
        const conversionRate = clicks > 0 ? Math.round((cartAdds / clicks) * 1000) / 10 : 0;
        const commissionPerUnit =
          Math.round(item.basePrice * CREATOR_COMMISSION_RATE * 100) / 100;
        const estCommission = Math.round(commissionPerUnit * cartAdds * 100) / 100;
        return {
          ...item,
          clicks,
          cartAdds,
          conversionRate,
          commissionPerUnit,
          estimatedCommission: estCommission,
        };
      })
      .sort((a, b) => b.cartAdds - a.cartAdds || b.clicks - a.clicks)
      .slice(0, 12);

    const recentPosts = postsRaw.map((post) => ({
      id: post.id,
      caption: post.caption ?? '',
      mediaType: post.mediaType,
      thumbnailUrl: post.thumbnailUrl,
      likesCount: post.likesCount ?? 0,
      commentsCount: post.commentsCount ?? 0,
      sharesCount: post.sharesCount ?? 0,
      taggedProductsCount: post.productTags.length,
      tagClicks: clicksByPost.get(post.id) ?? 0,
      quickCartAdds: cartsByPost.get(post.id) ?? 0,
      createdAt: post.createdAt,
    }));

    const affiliateCatalog = affiliateProductsRaw.map((product) => {
      const basePrice = Number(product.basePrice ?? 0);
      const totalStock =
        product.variants.length > 0
          ? product.variants.reduce((acc, v) => acc + v.inventoryQuantity, 0)
          : null;
      return {
        id: product.id,
        title: product.title,
        shopName: product.shop?.shopName ?? 'SocMark Shop',
        categoryName: product.category?.name ?? 'Umum',
        basePrice,
        commissionRate: CREATOR_COMMISSION_RATE,
        estimatedCommission: Math.round(basePrice * CREATOR_COMMISSION_RATE * 100) / 100,
        thumbnail: product.images[0]?.imageUrl ?? null,
        totalStock,
        alreadyPromoted: uniqueProductMap.has(product.id),
      };
    });

    const recentChats = conversationsRaw.map((conv) => {
      const partner = conv.participantOne === userId ? conv.userTwo : conv.userOne;
      const lastMsg = conv.messages[0] ?? null;
      return {
        id: conv.id,
        partnerId: partner.id,
        partnerName: partner.displayName || partner.username,
        partnerUsername: partner.username,
        partnerAvatarUrl: partner.avatarUrl,
        productTitle: conv.product?.title ?? null,
        lastMessage: lastMsg?.body ?? null,
        updatedAt: lastMsg?.createdAt ?? conv.updatedAt,
      };
    });

    const dailyActivity = buckets.map((b) => {
      const row = dailyMap.get(b.date);
      return {
        date: b.date,
        label: b.label,
        clicks: row?.clicks ?? 0,
        cartAdds: row?.cartAdds ?? 0,
        posts: row?.posts ?? 0,
      };
    });

    const attributedCartItemsCount = attributedCartItems.reduce(
      (sum, i) => sum + i.quantity,
      0,
    );

    return {
      profile: {
        userId: user.id,
        username: user.username,
        displayName: user.displayName,
        avatarUrl: user.avatarUrl,
        bio: user.bio,
        isVerified: user.isVerified,
        followersCount: user._count.followers,
        followingCount: user._count.following,
        contentNiche: user.creatorProfile?.contentNiche ?? [],
        socialLinks: (user.creatorProfile?.socialLinks as Record<string, string> | null) ?? {},
        portfolioUrl: user.creatorProfile?.portfolioUrl ?? null,
        status: user.creatorProfile?.status ?? 'APPROVED',
      },
      stats: {
        commissionRate: CREATOR_COMMISSION_RATE,
        estimatedCommission,
        attributedGmv,
        attributedCartItems:
          attributedCartItemsCount > 0 ? attributedCartItemsCount : totalQuickCartAdds,
        tagClicks: totalClicks,
        quickCartAdds: totalQuickCartAdds,
        clickToCartRate,
        totalPosts: postsRaw.length,
        shoppablePosts,
        activeTaggedProducts: uniqueProductMap.size,
        totalLikes,
        totalComments,
        totalShares,
        followersCount: user._count.followers,
      },
      dailyActivity,
      topTaggedProducts,
      recentPosts,
      affiliateCatalog,
      recentChats,
    };
  }
}
