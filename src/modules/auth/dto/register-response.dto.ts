import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

const DEV_VERIFY_URL_DESCRIPTION =
  'Only outside production when SMTP is not configured: the confirmation link that would have been emailed, so the flow can be tested locally.';

export class RegisterResponseDto {
  @ApiProperty({
    example: 'AWAIT_ADMIN_APPROVAL',
    description:
      'The account was created and waits for an administrator to confirm it; no email is sent at this point.',
  })
  message: 'AWAIT_ADMIN_APPROVAL';

  @ApiProperty()
  email: string;
}

export class VerificationSentResponseDto {
  @ApiProperty({ example: 'VERIFICATION_SENT' })
  message: 'VERIFICATION_SENT';

  @ApiPropertyOptional({ description: DEV_VERIFY_URL_DESCRIPTION })
  devVerifyUrl?: string;
}
