import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsDefined, IsEnum, IsObject, IsOptional, IsUUID, ValidateNested } from 'class-validator';
import { CheckoutCourier, CheckoutItemInputDto, PaymentMethod, ShippingAddressDto } from './shipping-address.dto.js';

export class CreateCheckoutDto {
  @ApiProperty({ type: ShippingAddressDto })
  @IsDefined() @IsObject() @ValidateNested() @Type(() => ShippingAddressDto)
  shippingAddress!: ShippingAddressDto;

  @ApiProperty({ enum: PaymentMethod, example: PaymentMethod.VA })
  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @ApiPropertyOptional({ enum: CheckoutCourier, default: CheckoutCourier.STANDARD })
  @IsOptional() @IsEnum(CheckoutCourier)
  courier?: CheckoutCourier = CheckoutCourier.STANDARD;

  @ApiPropertyOptional({ type: [CheckoutItemInputDto] })
  @IsOptional() @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => CheckoutItemInputDto)
  items?: CheckoutItemInputDto[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional() @IsArray() @ArrayMinSize(1) @IsUUID(undefined, { each: true })
  cartItemIds?: string[];
}
