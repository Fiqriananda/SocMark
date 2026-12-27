import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class ChatHistoryMessageDto {
  @ApiProperty({ enum: ['user', 'assistant'], example: 'user' })
  @IsIn(['user', 'assistant'])
  role!: 'user' | 'assistant';

  @ApiProperty({ example: 'Find me a black hoodie under $50' })
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  content!: string;
}

export class ChatBotDto {
  @ApiProperty({
    description: 'User message or question for the SocMark AI Assistant',
    example: 'Can you recommend streetwear under $50 or check my latest order?',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  message!: string;

  @ApiPropertyOptional({
    description: 'Optional order number to inspect escrow or delivery status',
    example: 'SOC-2026-9081',
  })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  orderNumber?: string;

  @ApiPropertyOptional({
    type: [ChatHistoryMessageDto],
    description: 'Optional recent conversation turns (max 10 messages)',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => ChatHistoryMessageDto)
  history?: ChatHistoryMessageDto[];
}
