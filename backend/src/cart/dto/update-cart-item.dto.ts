import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';

export class UpdateCartItemDto {
  @ApiProperty({
    example: 3,
    minimum: 1,
    description:
      'New absolute quantity for the cart item. Must be at least 1 and cannot exceed the variant stock; use DELETE to remove an item.',
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  quantity: number;
}