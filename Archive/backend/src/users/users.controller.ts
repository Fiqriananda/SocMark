import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/active-role.decorator.js';
import { OptionalAuthGuard } from '../common/guards/optional-auth.guard.js';
import { RbacGuard } from '../common/guards/rbac.guard.js';
import { QueryFollowListDto } from './dto/query-follow-list.dto.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';
import { UsersService } from './users.service.js';

interface AuthenticatedUser {
  id: string;
  username: string;
  roles?: string[];
}

@ApiTags('User Profiles & Social Graph')
@Controller('api/v1/users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  @UseGuards(RbacGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Get authenticated user profile',
    description:
      'Returns the currently authenticated user profile, social counters, creator profile, shop info, and recent posts.',
  })
  @ApiResponse({ status: 200, description: 'User profile retrieved.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  getMyProfile(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.getMyProfile(user.id);
  }

  @Patch('me')
  @UseGuards(RbacGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Update authenticated user profile',
    description:
      'Updates displayName, bio, avatarUrl, and/or coverPhotoUrl for the authenticated user.',
  })
  @ApiResponse({ status: 200, description: 'Profile updated successfully.' })
  @ApiResponse({ status: 400, description: 'Validation error.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  updateMyProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.usersService.updateMyProfile(user.id, dto);
  }

  @Post(':id/follow')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RbacGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiParam({ name: 'id', description: 'UUID of the user to follow' })
  @ApiOperation({
    summary: 'Follow a user',
    description:
      'Creates a follow relationship from the authenticated user to the target user (prevents self-follow).',
  })
  @ApiResponse({ status: 200, description: 'User followed successfully.' })
  @ApiResponse({ status: 400, description: 'Cannot follow yourself.' })
  @ApiResponse({ status: 404, description: 'Target user not found.' })
  followUser(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) targetUserId: string,
  ) {
    return this.usersService.followUser(user.id, targetUserId);
  }

  @Delete(':id/follow')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RbacGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiParam({ name: 'id', description: 'UUID of the user to unfollow' })
  @ApiOperation({
    summary: 'Unfollow a user',
    description:
      'Removes the follow relationship between the authenticated user and the target user.',
  })
  @ApiResponse({ status: 200, description: 'User unfollowed successfully.' })
  @ApiResponse({ status: 400, description: 'Cannot unfollow yourself.' })
  @ApiResponse({ status: 404, description: 'Target user not found.' })
  unfollowUser(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) targetUserId: string,
  ) {
    return this.usersService.unfollowUser(user.id, targetUserId);
  }

  @Get(':id/followers')
  @UseGuards(OptionalAuthGuard)
  @ApiParam({ name: 'id', description: 'Target user UUID' })
  @ApiOperation({
    summary: 'List paginated followers of a user',
    description:
      'Returns paginated public user summaries for users following the target user.',
  })
  @ApiResponse({ status: 200, description: 'Followers list retrieved.' })
  @ApiResponse({ status: 404, description: 'User not found.' })
  getFollowers(
    @Param('id', new ParseUUIDPipe()) userId: string,
    @Query() query: QueryFollowListDto,
    @CurrentUser() viewer?: AuthenticatedUser,
  ) {
    return this.usersService.getFollowers(userId, query, viewer?.id);
  }

  @Get(':id/following')
  @UseGuards(OptionalAuthGuard)
  @ApiParam({ name: 'id', description: 'Target user UUID' })
  @ApiOperation({
    summary: 'List paginated users followed by a user',
    description:
      'Returns paginated public user summaries for accounts that the target user follows.',
  })
  @ApiResponse({ status: 200, description: 'Following list retrieved.' })
  @ApiResponse({ status: 404, description: 'User not found.' })
  getFollowing(
    @Param('id', new ParseUUIDPipe()) userId: string,
    @Query() query: QueryFollowListDto,
    @CurrentUser() viewer?: AuthenticatedUser,
  ) {
    return this.usersService.getFollowing(userId, query, viewer?.id);
  }

  @Get(':username')
  @UseGuards(OptionalAuthGuard)
  @ApiParam({ name: 'username', description: 'Unique username handle' })
  @ApiOperation({
    summary: 'Get public profile by username',
    description:
      'Returns safe public user profile, social stats, isFollowing flag (if authenticated), creatorProfile, shop, and recent posts.',
  })
  @ApiResponse({ status: 200, description: 'Public profile retrieved.' })
  @ApiResponse({ status: 404, description: 'User not found.' })
  getPublicProfile(
    @Param('username') username: string,
    @CurrentUser() viewer?: AuthenticatedUser,
  ) {
    return this.usersService.getPublicProfile(username, viewer?.id);
  }
}
