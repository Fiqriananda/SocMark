import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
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
import { CurrentUser } from '../common/decorators/active-role.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { RbacGuard } from '../common/guards/rbac.guard.js';
import { AdminService } from './admin.service.js';
import { ListAdminUsersDto } from './dto/list-admin-users.dto.js';
import { ListKycDto } from './dto/list-kyc.dto.js';
import { ResolveDisputeDto } from './dto/resolve-dispute.dto.js';
import { ReviewKycDto } from './dto/review-kyc.dto.js';
import { UpdateUserRolesDto } from './dto/update-user-roles.dto.js';
import { UpdateUserStatusDto } from './dto/update-user-status.dto.js';

interface AuthenticatedAdmin {
  id: string;
}

@ApiTags('Admin')
@ApiBearerAuth('JWT-auth')
@ApiHeader({
  name: 'X-Active-Role',
  description: 'Must be set to ADMIN',
  required: false,
  example: 'ADMIN',
})
@Controller('api/v1/admin')
@UseGuards(RbacGuard)
@Roles('ADMIN')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('users')
  @ApiOperation({ summary: 'List paginated platform users with search and role/status filters' })
  @ApiResponse({ status: 200, description: 'Paginated user list returned' })
  @ApiResponse({ status: 403, description: 'Forbidden — ADMIN role required' })
  listUsers(@Query() query: ListAdminUsersDto) {
    return this.adminService.listUsers(query);
  }

  @Patch('users/:id/status')
  @ApiOperation({ summary: 'Update a user account status (active, suspended, pending_verification)' })
  @ApiParam({ name: 'id', description: 'User UUID' })
  @ApiResponse({ status: 200, description: 'User status updated' })
  @ApiResponse({ status: 403, description: 'Forbidden — ADMIN role required' })
  @ApiResponse({ status: 404, description: 'User not found' })
  updateUserStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserStatusDto,
  ) {
    return this.adminService.updateUserStatus(id, dto);
  }

  @Patch('users/:id/roles')
  @ApiOperation({ summary: 'Grant or revoke user roles in user_roles' })
  @ApiParam({ name: 'id', description: 'User UUID' })
  @ApiResponse({ status: 200, description: 'User roles updated' })
  @ApiResponse({ status: 400, description: 'Invalid role IDs or empty grant/revoke payload' })
  @ApiResponse({ status: 403, description: 'Forbidden — ADMIN role required' })
  @ApiResponse({ status: 404, description: 'User not found' })
  updateUserRoles(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserRolesDto,
  ) {
    return this.adminService.updateUserRoles(id, dto);
  }

  @Get('kyc')
  @ApiOperation({ summary: 'List Merchant KYC applications filtered by status' })
  @ApiResponse({ status: 200, description: 'Paginated KYC applications returned' })
  @ApiResponse({ status: 403, description: 'Forbidden — ADMIN role required' })
  listKyc(@Query() query: ListKycDto) {
    return this.adminService.listKyc(query);
  }

  @Patch('kyc/:id/review')
  @ApiOperation({
    summary: 'Approve or reject a pending Merchant KYC application',
    description:
      'On approval, atomically activates MERCHANT role in user_roles and provisions the user Shop record.',
  })
  @ApiParam({ name: 'id', description: 'MerchantKyc UUID' })
  @ApiResponse({ status: 200, description: 'Merchant KYC reviewed successfully' })
  @ApiResponse({ status: 400, description: 'Missing rejectionReason when rejecting' })
  @ApiResponse({ status: 403, description: 'Forbidden — ADMIN role required' })
  @ApiResponse({ status: 404, description: 'KYC application not found' })
  @ApiResponse({ status: 409, description: 'KYC application already reviewed' })
  reviewKyc(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() admin: AuthenticatedAdmin,
    @Body() dto: ReviewKycDto,
  ) {
    return this.adminService.reviewKyc(id, admin.id, dto);
  }

  @Patch('orders/:id/resolve-dispute')
  @ApiOperation({
    summary: 'Resolve a disputed order via buyer refund or escrow release to seller',
  })
  @ApiParam({ name: 'id', description: 'Order UUID' })
  @ApiResponse({ status: 200, description: 'Dispute resolved successfully' })
  @ApiResponse({ status: 400, description: 'Order is not in disputed status' })
  @ApiResponse({ status: 403, description: 'Forbidden — ADMIN role required' })
  @ApiResponse({ status: 404, description: 'Order not found' })
  resolveDispute(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveDisputeDto,
  ) {
    return this.adminService.resolveDispute(id, dto);
  }

  @Get('stats')
  @ApiOperation({ summary: 'Get platform summary statistics for the Admin dashboard' })
  @ApiResponse({ status: 200, description: 'Platform stats returned' })
  @ApiResponse({ status: 403, description: 'Forbidden — ADMIN role required' })
  getPlatformStats() {
    return this.adminService.getPlatformStats();
  }

  @Get('overview')
  @ApiOperation({ summary: 'Get Master Admin command center overview including shops, 7-day trend, and disputes' })
  @ApiResponse({ status: 200, description: 'Master Admin overview returned' })
  @ApiResponse({ status: 403, description: 'Forbidden — ADMIN role required' })
  getMasterOverview() {
    return this.adminService.getMasterOverview();
  }
}
