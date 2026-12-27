import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';

export class RespondOfferDto {
  @ApiProperty({
    description: 'Action to take on the pending price offer',
    enum: ['accept', 'decline'],
    example: 'accept',
  })
  @IsIn(['accept', 'decline'])
  action!: 'accept' | 'decline';
}
