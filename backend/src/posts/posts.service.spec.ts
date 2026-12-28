import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service.js';
import { PostsService } from './posts.service.js';

describe('PostsService', () => {
  let service: PostsService;
  let prisma: {
    product: { findUnique: any };
    post: { create: any; findMany: any; findUnique: any; update: any };
    postProductTag: { createMany: any; findMany: any };
    userFollows: { findMany: any };
    postLike: { findMany: any; findUnique: any; create: any; delete: any };
    feedAttributionEvent: { create: any };
    postComment: { findMany: any; findUnique: any; create: any; delete: any };
    $transaction: any;
  };

  beforeEach(async () => {
    prisma = {
      product: {
        findUnique: vi.fn(),
      },
      post: {
        create: vi.fn(),
        findMany: vi.fn(),
        findUnique: vi.fn(),
        update: vi.fn(),
      },
      postProductTag: {
        createMany: vi.fn(),
        findMany: vi.fn(),
      },
      userFollows: {
        findMany: vi.fn(),
      },
      postLike: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
        delete: vi.fn(),
      },
      feedAttributionEvent: {
        create: vi.fn(),
      },
      postComment: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
        delete: vi.fn(),
      },
      $transaction: vi.fn(),
    };
    // Interactive transactions run the callback against the same mocked client
    prisma.$transaction.mockImplementation((cb: any) => cb(prisma));

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PostsService,
        {
          provide: PrismaService,
          useValue: prisma,
        },
      ],
    }).compile();

    service = module.get<PostsService>(PostsService);
  });

  describe('create', () => {
    it('should forbid REGULAR_USER from tagging products in a post', async () => {
      await expect(
        service.create(
          'user-1',
          {
            mediaUrl: 'https://img.jpg',
            thumbnailUrl: 'https://img.jpg',
            productTags: [{ productId: 'prod-1', coordinateX: 50, coordinateY: 50 }],
          },
          'REGULAR_USER',
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.post.create).not.toHaveBeenCalled();
    });

    it('should allow CONTENT_CREATOR to tag active affiliate products in a post', async () => {
      prisma.product.findUnique.mockResolvedValue({
        id: 'prod-1',
        title: 'Affiliate Jacket',
        status: 'active',
        variants: [],
      });
      prisma.post.create.mockResolvedValue({
        id: 'post-creator-1',
        caption: 'OOTD review',
        mediaType: 'IMAGE',
        mediaUrl: 'https://img.jpg',
        thumbnailUrl: 'https://img.jpg',
        playbackMetadata: { duration: 0 },
        status: 'READY',
        user: {
          id: 'creator-1',
          username: 'creator_one',
          displayName: 'Creator One',
          avatarUrl: null,
          userRoles: [{ roleId: 'CONTENT_CREATOR' }],
        },
      });
      prisma.postProductTag.createMany.mockResolvedValue({ count: 1 });
      prisma.postProductTag.findMany.mockResolvedValue([
        {
          id: 'tag-1',
          productId: 'prod-1',
          variantId: null,
          coordinateX: 50,
          coordinateY: 50,
          timeStartSec: 0,
          timeEndSec: null,
          product: {
            id: 'prod-1',
            title: 'Affiliate Jacket',
            basePrice: 80,
            images: [{ imageUrl: 'https://img.jpg' }],
            shop: { shopName: 'Sunday Supply' },
          },
        },
      ]);

      const result = await service.create(
        'creator-1',
        {
          caption: 'OOTD review',
          mediaType: 'IMAGE',
          mediaUrl: 'https://img.jpg',
          thumbnailUrl: 'https://img.jpg',
          productTags: [{ productId: 'prod-1', coordinateX: 50, coordinateY: 50 }],
        },
        'CONTENT_CREATOR',
      );

      expect(result.id).toBe('post-creator-1');
      expect(result.productTags).toHaveLength(1);
      expect(prisma.postProductTag.createMany).toHaveBeenCalled();
    });

    it('should allow REGULAR_USER to publish a media-only post without product tags', async () => {
      prisma.post.create.mockResolvedValue({
        id: 'post-media',
        caption: 'Daily outfit',
        mediaType: 'IMAGE',
        mediaUrl: 'https://img.jpg',
        thumbnailUrl: 'https://img.jpg',
        playbackMetadata: { duration: 0 },
        status: 'READY',
        user: {
          id: 'user-1',
          username: 'buyer1',
          displayName: 'Buyer One',
          avatarUrl: null,
          userRoles: [{ roleId: 'REGULAR_USER' }],
        },
      });
      prisma.postProductTag.findMany.mockResolvedValue([]);

      const result = await service.create(
        'user-1',
        {
          caption: 'Daily outfit',
          mediaType: 'IMAGE',
          mediaUrl: 'https://img.jpg',
          thumbnailUrl: 'https://img.jpg',
        },
        'REGULAR_USER',
      );

      expect(result.id).toBe('post-media');
      expect(result.productTags).toEqual([]);
      expect(prisma.postProductTag.createMany).not.toHaveBeenCalled();
    });

    it('should throw NotFoundException if tagged product does not exist', async () => {
      prisma.product.findUnique.mockResolvedValue(null);

      await expect(
        service.create(
          'user-1',
          {
            mediaUrl: 'https://video.mp4',
            thumbnailUrl: 'https://thumb.jpg',
            productTags: [
              {
                productId: 'invalid-prod',
                coordinateX: 50,
                coordinateY: 50,
              },
            ],
          },
          'MERCHANT',
        ),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw BadRequestException if tagged product is not active', async () => {
      prisma.product.findUnique.mockResolvedValue({
        id: 'prod-1',
        title: 'Draft Product',
        status: 'draft',
        variants: [],
      });

      await expect(
        service.create(
          'user-1',
          {
            mediaUrl: 'https://video.mp4',
            thumbnailUrl: 'https://thumb.jpg',
            productTags: [
              {
                productId: 'prod-1',
                coordinateX: 50,
                coordinateY: 50,
              },
            ],
          },
          'MERCHANT',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should successfully create post with product tags and author metadata', async () => {
      prisma.product.findUnique.mockResolvedValue({
        id: 'prod-1',
        title: 'Kemeja Flanel',
        status: 'active',
        variants: [{ id: 'var-1' }],
      });

      prisma.post.create.mockResolvedValue({
        id: 'post-1',
        caption: 'Outfit casual weekend',
        mediaType: 'VIDEO',
        mediaUrl: 'https://video.mp4',
        thumbnailUrl: 'https://thumb.jpg',
        playbackMetadata: { duration: 30 },
        status: 'READY',
        user: {
          id: 'user-1',
          username: 'creator1',
          displayName: 'Creator One',
          avatarUrl: 'https://avatar.png',
          userRoles: [{ roleId: 'MERCHANT' }],
        },
      });

      prisma.postProductTag.findMany.mockResolvedValue([
        {
          id: 'tag-1',
          productId: 'prod-1',
          variantId: 'var-1',
          coordinateX: 54.2,
          coordinateY: 65.0,
          timeStartSec: 0,
          timeEndSec: 15,
          product: {
            id: 'prod-1',
            title: 'Kemeja Flanel',
            basePrice: 150000,
            status: 'active',
          },
        },
      ]);

      const result = await service.create(
        'user-1',
        {
          caption: 'Outfit casual weekend',
          mediaUrl: 'https://video.mp4',
          thumbnailUrl: 'https://thumb.jpg',
          duration: 30,
          productTags: [
            {
              productId: 'prod-1',
              variantId: 'var-1',
              coordinateX: 54.2,
              coordinateY: 65.0,
            },
          ],
        },
        'MERCHANT',
      );

      expect(result.id).toBe('post-1');
      expect(result.author.username).toBe('creator1');
      expect(result.productTags.length).toBe(1);
      expect(prisma.postProductTag.createMany).toHaveBeenCalled();
    });
  });

  describe('getFeed', () => {
    it('should return paginated feed items with taggedProducts formatted', async () => {
      prisma.userFollows.findMany.mockResolvedValue([]);
      prisma.post.findMany.mockResolvedValue([
        {
          id: 'post-1',
          userId: 'user-creator',
          caption: 'Great look',
          mediaType: 'VIDEO',
          mediaUrl: 'https://video.m3u8',
          thumbnailUrl: 'https://thumb.jpg',
          playbackMetadata: { duration: 15 },
          likesCount: 10,
          commentsCount: 2,
          sharesCount: 1,
          user: {
            id: 'user-creator',
            username: 'creator',
            displayName: 'Creator',
            avatarUrl: 'https://avatar.jpg',
            userRoles: [{ roleId: 'CONTENT_CREATOR' }],
          },
          productTags: [
            {
              id: 'tag-1',
              coordinateX: 50.0,
              coordinateY: 60.0,
              timeStartSec: 0,
              timeEndSec: 15,
              product: {
                id: 'prod-1',
                title: 'Shirt',
                basePrice: 100000,
                status: 'active',
                shop: { id: 'shop-1', shopName: 'Cool Shop', ownerId: 'user-creator' },
                images: [{ imageUrl: 'https://image.jpg' }],
              },
              variant: null,
            },
          ],
        },
      ]);

      const result = await service.getFeed(undefined, { limit: 10 });
      expect(result.data.length).toBe(1);
      expect(result.data[0].taggedProducts[0].product.name).toBe('Shirt');
      expect(result.data[0].userContext.isLiked).toBe(false);
      expect(result.hasMore).toBe(false);
    });
  });

  describe('getPostById', () => {
    it('should throw NotFoundException when post does not exist', async () => {
      prisma.post.findUnique.mockResolvedValue(null);
      await expect(service.getPostById('missing-post')).rejects.toThrow(NotFoundException);
    });

    it('should return serialized post with userContext when found', async () => {
      prisma.post.findUnique.mockResolvedValue({
        id: 'post-99',
        userId: 'user-creator',
        caption: 'Look detail',
        mediaType: 'IMAGE',
        mediaUrl: 'https://img.jpg',
        thumbnailUrl: 'https://img.jpg',
        createdAt: new Date('2026-01-01T00:00:00Z'),
        playbackMetadata: { duration: 0 },
        likesCount: 4,
        commentsCount: 1,
        sharesCount: 0,
        user: {
          id: 'user-creator',
          username: 'creator',
          displayName: 'Creator',
          avatarUrl: null,
          userRoles: [{ roleId: 'MERCHANT' }],
        },
        productTags: [],
      });
      prisma.postLike.findUnique.mockResolvedValue({ postId: 'post-99' });
      prisma.userFollows.findMany.mockResolvedValue([{ followingId: 'user-creator' }]);

      const result = await service.getPostById('post-99', 'viewer-1');
      expect(result.id).toBe('post-99');
      expect(result.userContext.isLiked).toBe(true);
      expect(result.userContext.isFollowing).toBe(true);
    });
  });

  describe('getQuickView', () => {
    it('should return product variants and store info and record attribution telemetry', async () => {
      prisma.product.findUnique.mockResolvedValue({
        id: 'prod-1',
        title: 'Kemeja Flanel',
        basePrice: 150000,
        status: 'active',
        shop: { id: 'shop-1', shopName: 'Flannel Store', ownerId: 'owner-1' },
        variants: [
          { id: 'v-1', sku: 'SKU-M', variantName: 'Size M', priceAdjustment: 0, inventoryQuantity: 10 },
        ],
        images: [{ imageUrl: 'https://img.jpg' }],
      });

      const result = await service.getQuickView('post-1', 'prod-1', 'user-viewer');
      expect(result.product.id).toBe('prod-1');
      expect(result.product.variants[0].name).toBe('Size M');
      expect(prisma.feedAttributionEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            eventType: 'TAG_CLICK',
            postId: 'post-1',
            productId: 'prod-1',
          }),
        }),
      );
    });
  });

  describe('getComments', () => {
    const author = {
      id: 'user-1',
      username: 'jane',
      displayName: 'Jane',
      avatarUrl: null,
    };
    const comment = (id: string, extra: any = {}) => ({
      id,
      postId: 'post-1',
      authorId: 'user-1',
      parentCommentId: null,
      content: `content ${id}`,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      author,
      replies: [],
      ...extra,
    });

    it('should throw NotFoundException if the post does not exist', async () => {
      prisma.post.findUnique.mockResolvedValue(null);

      await expect(service.getComments('post-x', {})).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should return top-level comments with nested replies, author info and cursor', async () => {
      prisma.post.findUnique.mockResolvedValue({ id: 'post-1', commentsCount: 4 });
      prisma.postComment.findMany.mockResolvedValue([
        comment('c-3', {
          replies: [
            comment('c-4', { parentCommentId: 'c-3', authorId: 'user-2' }),
          ],
        }),
        comment('c-2'),
        comment('c-1'),
      ]);

      const result = await service.getComments('post-1', { limit: 2 }, 'user-1');

      expect(prisma.postComment.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { postId: 'post-1', parentCommentId: null },
          take: 3,
          skip: 0,
        }),
      );
      expect(result.data).toHaveLength(2);
      expect(result.hasMore).toBe(true);
      expect(result.nextCursor).toBe('c-2');
      expect(result.totalCount).toBe(4);
      expect(result.data[0].author).toEqual(author);
      expect(result.data[0].isAuthor).toBe(true);
      expect(result.data[0].replies).toHaveLength(1);
      expect(result.data[0].replies[0]).toMatchObject({
        id: 'c-4',
        parentCommentId: 'c-3',
        isAuthor: false,
      });
    });

    it('should mark isAuthor false for anonymous readers and continue from cursor', async () => {
      prisma.post.findUnique.mockResolvedValue({ id: 'post-1', commentsCount: 1 });
      prisma.postComment.findMany.mockResolvedValue([comment('c-1')]);

      const result = await service.getComments('post-1', { cursor: 'c-2' });

      expect(prisma.postComment.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 1, cursor: { id: 'c-2' } }),
      );
      expect(result.hasMore).toBe(false);
      expect(result.nextCursor).toBeNull();
      expect(result.data[0].isAuthor).toBe(false);
    });
  });

  describe('createComment', () => {
    const created = {
      id: 'c-new',
      postId: 'post-1',
      parentCommentId: null,
      content: 'Halo',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      author: {
        id: 'user-1',
        username: 'jane',
        displayName: 'Jane',
        avatarUrl: null,
      },
    };

    it('should throw NotFoundException if the post does not exist', async () => {
      prisma.post.findUnique.mockResolvedValue(null);

      await expect(
        service.createComment('user-1', 'post-x', { content: 'Halo' }),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.postComment.create).not.toHaveBeenCalled();
    });

    it('should create a comment and increment commentsCount in one transaction', async () => {
      prisma.post.findUnique.mockResolvedValue({ id: 'post-1' });
      prisma.postComment.create.mockResolvedValue(created);
      prisma.post.update.mockResolvedValue({ commentsCount: 5 });

      const result = await service.createComment('user-1', 'post-1', {
        content: 'Halo',
      });

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.postComment.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            postId: 'post-1',
            authorId: 'user-1',
            parentCommentId: null,
            content: 'Halo',
          },
        }),
      );
      expect(prisma.post.update).toHaveBeenCalledWith({
        where: { id: 'post-1' },
        data: { commentsCount: { increment: 1 } },
        select: { commentsCount: true },
      });
      expect(result.commentsCount).toBe(5);
      expect(result.comment.author.username).toBe('jane');
    });

    it('should reject a parent comment from another post', async () => {
      prisma.post.findUnique.mockResolvedValue({ id: 'post-1' });
      prisma.postComment.findUnique.mockResolvedValue({
        id: 'c-1',
        postId: 'post-2',
        parentCommentId: null,
      });

      await expect(
        service.createComment('user-1', 'post-1', {
          content: 'Halo',
          parentCommentId: 'c-1',
        }),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.postComment.create).not.toHaveBeenCalled();
    });

    it('should attach a reply to a reply to the top-level thread', async () => {
      prisma.post.findUnique.mockResolvedValue({ id: 'post-1' });
      prisma.postComment.findUnique.mockResolvedValue({
        id: 'c-2',
        postId: 'post-1',
        parentCommentId: 'c-1',
      });
      prisma.postComment.create.mockResolvedValue({
        ...created,
        parentCommentId: 'c-1',
      });
      prisma.post.update.mockResolvedValue({ commentsCount: 2 });

      await service.createComment('user-1', 'post-1', {
        content: 'Halo',
        parentCommentId: 'c-2',
      });

      expect(prisma.postComment.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ parentCommentId: 'c-1' }),
        }),
      );
    });
  });

  describe('deleteComment', () => {
    it('should throw NotFoundException if the comment is not on this post', async () => {
      prisma.postComment.findUnique.mockResolvedValue({
        id: 'c-1',
        postId: 'post-2',
        authorId: 'user-1',
      });

      await expect(
        service.deleteComment('user-1', false, 'post-1', 'c-1'),
      ).rejects.toThrow(NotFoundException);
    });

    it('should forbid deleting someone else comment for non-admins', async () => {
      prisma.postComment.findUnique.mockResolvedValue({
        id: 'c-1',
        postId: 'post-1',
        authorId: 'user-2',
      });

      await expect(
        service.deleteComment('user-1', false, 'post-1', 'c-1'),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.postComment.delete).not.toHaveBeenCalled();
      expect(prisma.post.update).not.toHaveBeenCalled();
    });

    it('should let the author delete and decrement by the removed subtree size', async () => {
      prisma.postComment.findUnique.mockResolvedValue({
        id: 'c-1',
        postId: 'post-1',
        authorId: 'user-1',
      });
      // two direct replies, no deeper descendants
      prisma.postComment.findMany
        .mockResolvedValueOnce([{ id: 'c-2' }, { id: 'c-3' }])
        .mockResolvedValueOnce([]);
      prisma.post.update.mockResolvedValue({ commentsCount: 7 });

      const result = await service.deleteComment('user-1', false, 'post-1', 'c-1');

      expect(prisma.postComment.delete).toHaveBeenCalledWith({
        where: { id: 'c-1' },
      });
      expect(prisma.post.update).toHaveBeenCalledWith({
        where: { id: 'post-1' },
        data: { commentsCount: { decrement: 3 } },
        select: { commentsCount: true },
      });
      expect(result).toEqual({ success: true, deletedCount: 3, commentsCount: 7 });
    });

    it('should let an admin delete another user comment', async () => {
      prisma.postComment.findUnique.mockResolvedValue({
        id: 'c-1',
        postId: 'post-1',
        authorId: 'user-2',
      });
      prisma.postComment.findMany.mockResolvedValue([]);
      prisma.post.update.mockResolvedValue({ commentsCount: 0 });

      const result = await service.deleteComment('admin-1', true, 'post-1', 'c-1');

      expect(result.deletedCount).toBe(1);
      expect(prisma.postComment.delete).toHaveBeenCalled();
    });

    it('should never leave a negative commentsCount', async () => {
      prisma.postComment.findUnique.mockResolvedValue({
        id: 'c-1',
        postId: 'post-1',
        authorId: 'user-1',
      });
      prisma.postComment.findMany.mockResolvedValue([]);
      prisma.post.update
        .mockResolvedValueOnce({ commentsCount: -1 })
        .mockResolvedValueOnce({ commentsCount: 0 });

      const result = await service.deleteComment('user-1', false, 'post-1', 'c-1');

      expect(result.commentsCount).toBe(0);
      expect(prisma.post.update).toHaveBeenLastCalledWith({
        where: { id: 'post-1' },
        data: { commentsCount: 0 },
      });
    });
  });
});