import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaymentMethod } from './shipping-address.dto.js';

export class PayOrderDto {
  @ApiPropertyOptional({ enum: PaymentMethod, example: PaymentMethod.VA })
  @IsOptional() @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @ApiPropertyOptional({ example: 'pi_socmark_9918273645', maxLength: 128 })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @MaxLength(128)
  paymentProcessorRef?: string;
}
