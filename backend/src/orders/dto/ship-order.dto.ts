import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ShipOrderDto {
  @ApiProperty({
    example: 'J&T Express',
    maxLength: 64,
    description: 'Shipping carrier / courier name',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  shippingCarrier!: string;

  @ApiProperty({
    example: 'JT889210293',
    maxLength: 128,
    description: 'Courier shipment tracking number',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  trackingNumber!: string;
}
