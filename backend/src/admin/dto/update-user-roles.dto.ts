import { ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayUnique, IsArray, IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateUserRolesDto {
  @ApiPropertyOptional({
    type: [String],
    example: ['ADMIN'],
    description: 'Role IDs to grant or activate in user_roles',
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  @MaxLength(50, { each: true })
  grant?: string[];

  @ApiPropertyOptional({
    type: [String],
    example: ['CONTENT_CREATOR'],
    description: 'Role IDs to revoke in user_roles',
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  @MaxLength(50, { each: true })
  revoke?: string[];
}
