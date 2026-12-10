import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

const DEV_VERIFY_URL_DESCRIPTION =
  'Only outside production when SMTP is not configured: the confirmation link that would have been emailed, so the flow can be tested locally.';

export class RegisterResponseDto {
  @ApiProperty({
    example: 'VERIFY_EMAIL',
    description:
      'The account was created. It becomes active as soon as the user follows the emailed confirmation link (an administrator can also confirm it by hand).',
  })
  message: 'VERIFY_EMAIL';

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
