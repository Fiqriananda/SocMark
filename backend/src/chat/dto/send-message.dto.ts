import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
} from 'class-validator';

export class SendMessageDto {
  @ApiPropertyOptional({
    description: 'Message text content',
    example: 'Hi, is this jacket still available in size M?',
    maxLength: 2000,
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  body?: string;

  @ApiPropertyOptional({
    description: 'Optional list of attachment URLs',
    type: [String],
    example: ['https://cdn.socmark.app/uploads/photo-1.jpg'],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  attachmentUrls?: string[];

  @ApiPropertyOptional({
    description: 'Set true to send a price bargain offer message',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  isOffer?: boolean;

  @ApiPropertyOptional({
    description: 'Proposed bargain price when isOffer is true',
    example: 32.5,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  offerAmount?: number;
}
