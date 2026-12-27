import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import type { CheckoutPaymentMethod } from './checkout-shared.dto.js';

export class PayCheckoutOrderDto {
  @ApiPropertyOptional({ enum: ['va', 'card', 'wallet'], example: 'va' })
  @IsOptional()
  @IsIn(['va', 'card', 'wallet'])
  paymentMethod?: CheckoutPaymentMethod;

  @ApiPropertyOptional({ example: 'ESCROW-REF-20261213-001' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  paymentProcessorRef?: string;
}
