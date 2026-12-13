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
import { CartService } from './cart.service.js';
import { AddToCartDto } from './dto/add-to-cart.dto.js';
import { UpdateCartItemDto } from './dto/update-cart-item.dto.js';

interface AuthenticatedUser {
  id: string;
  username: string;
  roles?: string[];
}

@ApiTags('Multi-Merchant Shopping Cart')
@Controller('api/v1/cart/items')
export class CartController {
  constructor(private readonly cartService: CartService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(RbacGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Add item to cart directly from video post (Zero-Click Cart)',
    description:
      'Adds product SKU to user shopping cart and tracks sourcePostId for creator sales attribution.',
  })
  @ApiResponse({
    status: 201,
    description: 'Item added to cart with updated badge counter.',
  })
  @ApiResponse({
    status: 400,
    description:
      'Product is inactive, variant is invalid, or requested quantity exceeds stock.',
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized: User authentication required.',
  })
  addItem(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: AddToCartDto,
  ) {
    return this.cartService.addItem(user.id, dto);
  }

  @Get()
  @UseGuards(RbacGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Get current user cart grouped by shop',
    description:
      'Returns cart items grouped by shop. Each item carries the live unit price, line total, variant inventoryQuantity, availability flag and sourcePostId; each shop group and the cart carry computed subtotals.',
  })
  @ApiResponse({
    status: 200,
    description:
      'Returns { cartItemCount, subtotal, shops: [{ shopId, shopName, itemCount, subtotal, items }] }.',
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized: User authentication required.',
  })
  getCart(@CurrentUser() user: AuthenticatedUser) {
    return this.cartService.getCart(user.id);
  }

  @Patch(':id')
  @UseGuards(RbacGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Update cart item quantity',
    description:
      'Sets the quantity of a cart item owned by the current user. Quantity must be at least 1 (use DELETE to remove an item) and cannot exceed the variant inventoryQuantity.',
  })
  @ApiParam({ name: 'id', description: 'UUID of the cart item' })
  @ApiResponse({
    status: 200,
    description: 'Quantity updated; returns the item and updated badge counter.',
  })
  @ApiResponse({
    status: 400,
    description: 'Quantity below 1, exceeds stock, or product/variant unavailable.',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({
    status: 403,
    description: 'Cart item belongs to another user.',
  })
  @ApiResponse({ status: 404, description: 'Cart item not found.' })
  updateItem(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCartItemDto,
  ) {
    return this.cartService.updateItem(user.id, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RbacGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Remove a single cart item',
    description: 'Deletes one cart item owned by the current user.',
  })
  @ApiParam({ name: 'id', description: 'UUID of the cart item' })
  @ApiResponse({
    status: 200,
    description: 'Item removed; returns updated badge counter.',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  @ApiResponse({
    status: 403,
    description: 'Cart item belongs to another user.',
  })
  @ApiResponse({ status: 404, description: 'Cart item not found.' })
  removeItem(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.cartService.removeItem(user.id, id);
  }

  @Delete()
  @HttpCode(HttpStatus.OK)
  @UseGuards(RbacGuard)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Clear the whole cart',
    description: 'Deletes every cart item of the current user.',
  })
  @ApiResponse({
    status: 200,
    description: 'Cart cleared; returns removedCount.',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized.' })
  clearCart(@CurrentUser() user: AuthenticatedUser) {
    return this.cartService.clearCart(user.id);
  }
}