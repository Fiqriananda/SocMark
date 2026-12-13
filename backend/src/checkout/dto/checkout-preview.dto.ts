import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsEnum, IsOptional, IsUUID, ValidateNested } from 'class-validator';
import { CheckoutCourier, CheckoutItemInputDto, PaymentMethod, ShippingAddressDto } from './shipping-address.dto.js';

export class CheckoutPreviewDto {
  @ApiPropertyOptional({ type: [CheckoutItemInputDto] })
  @IsOptional() @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => CheckoutItemInputDto)
  items?: CheckoutItemInputDto[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional() @IsArray() @ArrayMinSize(1) @IsUUID(undefined, { each: true })
  cartItemIds?: string[];

  @ApiPropertyOptional({ enum: CheckoutCourier, default: CheckoutCourier.STANDARD })
  @IsOptional() @IsEnum(CheckoutCourier)
  courier?: CheckoutCourier = CheckoutCourier.STANDARD;

  @ApiPropertyOptional({ type: ShippingAddressDto })
  @IsOptional() @ValidateNested() @Type(() => ShippingAddressDto)
  shippingAddress?: ShippingAddressDto;

  @ApiPropertyOptional({ enum: PaymentMethod })
  @IsOptional() @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;
}
