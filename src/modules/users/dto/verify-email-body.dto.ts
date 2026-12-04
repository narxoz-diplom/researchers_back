import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';

export class VerifyEmailBodyDto {
  @ApiPropertyOptional({
    default: true,
    description:
      'false confirms the account without sending the approval letter.',
  })
  @IsOptional()
  @IsBoolean()
  sendMail?: boolean;
}
