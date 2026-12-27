import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

const SAFE_IMAGE_URL_REGEX = /^(https?:\/\/|\/).+/i;

export class UpdateProfileDto {
  @ApiPropertyOptional({
    description: 'User display name',
    example: 'Ardi Setya',
    minLength: 2,
    maxLength: 64,
  })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  displayName?: string;

  @ApiPropertyOptional({
    description: 'Short bio displayed on the user profile',
    example: 'Streetwear creator & curated marketplace seller.',
    maxLength: 500,
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  bio?: string | null;

  @ApiPropertyOptional({
    description: 'Avatar image URL (http/https or relative /images/... path)',
    example: 'https://cdn.socmark.app/avatars/ardi.jpg',
    maxLength: 2048,
  })
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  @Matches(SAFE_IMAGE_URL_REGEX, {
    message: 'avatarUrl must be an http(s) URL or a relative path starting with /',
  })
  avatarUrl?: string | null;

  @ApiPropertyOptional({
    description: 'Cover photo URL (http/https or relative /images/... path)',
    example: 'https://cdn.socmark.app/covers/ardi-cover.jpg',
    maxLength: 2048,
  })
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  @Matches(SAFE_IMAGE_URL_REGEX, {
    message:
      'coverPhotoUrl must be an http(s) URL or a relative path starting with /',
  })
  coverPhotoUrl?: string | null;
}
