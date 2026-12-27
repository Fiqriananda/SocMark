import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service.js';
import { UsersService } from './users.service.js';

describe('UsersService', () => {
  let service: UsersService;
  let prisma: {
    user: {
      findUnique: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    userFollows: {
      findUnique: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      upsert: ReturnType<typeof vi.fn>;
      deleteMany: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
    };
    post: {
      aggregate: ReturnType<typeof vi.fn>;
    };
  };

  const userAId = '11111111-1111-4111-8111-111111111111';
  const userBId = '22222222-2222-4222-8222-222222222222';

  const mockPublicUserRecord = {
    id: userBId,
    username: 'creator_jane',
    displayName: 'Jane Creator',
    bio: 'Fashion creator & seller',
    avatarUrl: '/images/avatar.jpg',
    coverPhotoUrl: '/images/cover.jpg',
    isVerified: true,
    createdAt: new Date('2026-10-10T00:00:00Z'),
    creatorProfile: {
      id: 'cp-1',
      contentNiche: ['Fashion', 'Streetwear'],
      socialLinks: { instagram: '@creator_jane' },
      portfolioUrl: 'https://jane.example.com',
      status: 'APPROVED',
      createdAt: new Date('2026-10-12T00:00:00Z'),
    },
    shop: {
      id: 'shop-1',
      shopName: 'Jane Studio',
      slug: 'jane-studio',
      description: 'Curated drops',
      logoUrl: '/images/logo.jpg',
      bannerUrl: '/images/banner.jpg',
      ratingAvg: '4.95',
      reviewCount: 42,
    },
    posts: [
      {
        id: 'post-1',
        caption: 'Autumn Drop',
        mediaType: 'VIDEO',
        mediaUrl: 'https://cdn.socmark.app/v1.mp4',
        thumbnailUrl: '/images/post-1.jpg',
        status: 'READY',
        likesCount: 120,
        commentsCount: 15,
        sharesCount: 8,
        createdAt: new Date('2026-12-01T00:00:00Z'),
      },
      {
        id: 'post-2',
        caption: 'Behind the Scenes',
        mediaType: 'IMAGE',
        mediaUrl: '/images/post-2.jpg',
        thumbnailUrl: '/images/post-2.jpg',
        status: 'READY',
        likesCount: 80,
        commentsCount: 4,
        sharesCount: 2,
        createdAt: new Date('2026-11-28T00:00:00Z'),
      },
    ],
    _count: {
      followers: 340,
      following: 25,
      posts: 2,
    },
  };

  beforeEach(async () => {
    prisma = {
      user: {
        findUnique: vi.fn(),
        update: vi.fn(),
      },
      userFollows: {
        findUnique: vi.fn(),
        findMany: vi.fn(),
        upsert: vi.fn(),
        deleteMany: vi.fn(),
        count: vi.fn(),
      },
      post: {
        aggregate: vi.fn().mockResolvedValue({ _sum: { likesCount: 200 } }),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        {
          provide: PrismaService,
          useValue: prisma,
        },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
  });

  describe('getPublicProfile', () => {
    it('throws NotFoundException when username does not exist', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(service.getPublicProfile('unknown_user')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('returns safe public profile without leaking sensitive fields and aggregates totalLikes across all posts', async () => {
      prisma.user.findUnique.mockResolvedValue(mockPublicUserRecord);
      prisma.userFollows.findUnique.mockResolvedValue({ followerId: userAId });
      prisma.post.aggregate.mockResolvedValue({ _sum: { likesCount: 1450 } });

      const result = await service.getPublicProfile('creator_jane', userAId);

      const queryArgs = prisma.user.findUnique.mock.calls[0][0];
      expect(queryArgs.select.passwordHash).toBeUndefined();
      expect(queryArgs.select.email).toBeUndefined();
      expect(queryArgs.select.resetToken).toBeUndefined();
      expect(prisma.post.aggregate).toHaveBeenCalledWith({
        where: { userId: userBId },
        _sum: { likesCount: true },
      });

      expect(result.username).toBe('creator_jane');
      expect(result.followersCount).toBe(340);
      expect(result.followingCount).toBe(25);
      expect(result.postsCount).toBe(2);
      expect(result.totalLikes).toBe(1450);
      expect(result.isFollowing).toBe(true);
      expect(result.isOwnProfile).toBe(false);
      expect(result.shop?.ratingAvg).toBe(4.95);
      expect('passwordHash' in result).toBe(false);
      expect('email' in result).toBe(false);
      expect('resetToken' in result).toBe(false);
    });

    it('sets isFollowing to false for unauthenticated viewer', async () => {
      prisma.user.findUnique.mockResolvedValue(mockPublicUserRecord);

      const result = await service.getPublicProfile('creator_jane');

      expect(result.isFollowing).toBe(false);
      expect(prisma.userFollows.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('updateMyProfile', () => {
    it('throws BadRequestException if trimmed displayName is shorter than 2 chars', async () => {
      await expect(
        service.updateMyProfile(userBId, { displayName: ' A ' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('updates profile fields and returns formatted own profile', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: userBId });
      prisma.user.update.mockResolvedValue({
        ...mockPublicUserRecord,
        displayName: 'Jane Updated',
        bio: 'New bio',
      });

      const result = await service.updateMyProfile(userBId, {
        displayName: '  Jane Updated  ',
        bio: '  New bio  ',
      });

      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: userBId },
          data: {
            displayName: 'Jane Updated',
            bio: 'New bio',
          },
        }),
      );
      expect(result.displayName).toBe('Jane Updated');
      expect(result.isOwnProfile).toBe(true);
    });
  });

  describe('followUser / unfollowUser', () => {
    it('rejects self-follow with BadRequestException', async () => {
      await expect(service.followUser(userAId, userAId)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('throws NotFoundException when target user does not exist', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(service.followUser(userAId, userBId)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('upserts follow relationship and returns updated followersCount', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: userBId });
      prisma.userFollows.upsert.mockResolvedValue({});
      prisma.userFollows.count.mockResolvedValue(341);

      const result = await service.followUser(userAId, userBId);

      expect(prisma.userFollows.upsert).toHaveBeenCalledTimes(1);
      expect(result).toEqual({
        targetUserId: userBId,
        isFollowing: true,
        followersCount: 341,
      });
    });

    it('removes follow relationship on unfollow and returns updated followersCount', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: userBId });
      prisma.userFollows.deleteMany.mockResolvedValue({ count: 1 });
      prisma.userFollows.count.mockResolvedValue(340);

      const result = await service.unfollowUser(userAId, userBId);

      expect(prisma.userFollows.deleteMany).toHaveBeenCalledWith({
        where: { followerId: userAId, followingId: userBId },
      });
      expect(result).toEqual({
        targetUserId: userBId,
        isFollowing: false,
        followersCount: 340,
      });
    });
  });

  describe('getFollowers / getFollowing', () => {
    it('returns paginated followers with viewer isFollowing flag', async () => {
      const followedAt = new Date('2026-12-12T10:00:00Z');
      prisma.user.findUnique.mockResolvedValue({ id: userBId });
      prisma.userFollows.count.mockResolvedValue(1);
      prisma.userFollows.findMany
        .mockResolvedValueOnce([
          {
            createdAt: followedAt,
            follower: {
              id: userAId,
              username: 'buyer_ardi',
              displayName: 'Ardi Buyer',
              bio: null,
              avatarUrl: null,
              coverPhotoUrl: null,
              isVerified: false,
              createdAt: followedAt,
            },
          },
        ])
        .mockResolvedValueOnce([{ followingId: userAId }]);

      const result = await service.getFollowers(
        userBId,
        { page: 1, limit: 20 },
        'viewer-1',
      );

      expect(result.items).toHaveLength(1);
      expect(result.items[0].username).toBe('buyer_ardi');
      expect(result.items[0].isFollowing).toBe(true);
      expect(result.pagination.total).toBe(1);
    });

    it('returns paginated following list', async () => {
      const followedAt = new Date('2026-12-12T10:00:00Z');
      prisma.user.findUnique.mockResolvedValue({ id: userAId });
      prisma.userFollows.count.mockResolvedValue(1);
      prisma.userFollows.findMany.mockResolvedValueOnce([
        {
          createdAt: followedAt,
          following: {
            id: userBId,
            username: 'creator_jane',
            displayName: 'Jane Creator',
            bio: 'Fashion creator',
            avatarUrl: '/images/avatar.jpg',
            coverPhotoUrl: null,
            isVerified: true,
            createdAt: followedAt,
          },
        },
      ]);

      const result = await service.getFollowing(userAId, {
        page: 1,
        limit: 20,
      });

      expect(result.items).toHaveLength(1);
      expect(result.items[0].username).toBe('creator_jane');
      expect(result.items[0].isFollowing).toBe(false);
    });
  });
});
