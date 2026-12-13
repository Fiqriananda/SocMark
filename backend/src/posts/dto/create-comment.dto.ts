import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateCommentDto {
  @ApiProperty({
    example: 'Kemejanya bagus banget! Ada ukuran L?',
    maxLength: 1000,
    description: 'Comment text (trimmed, 1-1000 characters)',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  content: string;

  @ApiPropertyOptional({
    example: '7b39a3f2-8924-4d87-b9fa-9467d532a890',
    description:
      'UUID of the comment being replied to. Replies are one level deep: replying to a reply attaches the new comment to the same top-level thread.',
  })
  @IsOptional()
  @IsUUID()
  parentCommentId?: string;
}