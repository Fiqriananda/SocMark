import bcrypt from 'bcrypt';
import { PrismaPg } from '@prisma/adapter-pg';
import 'dotenv/config';
import { PrismaClient } from '../src/generated/prisma/client.js';

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL,
});
const prisma = new PrismaClient({ adapter });

async function main() {
  console.log('1/4 Seeding master roles...');

  const roles = [
    {
      id: 'REGULAR_USER',
      name: 'Regular User (Buyer)',
      description: 'Akun default untuk konsumsi sosial dan belanja',
    },
    {
      id: 'CONTENT_CREATOR',
      name: 'Content Creator',
      description: 'Pengguna yang terverifikasi untuk memproduksi konten media',
    },
    {
      id: 'MERCHANT',
      name: 'Merchant (Seller)',
      description: 'Penjual resmi dengan etalase dan gudang pengiriman',
    },
    {
      id: 'ADMIN',
      name: 'Admin (Internal)',
      description: 'Tim operasional & moderasi kepatuhan platform',
    },
  ];

  for (const role of roles) {
    await prisma.role.upsert({
      where: { id: role.id },
      update: { name: role.name, description: role.description },
      create: role,
    });
  }

  console.log('2/4 Seeding demo accounts (password: Password123!)...');
  const demoPasswordHash = await bcrypt.hash('Password123!', 10);

  const adminUser = await prisma.user.upsert({
    where: { email: 'admin@socmark.id' },
    update: { displayName: 'SocMark Admin', isVerified: true, status: 'active' },
    create: {
      username: 'admin_socmark',
      email: 'admin@socmark.id',
      passwordHash: demoPasswordHash,
      displayName: 'SocMark Admin',
      role: 'admin',
      status: 'active',
      isVerified: true,
    },
  });

  const merchantUser = await prisma.user.upsert({
    where: { email: 'merchant@socmark.id' },
    update: { displayName: 'Sunday Supply', isVerified: true, status: 'active' },
    create: {
      username: 'sunday_supply',
      email: 'merchant@socmark.id',
      passwordHash: demoPasswordHash,
      displayName: 'Sunday Supply',
      role: 'merchant',
      status: 'active',
      isVerified: true,
    },
  });

  const buyerUser = await prisma.user.upsert({
    where: { email: 'buyer@socmark.id' },
    update: { displayName: 'Demo Buyer', isVerified: true, status: 'active' },
    create: {
      username: 'demo_buyer',
      email: 'buyer@socmark.id',
      passwordHash: demoPasswordHash,
      displayName: 'Demo Buyer',
      role: 'user',
      status: 'active',
      isVerified: true,
    },
  });

  const superUser = await prisma.user.upsert({
    where: { email: 'super@socmark.id' },
    update: { displayName: 'Super SocMark', role: 'admin', isVerified: true, status: 'active' },
    create: {
      username: 'super_socmark',
      email: 'super@socmark.id',
      passwordHash: demoPasswordHash,
      displayName: 'Super SocMark',
      role: 'admin',
      status: 'active',
      isVerified: true,
    },
  });

  const roleAssignments: Array<{ userId: string; roleId: string }> = [
    { userId: adminUser.id, roleId: 'ADMIN' },
    { userId: adminUser.id, roleId: 'REGULAR_USER' },
    { userId: merchantUser.id, roleId: 'MERCHANT' },
    { userId: merchantUser.id, roleId: 'CONTENT_CREATOR' },
    { userId: merchantUser.id, roleId: 'REGULAR_USER' },
    { userId: buyerUser.id, roleId: 'REGULAR_USER' },
    { userId: superUser.id, roleId: 'ADMIN' },
    { userId: superUser.id, roleId: 'MERCHANT' },
    { userId: superUser.id, roleId: 'CONTENT_CREATOR' },
    { userId: superUser.id, roleId: 'REGULAR_USER' },
  ];

  for (const assignment of roleAssignments) {
    await prisma.userRole.upsert({
      where: { userId_roleId: assignment },
      update: { status: 'ACTIVE' },
      create: { ...assignment, status: 'ACTIVE' },
    });
  }

  await prisma.creatorProfile.upsert({
    where: { userId: superUser.id },
    update: {
      contentNiche: ['Fashion', 'Tech', 'Lifestyle'],
      status: 'APPROVED',
    },
    create: {
      userId: superUser.id,
      contentNiche: ['Fashion', 'Tech', 'Lifestyle'],
      socialLinks: {},
      status: 'APPROVED',
    },
  });

  console.log('3/4 Seeding categories & demo shop...');
  const electronics = await prisma.category.upsert({
    where: { slug: 'electronics' },
    update: { name: 'Electronics' },
    create: { name: 'Electronics', slug: 'electronics' },
  });

  const fashion = await prisma.category.upsert({
    where: { slug: 'fashion' },
    update: { name: 'Fashion' },
    create: { name: 'Fashion', slug: 'fashion' },
  });

  const accessories = await prisma.category.upsert({
    where: { slug: 'accessories' },
    update: { name: 'Accessories' },
    create: { name: 'Accessories', slug: 'accessories' },
  });

  const shop = await prisma.shop.upsert({
    where: { ownerId: merchantUser.id },
    update: {
      shopName: 'Sunday Supply',
      slug: 'sunday-supply',
      ratingAvg: 4.9,
      reviewCount: 128,
    },
    create: {
      ownerId: merchantUser.id,
      shopName: 'Sunday Supply',
      slug: 'sunday-supply',
      description: 'Curated everyday electronics, apparel, and minimalist essentials.',
      ratingAvg: 4.9,
      reviewCount: 128,
    },
  });

  const superShop = await prisma.shop.upsert({
    where: { ownerId: superUser.id },
    update: {
      shopName: 'Super SocMark Store',
      slug: 'super-socmark-store',
    },
    create: {
      ownerId: superUser.id,
      shopName: 'Super SocMark Store',
      slug: 'super-socmark-store',
      description: 'Official all-in-one demo store for super account testing.',
      ratingAvg: 5.0,
      reviewCount: 1,
    },
  });

  console.log('4/5 Seeding demo products with valid images and variants...');
  const demoProducts = [
    {
      shopId: shop.id,
      slug: 'mono-minimal-smartwatch',
      title: 'Mono Minimalist Smartwatch',
      description:
        'Clean matte-white minimalist smartwatch with crisp OLED display, 7-day battery life, and interchangeable silicone strap.',
      basePrice: 119.0,
      categoryId: accessories.id,
      imageUrl:
        'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=1200&q=85',
      variants: [
        { sku: 'MONO-WATCH-WHT', variantName: 'Matte White', priceAdjustment: 0, inventoryQuantity: 12 },
        { sku: 'MONO-WATCH-BLK', variantName: 'Obsidian Black', priceAdjustment: 10, inventoryQuantity: 6 },
      ],
    },
    {
      shopId: shop.id,
      slug: 'studio-one-wireless-headphones',
      title: 'Studio One Wireless Headphones',
      description:
        'Balanced studio-grade wireless headphones with plush memory-foam cushions and up to 30 hours of battery life.',
      basePrice: 129.0,
      categoryId: electronics.id,
      imageUrl:
        'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=1200&q=85',
      variants: [
        { sku: 'STUDIO-ONE-MID', variantName: 'Midnight', priceAdjustment: 0, inventoryQuantity: 10 },
        { sku: 'STUDIO-ONE-STN', variantName: 'Stone', priceAdjustment: 5, inventoryQuantity: 4 },
      ],
    },
    {
      shopId: shop.id,
      slug: 'aster-mini-instant-camera',
      title: 'Aster Mini Instant Camera',
      description:
        'Pocket-friendly instant film camera with warm nostalgic color reproduction, wrist strap, and starter film pack.',
      basePrice: 149.0,
      categoryId: electronics.id,
      imageUrl:
        'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=1200&q=85',
      variants: [
        { sku: 'ASTER-CAM-CLD', variantName: 'Cloud', priceAdjustment: 0, inventoryQuantity: 8 },
        { sku: 'ASTER-CAM-SGE', variantName: 'Sage', priceAdjustment: 6, inventoryQuantity: 5 },
      ],
    },
    {
      shopId: shop.id,
      slug: 'cloud-knit-everyday-cardigan',
      title: 'Cloud Knit Everyday Cardigan',
      description:
        'Lightweight cotton-blend cardigan with a relaxed silhouette and natural buttons, designed for everyday comfort.',
      basePrice: 88.0,
      categoryId: fashion.id,
      imageUrl:
        'https://images.unsplash.com/photo-1434389677669-e08b4cac3105?auto=format&fit=crop&w=1200&q=85',
      variants: [
        { sku: 'CLOUD-KNIT-M', variantName: 'Oat / M', priceAdjustment: 0, inventoryQuantity: 9 },
        { sku: 'CLOUD-KNIT-L', variantName: 'Oat / L', priceAdjustment: 4, inventoryQuantity: 7 },
      ],
    },
    {
      shopId: superShop.id,
      slug: 'aero-everyday-runner-sneakers',
      title: 'Aero Everyday Runner Sneakers',
      description:
        'Breathable knit everyday sneakers with lightweight cushioned sole built for daily city commuting.',
      basePrice: 95.0,
      categoryId: fashion.id,
      imageUrl:
        'https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=1200&q=85',
      variants: [
        { sku: 'AERO-RUN-42', variantName: 'Crimson / 42', priceAdjustment: 0, inventoryQuantity: 14 },
        { sku: 'AERO-RUN-43', variantName: 'Crimson / 43', priceAdjustment: 0, inventoryQuantity: 10 },
      ],
    },
  ];

  const seededProducts = new Map<string, string>();
  for (const item of demoProducts) {
    const existing = await prisma.product.findFirst({ where: { slug: item.slug } });
    if (existing) {
      seededProducts.set(item.slug, existing.id);
      continue;
    }

    const created = await prisma.product.create({
      data: {
        shopId: item.shopId,
        categoryId: item.categoryId,
        title: item.title,
        slug: item.slug,
        description: item.description,
        basePrice: item.basePrice,
        currency: 'USD',
        condition: 'brand_new',
        status: 'active',
        hasVariants: true,
        images: {
          create: [{ imageUrl: item.imageUrl, altText: item.title, sortOrder: 0 }],
        },
        variants: {
          create: item.variants.map((variant) => ({
            sku: variant.sku,
            variantName: variant.variantName,
            priceAdjustment: variant.priceAdjustment,
            inventoryQuantity: variant.inventoryQuantity,
            isActive: true,
          })),
        },
      },
    });
    seededProducts.set(item.slug, created.id);
  }

  console.log('5/5 Seeding demo shoppable feed posts...');
  const demoPosts = [
    {
      userId: superUser.id,
      caption: 'Minimalist daily carry setup with crisp audio and watch essentials #socmark #tech #creator',
      mediaUrl: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=1200&q=85',
      tags: [
        { slug: 'mono-minimal-smartwatch', x: 52, y: 48 },
        { slug: 'studio-one-wireless-headphones', x: 28, y: 66 },
      ],
    },
    {
      userId: merchantUser.id,
      caption: 'Weekend film photography & cozy layers straight from Sunday Supply #ootd #fashion #socmark',
      mediaUrl: 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=1200&q=85',
      tags: [
        { slug: 'aster-mini-instant-camera', x: 50, y: 52 },
        { slug: 'cloud-knit-everyday-cardigan', x: 72, y: 62 },
      ],
    },
    {
      userId: superUser.id,
      caption: 'Fresh Crimson Aero Runner drop now available with SocMark Escrow protection #streetwear #haul #store',
      mediaUrl: 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=1200&q=85',
      tags: [{ slug: 'aero-everyday-runner-sneakers', x: 56, y: 54 }],
    },
  ];

  for (const postItem of demoPosts) {
    const existingPost = await prisma.post.findFirst({
      where: { userId: postItem.userId, mediaUrl: postItem.mediaUrl },
    });
    if (existingPost) continue;

    const createdPost = await prisma.post.create({
      data: {
        userId: postItem.userId,
        caption: postItem.caption,
        mediaType: 'IMAGE',
        mediaUrl: postItem.mediaUrl,
        thumbnailUrl: postItem.mediaUrl,
        status: 'READY',
      },
    });

    const validTags = postItem.tags
      .map((tag) => ({ ...tag, productId: seededProducts.get(tag.slug) }))
      .filter((tag): tag is { slug: string; x: number; y: number; productId: string } => Boolean(tag.productId));

    if (validTags.length > 0) {
      await prisma.postProductTag.createMany({
        data: validTags.map((tag) => ({
          postId: createdPost.id,
          productId: tag.productId,
          creatorId: postItem.userId,
          coordinateX: tag.x,
          coordinateY: tag.y,
        })),
      });
    }
  }

  console.log('Seed completed successfully.');
}

main()
  .catch((e) => {
    console.error('Seeding error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
