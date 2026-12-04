import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class UpdateMailTemplateDto {
  @ApiProperty({ maxLength: 200 })
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  subject: string;

  @ApiProperty({
    maxLength: 5000,
    description:
      'Plain text; placeholders {fullName}, {email}, {loginUrl} are filled at send time.',
  })
  @IsString()
  @MinLength(10)
  @MaxLength(5000)
  body: string;
}

export class MailTemplateResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  subject: string;

  @ApiProperty()
  body: string;

  @ApiProperty({
    description: 'True while the built-in default is used (no saved version).',
  })
  isDefault: boolean;

  @ApiProperty({ type: [String] })
  placeholders: string[];
}
