import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import {
  CheckoutItemInputDto,
  CheckoutShippingAddressDto,
  type CheckoutCourier,
  type CheckoutPaymentMethod,
} from './checkout-shared.dto.js';

export class CreateCheckoutDto {
  @ApiProperty({ type: CheckoutShippingAddressDto })
  @ValidateNested()
  @Type(() => CheckoutShippingAddressDto)
  shippingAddress!: CheckoutShippingAddressDto;

  @ApiProperty({ enum: ['va', 'card', 'wallet'], example: 'va' })
  @IsIn(['va', 'card', 'wallet'])
  paymentMethod!: CheckoutPaymentMethod;

  @ApiPropertyOptional({ enum: ['express', 'standard'], default: 'express' })
  @IsOptional()
  @IsIn(['express', 'standard'])
  courier?: CheckoutCourier;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  cartItemIds?: string[];

  @ApiPropertyOptional({ type: [CheckoutItemInputDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => CheckoutItemInputDto)
  items?: CheckoutItemInputDto[];
}
