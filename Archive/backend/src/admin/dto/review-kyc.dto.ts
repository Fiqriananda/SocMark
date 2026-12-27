import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export const KYC_REVIEW_DECISIONS = ['APPROVED', 'REJECTED'] as const;
export type KycReviewDecision = (typeof KYC_REVIEW_DECISIONS)[number];

export class ReviewKycDto {
  @ApiProperty({
    enum: KYC_REVIEW_DECISIONS,
    example: 'APPROVED',
    description: 'Review decision for the merchant KYC application',
  })
  @IsIn(KYC_REVIEW_DECISIONS)
  decision!: KycReviewDecision;

  @ApiPropertyOptional({
    example: 'ID card image is blurry and unreadable.',
    description: 'Required when decision is REJECTED',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  rejectionReason?: string;
}
