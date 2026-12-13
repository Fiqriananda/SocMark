import { Body, Controller, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/active-role.decorator.js';
import { RbacGuard } from '../common/guards/rbac.guard.js';
import { CheckoutService } from './checkout.service.js';
import { CheckoutPreviewDto } from './dto/checkout-preview.dto.js';
import { CreateCheckoutDto } from './dto/create-checkout.dto.js';
import { PayOrderDto } from './dto/pay-order.dto.js';

@ApiTags('Checkout')
@ApiBearerAuth('JWT-auth')
@UseGuards(RbacGuard)
@Controller('api/v1/checkout')
export class CheckoutController {
  constructor(private readonly checkoutService: CheckoutService) {}

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Preview multi-shop checkout totals grouped by shopId' })
  @ApiResponse({ status: 200, description: 'Checkout fee breakdown grouped by shop.' })
  @ApiResponse({ status: 400, description: 'Empty cart, unavailable item, or insufficient stock.' })
  preview(@CurrentUser() user: { id: string }, @Body() dto: CheckoutPreviewDto) {
    return this.checkoutService.preview(user.id, dto);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create multi-shop checkout orders with escrow transactions' })
  @ApiResponse({ status: 201, description: 'Orders and escrow transactions created.' })
  @ApiResponse({ status: 400, description: 'Validation error or insufficient stock (rolled back).' })
  checkout(@CurrentUser() user: { id: string }, @Body() dto: CreateCheckoutDto) {
    return this.checkoutService.checkout(user.id, dto);
  }

  @Post(':orderId/pay')
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: 'orderId', description: 'Order UUID or orderNumber (e.g. SOC-2026-4F9A)' })
  @ApiOperation({ summary: 'Confirm payment and move order funds into escrow' })
  @ApiResponse({ status: 200, description: 'Order marked paid and escrow set to in_escrow.' })
  @ApiResponse({ status: 400, description: 'Order is not in pending_payment status.' })
  payOrder(
    @CurrentUser() user: { id: string },
    @Param('orderId') orderId: string,
    @Body() dto: PayOrderDto,
  ) {
    return this.checkoutService.payOrder(user.id, orderId, dto);
  }
}
