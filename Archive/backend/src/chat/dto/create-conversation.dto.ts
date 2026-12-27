import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

export class CreateConversationDto {
  @ApiProperty({
    description: 'UUID of the user to start or resume a conversation with',
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  @IsUUID()
  recipientId!: string;

  @ApiPropertyOptional({
    description: 'Optional product UUID associated with this conversation',
    example: '660e8400-e29b-41d4-a716-446655440001',
  })
  @IsOptional()
  @IsUUID()
  associatedProductId?: string;
}
