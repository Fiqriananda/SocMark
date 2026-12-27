import {
  Body,
  Controller,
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
import { RbacGuard } from '../common/guards/rbac.guard.js';
import { ChatService } from './chat.service.js';
import { CreateConversationDto } from './dto/create-conversation.dto.js';
import { QueryMessagesDto } from './dto/query-messages.dto.js';
import { RespondOfferDto } from './dto/respond-offer.dto.js';
import { SendMessageDto } from './dto/send-message.dto.js';

interface AuthenticatedUser {
  id: string;
  username: string;
  roles?: string[];
}

@ApiTags('Direct Messaging & Offers')
@Controller('api/v1')
@UseGuards(RbacGuard)
@ApiBearerAuth('JWT-auth')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Get('conversations')
  @ApiOperation({
    summary: 'List conversations for the authenticated user',
    description:
      'Returns all direct message conversations ordered by latest activity, including partner profile, associated product preview, and latest message.',
  })
  @ApiResponse({
    status: 200,
    description: 'Conversation list retrieved successfully.',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  listConversations(@CurrentUser() user: AuthenticatedUser) {
    return this.chatService.listConversations(user.id);
  }

  @Post('conversations')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Create or resume a conversation with another user',
    description:
      'Creates a new conversation between the current user and recipientId (with optional associatedProductId), or returns the existing thread.',
  })
  @ApiResponse({
    status: 201,
    description: 'Conversation created or retrieved successfully.',
  })
  @ApiResponse({ status: 400, description: 'Invalid input or self-chat attempt.' })
  @ApiResponse({ status: 404, description: 'Recipient or product not found.' })
  createConversation(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateConversationDto,
  ) {
    return this.chatService.createOrGetConversation(user.id, dto);
  }

  @Get('conversations/:id/messages')
  @ApiOperation({
    summary: 'Get paginated message history for a conversation',
    description:
      'Returns messages in chronological order for a conversation. Restricted to conversation participants.',
  })
  @ApiParam({ name: 'id', description: 'Conversation UUID' })
  @ApiResponse({
    status: 200,
    description: 'Paginated messages retrieved successfully.',
  })
  @ApiResponse({
    status: 403,
    description: 'Forbidden: User is not a participant in this conversation.',
  })
  @ApiResponse({ status: 404, description: 'Conversation not found.' })
  getMessages(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) conversationId: string,
    @Query() query: QueryMessagesDto,
  ) {
    return this.chatService.getMessages(user.id, conversationId, query);
  }

  @Post('conversations/:id/messages')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Send a text message, attachment, or price bargain offer',
    description:
      'Appends a message or pending price offer to the conversation and bumps conversation activity timestamp.',
  })
  @ApiParam({ name: 'id', description: 'Conversation UUID' })
  @ApiResponse({
    status: 201,
    description: 'Message or offer sent successfully.',
  })
  @ApiResponse({
    status: 400,
    description: 'Empty message or invalid offerAmount.',
  })
  @ApiResponse({
    status: 403,
    description: 'Forbidden: User is not a participant in this conversation.',
  })
  @ApiResponse({ status: 404, description: 'Conversation not found.' })
  sendMessage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) conversationId: string,
    @Body() dto: SendMessageDto,
  ) {
    return this.chatService.sendMessage(user.id, conversationId, dto);
  }

  @Patch('messages/:id/offer')
  @ApiOperation({
    summary: 'Accept or decline a pending price bargain offer',
    description:
      'Allows only the receiving party (not the offer sender) to accept or decline a pending offer.',
  })
  @ApiParam({ name: 'id', description: 'Offer message UUID' })
  @ApiResponse({
    status: 200,
    description: 'Offer status updated successfully.',
  })
  @ApiResponse({
    status: 400,
    description: 'Message is not an offer or has already been resolved.',
  })
  @ApiResponse({
    status: 403,
    description:
      'Forbidden: Only the offer recipient can accept or decline this offer.',
  })
  @ApiResponse({ status: 404, description: 'Message not found.' })
  respondToOffer(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) messageId: string,
    @Body() dto: RespondOfferDto,
  ) {
    return this.chatService.respondToOffer(user.id, messageId, dto);
  }
}
