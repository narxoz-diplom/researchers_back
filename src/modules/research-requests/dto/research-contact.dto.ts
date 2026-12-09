import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  Equals,
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** Empty optional text becomes undefined, so it is stored as null. */
export const trimOptional = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
};

/** Who is asking, how to reach them, consent and the spam trap: shared by every request form. */
export class ResearchContactDto {
  @ApiProperty({ example: 'Айгерим Серікқызы' })
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  fullName: string;

  @ApiProperty({ example: 'client@example.kz' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(200)
  email: string;

  @ApiPropertyOptional({ example: '+7 701 123 45 67' })
  @IsOptional()
  @Transform(trimOptional)
  @Matches(/^\+?[\d\s()-]{10,20}$/, { message: 'INVALID_PHONE' })
  phone?: string;

  @ApiPropertyOptional({ example: 'Университет Нархоз' })
  @IsOptional()
  @Transform(trimOptional)
  @IsString()
  @MaxLength(200)
  organization?: string;

  @ApiPropertyOptional({ enum: ['ru', 'kk'], default: 'ru' })
  @IsOptional()
  @IsIn(['ru', 'kk'])
  language?: 'ru' | 'kk';

  @ApiProperty({
    example: true,
    description: 'Must be true: consent to personal data processing',
  })
  @IsBoolean()
  @Equals(true, { message: 'CONSENT_REQUIRED' })
  consent: boolean;

  @ApiPropertyOptional({
    description: 'Hidden anti-spam field: people leave it empty',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  website?: string;
}
