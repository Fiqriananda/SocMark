import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { AccountStatus } from '../../generated/prisma/enums.js';

export class UpdateUserStatusDto {
  @ApiProperty({
    enum: AccountStatus,
    example: AccountStatus.suspended,
    description: 'New account status for the user',
  })
  @IsEnum(AccountStatus)
  status!: AccountStatus;
}
