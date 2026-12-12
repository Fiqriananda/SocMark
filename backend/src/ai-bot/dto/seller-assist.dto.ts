import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export type SellerAssistMode = 'product_description' | 'reply_suggestion';

export class SellerAssistDto {
  @ApiProperty({
    enum: ['product_description', 'reply_suggestion'],
    description: 'Type of seller assistance requested',
    example: 'product_description',
  })
  @IsIn(['product_description', 'reply_suggestion'])
  mode!: SellerAssistMode;

  @ApiProperty({
    description: 'Key details, tone, or context for the draft',
    example: 'Heavyweight 320gsm cotton oversized tee, black, streetwear aesthetic',
  })
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  prompt!: string;

  @ApiPropertyOptional({
    description: 'Optional product title',
    example: 'Oversized Heavyweight Tee',
  })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  productTitle?: string;

  @ApiPropertyOptional({
    description: 'Optional buyer message when generating a negotiation reply',
    example: 'Can you do $32 if I buy two?',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  buyerMessage?: string;

  @ApiPropertyOptional({
    description: 'Optional minimum acceptable price for negotiation replies',
    example: 35,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  targetPrice?: number;
}
