import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';

export enum CheckoutCourier {
  EXPRESS = 'express',
  STANDARD = 'standard',
}

export enum PaymentMethod {
  VA = 'va',
  CARD = 'card',
  WALLET = 'wallet',
}

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class ShippingAddressDto {
  @ApiProperty({ example: 'John Doe', maxLength: 100 })
  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(100)
  name!: string;

  @ApiProperty({ example: '+62 812-3456-7890', maxLength: 30 })
  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(30)
  phone!: string;

  @ApiProperty({ example: 'Jl. Sudirman No. 45, Jakarta Selatan, 12190', maxLength: 500 })
  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(500)
  full!: string;

  @ApiPropertyOptional({ example: 'Jakarta Selatan', maxLength: 100 })
  @IsOptional() @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(100)
  city?: string;

  @ApiPropertyOptional({ example: '12190', maxLength: 20 })
  @IsOptional() @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(20)
  postalCode?: string;

  @ApiPropertyOptional({ example: 'Indonesia', maxLength: 64 })
  @IsOptional() @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(64)
  country?: string;

  @ApiPropertyOptional({ example: 'Leave with building security', maxLength: 300 })
  @IsOptional() @Transform(trim) @IsString() @MaxLength(300)
  notes?: string;
}

export class CheckoutItemInputDto {
  @ApiProperty({ example: '7b39a3f2-8924-4d87-b9fa-9467d532a890' })
  @IsUUID()
  productId!: string;

  @ApiPropertyOptional({ example: '9a21f6e0-1234-4b56-89ab-112233445566' })
  @IsOptional() @IsUUID()
  variantId?: string;

  @ApiProperty({ example: 1, minimum: 1 })
  @Type(() => Number) @IsInt() @Min(1)
  quantity!: number;
}
