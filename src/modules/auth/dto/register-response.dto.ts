import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

const DEV_VERIFY_URL_DESCRIPTION =
  'Only outside production when SMTP is not configured: the confirmation link that would have been emailed, so the flow can be tested locally.';

export class RegisterResponseDto {
  @ApiProperty({
    example: 'AWAIT_ADMIN_APPROVAL',
    description:
      'The account was created. It becomes active when the user follows the emailed confirmation link, or when an administrator confirms it.',
  })
  message: 'AWAIT_ADMIN_APPROVAL';

  @ApiProperty()
  email: string;

  @ApiPropertyOptional({ description: DEV_VERIFY_URL_DESCRIPTION })
  devVerifyUrl?: string;

  @ApiPropertyOptional({
    description:
      'Set when the confirmation email could not be sent; the admin can still activate the account.',
  })
  mailFailed?: true;
}

export class VerificationSentResponseDto {
  @ApiProperty({ example: 'VERIFICATION_SENT' })
  message: 'VERIFICATION_SENT';

  @ApiPropertyOptional({ description: DEV_VERIFY_URL_DESCRIPTION })
  devVerifyUrl?: string;
}
