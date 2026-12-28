import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { RbacGuard } from '../common/guards/rbac.guard.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { CurrentUser } from '../common/decorators/active-role.decorator.js';
import { UpdateShopDto } from './dto/update-shop.dto.js';
import { RbacService } from './rbac.service.js';

@Controller('api/v1')
@UseGuards(RbacGuard)
export class ProtectedSampleController {
  constructor(private readonly rbacService: RbacService) {}

  @Get('merchant/dashboard')
  @Roles('MERCHANT')
  getMerchantDashboard(@CurrentUser() user: { id: string }) {
    return this.rbacService.getMerchantDashboard(user.id);
  }

  @Patch('merchant/shop')
  @Roles('MERCHANT')
  updateMerchantShop(
    @CurrentUser() user: { id: string },
    @Body() dto: UpdateShopDto,
  ) {
    return this.rbacService.updateMerchantShop(user.id, dto);
  }

  @Get('creator/dashboard')
  @Roles('CONTENT_CREATOR')
  getCreatorDashboard(@CurrentUser() user: { id: string }) {
    return this.rbacService.getCreatorDashboard(user.id);
  }
}
