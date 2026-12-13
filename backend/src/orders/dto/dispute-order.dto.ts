import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class DisputeOrderDto {
  @ApiProperty({
    example: 'Barang yang diterima rusak pada bagian kemasan dan tidak sesuai deskripsi.',
    minLength: 10,
    maxLength: 1000,
    description: 'Detailed reason for raising an order dispute (10–1000 characters)',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(10)
  @MaxLength(1000)
  reason!: string;
}
