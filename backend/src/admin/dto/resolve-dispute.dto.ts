import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export const DISPUTE_RESOLUTIONS = ['REFUND_BUYER', 'RELEASE_TO_SELLER'] as const;
export type DisputeResolution = (typeof DISPUTE_RESOLUTIONS)[number];

export class ResolveDisputeDto {
  @ApiProperty({
    enum: DISPUTE_RESOLUTIONS,
    example: 'REFUND_BUYER',
    description: 'Dispute resolution outcome for the disputed order',
  })
  @IsIn(DISPUTE_RESOLUTIONS)
  resolution!: DisputeResolution;

  @ApiPropertyOptional({
    example: 'Item arrived damaged; verified via photo evidence.',
    description: 'Optional admin resolution note',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}
