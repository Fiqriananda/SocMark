import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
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
import { CheckoutService } from './checkout.service.js';
import { CreateCheckoutDto } from './dto/create-checkout.dto.js';
import { PayCheckoutOrderDto } from './dto/pay-checkout-order.dto.js';
import { PreviewCheckoutDto } from './dto/preview-checkout.dto.js';

interface AuthenticatedUser {
  id: string;
  username: string;
  roles?: string[];
}

@ApiTags('Checkout')
@ApiBearerAuth('JWT-auth')
@UseGuards(RbacGuard)
@Controller('api/v1/checkout')
export class CheckoutController {
  constructor(private readonly checkoutService: CheckoutService) {}

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Preview multi-shop checkout breakdown',
    description:
      'Calculates subtotal, shipping fee, escrow platform fee, tax, and total grouped by shop from the user cart or explicit items.',
  })
  @ApiResponse({
    status: 200,
    description: 'Checkout summary grouped by shop.',
  })
  @ApiResponse({
    status: 400,
    description: 'Cart is empty or product/variant is unavailable.',
  })
  preview(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: PreviewCheckoutDto,
  ) {
    return this.checkoutService.preview(user.id, dto);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Execute atomic multi-shop checkout and initialize escrow',
    description:
      'Atomically validates and decrements variant inventory, splits orders per shop, initializes EscrowTransaction records, and clears checked-out cart items.',
  })
  @ApiResponse({
    status: 201,
    description: 'Orders and initial escrow transactions created.',
  })
  @ApiResponse({
    status: 400,
    description: 'Insufficient stock, empty cart, or invalid checkout payload.',
  })
  createCheckout(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateCheckoutDto,
  ) {
    return this.checkoutService.createCheckout(user.id, dto);
  }

  @Post(':orderId/pay')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Confirm escrow payment for a pending order',
    description:
      'Transitions a pending_payment order to paid and moves its EscrowTransaction to in_escrow with a 48-hour payout release window.',
  })
  @ApiParam({ name: 'orderId', description: 'UUID of the order to pay' })
  @ApiResponse({
    status: 200,
    description: 'Payment confirmed and funds secured in escrow.',
  })
  @ApiResponse({
    status: 400,
    description: 'Order is not in pending_payment status.',
  })
  @ApiResponse({
    status: 403,
    description: 'Forbidden: Order belongs to another user.',
  })
  @ApiResponse({
    status: 404,
    description: 'Order not found.',
  })
  @ApiResponse({
    status: 409,
    description: 'Conflict: Order payment status changed concurrently.',
  })
  payOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: PayCheckoutOrderDto,
  ) {
    return this.checkoutService.payOrder(user.id, orderId, dto);
  }
}
