import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ActiveRole, CurrentUser } from '../common/decorators/active-role.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { OptionalAuthGuard } from '../common/guards/optional-auth.guard.js';
import { RbacGuard } from '../common/guards/rbac.guard.js';
import { CreateCommentDto } from './dto/create-comment.dto.js';
import { CreatePostDto } from './dto/create-post.dto.js';
import { QueryCommentsDto } from './dto/query-comments.dto.js';
import { PostsService } from './posts.service.js';

interface AuthenticatedUser {
  id: string;
  username: string;
  roles?: string[];
}

@ApiTags('Shoppable Content & Posts')
@Controller('api/v1/posts')
export class PostsController {
  constructor(private readonly postsService: PostsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(RbacGuard)
  @Roles('REGULAR_USER', 'CONTENT_CREATOR', 'MERCHANT', 'ADMIN')
  @ApiBearerAuth('JWT-auth')
  @ApiHeader({
    name: 'X-Active-Role',
    description: 'Active role (REGULAR_USER, CONTENT_CREATOR, MERCHANT, or ADMIN)',
    required: false,
    example: 'REGULAR_USER',
  })
  @ApiOperation({
    summary: 'Publish a new feed post (creator affiliate or merchant may attach product pins)',
    description:
      'Creates a new feed post. Authenticated users can publish media posts; CONTENT_CREATOR and MERCHANT active roles may attach productTags.',
  })
  @ApiResponse({
    status: 201,
    description: 'Post and product pins successfully published.',
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid input or tagged product is not active.',
  })
  @ApiResponse({
    status: 403,
    description: 'Forbidden: Only CONTENT_CREATOR or MERCHANT may tag products or insufficient role permissions.',
  })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @ActiveRole() activeRole: string,
    @Body() dto: CreatePostDto,
  ) {
    return this.postsService.create(user.id, dto, activeRole);
  }

  @Get(':id')
  @UseGuards(OptionalAuthGuard)
  @ApiOperation({
    summary: 'Get a single post with author, metrics, and tagged products',
    description: 'Returns a single post detail for dedicated post pages.',
  })
  @ApiParam({ name: 'id', description: 'UUID of the post' })
  @ApiResponse({ status: 200, description: 'Post detail returned.' })
  @ApiResponse({ status: 404, description: 'Post not found.' })
  getPostById(
    @Param('id', ParseUUIDPipe) postId: string,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    return this.postsService.getPostById(postId, user?.id);
  }

  @Get(':postId/products/:productId/quick-view')
  @UseGuards(OptionalAuthGuard)
  @ApiOperation({
    summary: 'Get product quick-view details from a video tag pin',
    description:
      'Provides SKU variants, real-time stock, and store details for zero-click bottom-sheet purchase. Records TAG_CLICK attribution telemetry.',
  })
  @ApiParam({ name: 'postId', description: 'UUID of the source post' })
  @ApiParam({ name: 'productId', description: 'UUID of the tagged product' })
  @ApiResponse({
    status: 200,
    description: 'Returns product details, variants, and store info.',
  })
  @ApiResponse({
    status: 404,
    description: 'Product not found or currently inactive.',
  })
  getQuickView(
    @Param('postId') postId: string,
    @Param('productId') productId: string,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    return this.postsService.getQuickView(postId, productId, user?.id);
  }

  @Post(':id/like')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RbacGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Toggle like on a post',
    description: 'Likes or unlikes a post for the authenticated user and updates like count.',
  })
  @ApiParam({ name: 'id', description: 'UUID of the post' })
  @ApiResponse({
    status: 200,
    description: 'Like status toggled successfully.',
  })
  toggleLike(
    @Param('id') postId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.postsService.toggleLike(user.id, postId);
  }

  @Get(':id/comments')
  @UseGuards(OptionalAuthGuard)
  @ApiOperation({
    summary: 'List comments of a post',
    description:
      'Public, cursor-paginated list of top-level comments (newest first) with nested replies (oldest first) and author info. Send a Bearer token to get the isAuthor flag.',
  })
  @ApiParam({ name: 'id', description: 'UUID of the post' })
  @ApiResponse({
    status: 200,
    description:
      'Returns { data, totalCount, nextCursor, hasMore } where each comment has author and replies.',
  })
  @ApiResponse({ status: 404, description: 'Post not found.' })
  getComments(
    @Param('id', ParseUUIDPipe) postId: string,
    @Query() query: QueryCommentsDto,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    return this.postsService.getComments(postId, query, user?.id);
  }

  @Post(':id/comments')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(RbacGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Create a comment or reply',
    description:
      'Creates a comment on a post (or a reply when parentCommentId is set) and increments the post commentsCount in the same transaction.',
  })
  @ApiParam({ name: 'id', description: 'UUID of the post' })
  @ApiResponse({
    status: 201,
    description: 'Comment created; returns the comment and updated commentsCount.',
  })
  @ApiResponse({ status: 400, description: 'Invalid or empty content.' })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({ status: 404, description: 'Post or parent comment not found.' })
  createComment(
    @Param('id', ParseUUIDPipe) postId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateCommentDto,
  ) {
    return this.postsService.createComment(user.id, postId, dto);
  }

  @Delete(':id/comments/:commentId')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RbacGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiHeader({
    name: 'X-Active-Role',
    description: 'Send ADMIN to delete comments written by other users',
    required: false,
    example: 'ADMIN',
  })
  @ApiOperation({
    summary: 'Delete a comment',
    description:
      'Deletes a comment (and its replies) and decrements the post commentsCount in the same transaction. Only the comment author or a user whose active role is ADMIN may delete.',
  })
  @ApiParam({ name: 'id', description: 'UUID of the post' })
  @ApiParam({ name: 'commentId', description: 'UUID of the comment' })
  @ApiResponse({
    status: 200,
    description: 'Comment deleted; returns deletedCount and updated commentsCount.',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({
    status: 403,
    description: 'Only the author or an ADMIN can delete this comment.',
  })
  @ApiResponse({ status: 404, description: 'Post or comment not found.' })
  deleteComment(
    @Param('id', ParseUUIDPipe) postId: string,
    @Param('commentId', ParseUUIDPipe) commentId: string,
    @CurrentUser() user: AuthenticatedUser,
    @ActiveRole() activeRole: string,
  ) {
    return this.postsService.deleteComment(
      user.id,
      activeRole === 'ADMIN',
      postId,
      commentId,
    );
  }
}