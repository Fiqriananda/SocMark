import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../common/decorators/active-role.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { OptionalAuthGuard } from '../common/guards/optional-auth.guard.js';
import { RbacGuard } from '../common/guards/rbac.guard.js';
import { AiBotService } from './ai-bot.service.js';
import { ChatBotDto } from './dto/chat-bot.dto.js';
import { RecommendProductsDto } from './dto/recommend-products.dto.js';
import { SellerAssistDto } from './dto/seller-assist.dto.js';

interface AuthenticatedUser {
  id: string;
  username: string;
  roles?: string[];
}

@ApiTags('AI Assistant Bot')
@Throttle({ default: { limit: 20, ttl: 60_000 } })
@Controller('api/v1/ai-bot')
export class AiBotController {
  constructor(private readonly aiBotService: AiBotService) {}

  @Post('chat')
  @HttpCode(HttpStatus.OK)
  @UseGuards(OptionalAuthGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Chat with the SocMark AI Shopping & Escrow Assistant',
    description:
      'Answers shopping and escrow questions grounded in live database products and, when authenticated, the current user orders.',
  })
  @ApiResponse({
    status: 200,
    description: 'AI assistant reply with grounded product and order context.',
  })
  chat(@Body() dto: ChatBotDto, @CurrentUser() user?: AuthenticatedUser) {
    return this.aiBotService.chat(dto, user?.id);
  }

  @Post('recommend')
  @HttpCode(HttpStatus.OK)
  @UseGuards(OptionalAuthGuard)
  @ApiOperation({
    summary: 'Get AI-powered product recommendations from active catalog',
    description:
      'Filters active database products by query, price range, and category and returns verified product records with AI reasoning.',
  })
  @ApiResponse({
    status: 200,
    description: 'Verified active product recommendations and reasoning.',
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid query or price range.',
  })
  recommend(@Body() dto: RecommendProductsDto) {
    return this.aiBotService.recommend(dto);
  }

  @Post('seller-assist')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RbacGuard)
  @Roles('MERCHANT', 'CONTENT_CREATOR')
  @ApiBearerAuth('JWT-auth')
  @ApiHeader({
    name: 'X-Active-Role',
    description: 'Active role required (MERCHANT or CONTENT_CREATOR)',
    required: false,
    example: 'MERCHANT',
  })
  @ApiOperation({
    summary: 'Generate product description or buyer negotiation reply draft',
    description:
      'Accessible only by MERCHANT or CONTENT_CREATOR roles to draft product copy or negotiation responses.',
  })
  @ApiResponse({
    status: 200,
    description: 'Generated draft text.',
  })
  @ApiResponse({
    status: 403,
    description: 'Forbidden: Insufficient role permissions.',
  })
  sellerAssist(@Body() dto: SellerAssistDto) {
    return this.aiBotService.sellerAssist(dto);
  }
}
