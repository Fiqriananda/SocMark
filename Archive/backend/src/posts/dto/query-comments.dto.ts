import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';

export class QueryCommentsDto {
  @ApiPropertyOptional({
    description:
      'ID of the last top-level comment from the previous page (use nextCursor from the previous response)',
    example: '7b39a3f2-8924-4d87-b9fa-9467d532a890',
  })
  @IsOptional()
  @IsUUID()
  cursor?: string;

  @ApiPropertyOptional({
    description: 'Number of top-level comments to fetch (default: 10, max: 50)',
    default: 10,
    example: 10,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number = 10;
}