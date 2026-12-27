import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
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
import { RbacGuard } from '../common/guards/rbac.guard.js';
import { DisputeOrderDto } from './dto/dispute-order.dto.js';
import { ListOrdersDto } from './dto/list-orders.dto.js';
import { ShipOrderDto } from './dto/ship-order.dto.js';
import {
  BulkUpdateOrderStatusDto,
  UpdateOrderStatusDto,
} from './dto/update-order-status.dto.js';
import { OrdersService } from './orders.service.js';

interface AuthenticatedUser {
  id: string;
  username?: string;
  roles?: string[];
}

@ApiTags('Orders & Escrow Lifecycle')
@ApiBearerAuth('JWT-auth')
@UseGuards(RbacGuard)
@Controller('api/v1/orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  @ApiHeader({
    name: 'X-Active-Role',
    description:
      'Active role context. Use MERCHANT to view shop orders; otherwise lists orders for the authenticated buyer.',
    required: false,
    example: 'REGULAR_USER',
  })
  @ApiOperation({
    summary: 'List orders for authenticated buyer or merchant shop',
    description:
      'Returns paginated orders with items, shop info, escrow status, and tracking timeline. Supports optional status filtering.',
  })
  @ApiResponse({
    status: 200,
    description: 'Paginated list of orders.',
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized: Missing or invalid JWT token.',
  })
  listOrders(
    @CurrentUser() user: AuthenticatedUser,
    @ActiveRole() activeRole: string,
    @Query() query: ListOrdersDto,
  ) {
    return this.ordersService.listOrders(user.id, activeRole, query);
  }

  @Get(':id')
  @ApiParam({
    name: 'id',
    description: 'Order UUID or unique orderNumber (e.g. SOC-2026-9081)',
  })
  @ApiOperation({
    summary: 'Get order detail and courier tracking info',
    description:
      'Returns full order detail, items, escrow transaction, and tracking timeline. Restricted to the order buyer, shop owner, or ADMIN.',
  })
  @ApiResponse({
    status: 200,
    description: 'Full order details and tracking info.',
  })
  @ApiResponse({
    status: 403,
    description: 'Forbidden: User does not own this order.',
  })
  @ApiResponse({
    status: 404,
    description: 'Order not found.',
  })
  getOrderById(
    @CurrentUser() user: AuthenticatedUser,
    @ActiveRole() activeRole: string,
    @Param('id') id: string,
  ) {
    return this.ordersService.getOrderById(user.id, activeRole, id);
  }

  @Patch('bulk-status')
  @Roles('MERCHANT')
  @ApiHeader({
    name: 'X-Active-Role',
    description: 'Active role must be MERCHANT',
    required: true,
    example: 'MERCHANT',
  })
  @ApiOperation({
    summary: 'Bulk update status for multiple shop orders',
  })
  bulkUpdateOrderStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: BulkUpdateOrderStatusDto,
  ) {
    return this.ordersService.bulkUpdateOrderStatus(user.id, dto);
  }

  @Patch(':id/status')
  @Roles('MERCHANT')
  @ApiHeader({
    name: 'X-Active-Role',
    description: 'Active role must be MERCHANT',
    required: true,
    example: 'MERCHANT',
  })
  @ApiParam({
    name: 'id',
    description: 'Order UUID or unique orderNumber',
  })
  @ApiOperation({
    summary: 'Update order lifecycle status for a shop order',
  })
  updateOrderStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateOrderStatusDto,
  ) {
    return this.ordersService.updateOrderStatus(user.id, id, dto);
  }

  @Patch(':id/ship')
  @Roles('MERCHANT')
  @ApiHeader({
    name: 'X-Active-Role',
    description: 'Active role must be MERCHANT',
    required: true,
    example: 'MERCHANT',
  })
  @ApiParam({
    name: 'id',
    description: 'Order UUID or unique orderNumber',
  })
  @ApiOperation({
    summary: 'Update courier tracking and mark order as shipped',
    description:
      'Updates shippingCarrier and trackingNumber and transitions order status from paid or processing to shipped. Restricted to the owning merchant.',
  })
  @ApiResponse({
    status: 200,
    description: 'Order marked as shipped with courier tracking.',
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid status transition or validation error.',
  })
  @ApiResponse({
    status: 403,
    description: 'Forbidden: Requires MERCHANT role and shop ownership.',
  })
  @ApiResponse({
    status: 404,
    description: 'Order not found.',
  })
  @ApiResponse({
    status: 409,
    description: 'Conflict: Order status changed concurrently.',
  })
  shipOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: ShipOrderDto,
  ) {
    return this.ordersService.shipOrder(user.id, id, dto);
  }

  @Post(':id/confirm-delivery')
  @HttpCode(HttpStatus.OK)
  @Roles('REGULAR_USER', 'CONTENT_CREATOR')
  @ApiHeader({
    name: 'X-Active-Role',
    description: 'Active buyer role (REGULAR_USER or CONTENT_CREATOR)',
    required: false,
    example: 'REGULAR_USER',
  })
  @ApiParam({
    name: 'id',
    description: 'Order UUID or unique orderNumber',
  })
  @ApiOperation({
    summary: 'Confirm order delivery and release escrow funds',
    description:
      'Transitions a shipped or delivered order to completed and updates EscrowTransaction to released_to_seller.',
  })
  @ApiResponse({
    status: 200,
    description: 'Order completed and escrow payment released to seller.',
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid order status for delivery confirmation.',
  })
  @ApiResponse({
    status: 403,
    description: 'Forbidden: Only the order buyer can confirm delivery.',
  })
  @ApiResponse({
    status: 404,
    description: 'Order not found.',
  })
  @ApiResponse({
    status: 409,
    description: 'Conflict: Order status changed concurrently.',
  })
  confirmDelivery(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.ordersService.confirmDelivery(user.id, id);
  }

  @Post(':id/dispute')
  @HttpCode(HttpStatus.OK)
  @Roles('REGULAR_USER', 'CONTENT_CREATOR')
  @ApiHeader({
    name: 'X-Active-Role',
    description: 'Active buyer role (REGULAR_USER or CONTENT_CREATOR)',
    required: false,
    example: 'REGULAR_USER',
  })
  @ApiParam({
    name: 'id',
    description: 'Order UUID or unique orderNumber',
  })
  @ApiOperation({
    summary: 'Raise an order dispute and hold escrow release',
    description:
      'Validates dispute reason (10–1000 chars), transitions order status to disputed, and holds escrow payout release.',
  })
  @ApiResponse({
    status: 200,
    description: 'Dispute submitted and escrow release held.',
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid order status or invalid dispute reason.',
  })
  @ApiResponse({
    status: 403,
    description: 'Forbidden: Only the order buyer can raise a dispute.',
  })
  @ApiResponse({
    status: 404,
    description: 'Order not found.',
  })
  @ApiResponse({
    status: 409,
    description: 'Conflict: Order status changed concurrently.',
  })
  disputeOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: DisputeOrderDto,
  ) {
    return this.ordersService.disputeOrder(user.id, id, dto);
  }
}
