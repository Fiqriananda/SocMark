import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { QueryFollowListDto } from './dto/query-follow-list.dto.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';

const PUBLIC_USER_SUMMARY_SELECT = {
  id: true,
  username: true,
  displayName: true,
  bio: true,
  avatarUrl: true,
  coverPhotoUrl: true,
  isVerified: true,
  createdAt: true,
} as const;

const PUBLIC_PROFILE_SELECT = {
  ...PUBLIC_USER_SUMMARY_SELECT,
  creatorProfile: {
    select: {
      id: true,
      contentNiche: true,
      socialLinks: true,
      portfolioUrl: true,
      status: true,
      createdAt: true,
    },
  },
  shop: {
    select: {
      id: true,
      shopName: true,
      slug: true,
      description: true,
      logoUrl: true,
      bannerUrl: true,
      ratingAvg: true,
      reviewCount: true,
    },
  },
  posts: {
    orderBy: { createdAt: 'desc' as const },
    take: 24,
    select: {
      id: true,
      caption: true,
      mediaType: true,
      mediaUrl: true,
      thumbnailUrl: true,
      status: true,
      likesCount: true,
      commentsCount: true,
      sharesCount: true,
      createdAt: true,
    },
  },
  _count: {
    select: {
      followers: true,
      following: true,
      posts: true,
    },
  },
} as const;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  private async buildProfileResponse(
    user: {
      id: string;
      username: string;
      displayName: string;
      bio: string | null;
      avatarUrl: string | null;
      coverPhotoUrl: string | null;
      isVerified: boolean;
      createdAt: Date;
      creatorProfile: {
        id: string;
        contentNiche: string[];
        socialLinks: unknown;
        portfolioUrl: string | null;
        status: string;
        createdAt: Date;
      } | null;
      shop: {
        id: string;
        shopName: string;
        slug: string;
        description: string | null;
        logoUrl: string | null;
        bannerUrl: string | null;
        ratingAvg: unknown;
        reviewCount: number | null;
      } | null;
      posts: Array<{
        id: string;
        caption: string | null;
        mediaType: string;
        mediaUrl: string;
        thumbnailUrl: string;
        status: string;
        likesCount: number | null;
        commentsCount: number | null;
        sharesCount: number | null;
        createdAt: Date;
      }>;
      _count: {
        followers: number;
        following: number;
        posts: number;
      };
    },
    viewerId?: string,
  ) {
    const [followRecord, likesAggregate] = await Promise.all([
      viewerId && viewerId !== user.id
        ? this.prisma.userFollows.findUnique({
            where: {
              followerId_followingId: {
                followerId: viewerId,
                followingId: user.id,
              },
            },
            select: { followerId: true },
          })
        : Promise.resolve(null),
      this.prisma.post.aggregate({
        where: { userId: user.id },
        _sum: { likesCount: true },
      }),
    ]);

    const isFollowing = Boolean(followRecord);
    const totalLikes = likesAggregate._sum.likesCount ?? 0;

    return {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      bio: user.bio,
      avatarUrl: user.avatarUrl,
      coverPhotoUrl: user.coverPhotoUrl,
      isVerified: user.isVerified,
      createdAt: user.createdAt,
      followersCount: user._count.followers,
      followingCount: user._count.following,
      postsCount: user._count.posts,
      totalLikes,
      isFollowing,
      isOwnProfile: viewerId === user.id,
      creatorProfile: user.creatorProfile,
      shop: user.shop
        ? {
            ...user.shop,
            ratingAvg:
              user.shop.ratingAvg !== null && user.shop.ratingAvg !== undefined
                ? Number(user.shop.ratingAvg)
                : null,
          }
        : null,
      posts: user.posts.map((post) => ({
        id: post.id,
        caption: post.caption,
        mediaType: post.mediaType,
        mediaUrl: post.mediaUrl,
        thumbnailUrl: post.thumbnailUrl,
        status: post.status,
        likesCount: post.likesCount ?? 0,
        commentsCount: post.commentsCount ?? 0,
        sharesCount: post.sharesCount ?? 0,
        createdAt: post.createdAt,
      })),
    };
  }

  async getMyProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: PUBLIC_PROFILE_SELECT,
    });

    if (!user) {
      throw new NotFoundException('User profile not found.');
    }

    return this.buildProfileResponse(user, userId);
  }

  async getPublicProfile(username: string, viewerId?: string) {
    const normalized = username.trim();
    if (!normalized) {
      throw new BadRequestException('Username is required.');
    }

    const user = await this.prisma.user.findUnique({
      where: { username: normalized },
      select: PUBLIC_PROFILE_SELECT,
    });

    if (!user) {
      throw new NotFoundException(`User "${normalized}" not found.`);
    }

    return this.buildProfileResponse(user, viewerId);
  }

  async updateMyProfile(userId: string, dto: UpdateProfileDto) {
    const data: {
      displayName?: string;
      bio?: string | null;
      avatarUrl?: string | null;
      coverPhotoUrl?: string | null;
    } = {};

    if (dto.displayName !== undefined) {
      const trimmedName = dto.displayName.trim();
      if (trimmedName.length < 2) {
        throw new BadRequestException(
          'displayName must be at least 2 characters.',
        );
      }
      data.displayName = trimmedName;
    }
    if (dto.bio !== undefined) {
      data.bio = dto.bio === null ? null : dto.bio.trim();
    }
    if (dto.avatarUrl !== undefined) {
      data.avatarUrl = dto.avatarUrl === null ? null : dto.avatarUrl.trim();
    }
    if (dto.coverPhotoUrl !== undefined) {
      data.coverPhotoUrl =
        dto.coverPhotoUrl === null ? null : dto.coverPhotoUrl.trim();
    }

    const existing = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });

    if (!existing) {
      throw new NotFoundException('User not found.');
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data,
      select: PUBLIC_PROFILE_SELECT,
    });

    return this.buildProfileResponse(updated, userId);
  }

  async followUser(followerId: string, targetUserId: string) {
    if (followerId === targetUserId) {
      throw new BadRequestException('You cannot follow yourself.');
    }

    const target = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true },
    });

    if (!target) {
      throw new NotFoundException('Target user not found.');
    }

    await this.prisma.userFollows.upsert({
      where: {
        followerId_followingId: {
          followerId,
          followingId: targetUserId,
        },
      },
      create: {
        followerId,
        followingId: targetUserId,
      },
      update: {},
    });

    const followersCount = await this.prisma.userFollows.count({
      where: { followingId: targetUserId },
    });

    return {
      targetUserId,
      isFollowing: true,
      followersCount,
    };
  }

  async unfollowUser(followerId: string, targetUserId: string) {
    if (followerId === targetUserId) {
      throw new BadRequestException('You cannot unfollow yourself.');
    }

    const target = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true },
    });

    if (!target) {
      throw new NotFoundException('Target user not found.');
    }

    await this.prisma.userFollows.deleteMany({
      where: {
        followerId,
        followingId: targetUserId,
      },
    });

    const followersCount = await this.prisma.userFollows.count({
      where: { followingId: targetUserId },
    });

    return {
      targetUserId,
      isFollowing: false,
      followersCount,
    };
  }

  private async resolveViewerFollowingSet(
    viewerId: string | undefined,
    candidateIds: string[],
  ): Promise<Set<string>> {
    if (!viewerId || candidateIds.length === 0) {
      return new Set<string>();
    }

    const rows = await this.prisma.userFollows.findMany({
      where: {
        followerId: viewerId,
        followingId: { in: candidateIds },
      },
      select: { followingId: true },
    });

    return new Set(rows.map((r) => r.followingId));
  }

  async getFollowers(
    userId: string,
    query: QueryFollowListDto,
    viewerId?: string,
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });

    if (!user) {
      throw new NotFoundException('User not found.');
    }

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const [total, rows] = await Promise.all([
      this.prisma.userFollows.count({ where: { followingId: userId } }),
      this.prisma.userFollows.findMany({
        where: { followingId: userId },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          follower: { select: PUBLIC_USER_SUMMARY_SELECT },
        },
      }),
    ]);

    const viewerFollowing = await this.resolveViewerFollowingSet(
      viewerId,
      rows.map((r) => r.follower.id),
    );

    return {
      userId,
      items: rows.map((row) => ({
        ...row.follower,
        followedAt: row.createdAt,
        isFollowing: viewerFollowing.has(row.follower.id),
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getFollowing(
    userId: string,
    query: QueryFollowListDto,
    viewerId?: string,
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });

    if (!user) {
      throw new NotFoundException('User not found.');
    }

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const [total, rows] = await Promise.all([
      this.prisma.userFollows.count({ where: { followerId: userId } }),
      this.prisma.userFollows.findMany({
        where: { followerId: userId },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          following: { select: PUBLIC_USER_SUMMARY_SELECT },
        },
      }),
    ]);

    const viewerFollowing = await this.resolveViewerFollowingSet(
      viewerId,
      rows.map((r) => r.following.id),
    );

    return {
      userId,
      items: rows.map((row) => ({
        ...row.following,
        followedAt: row.createdAt,
        isFollowing: viewerFollowing.has(row.following.id),
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }
}
