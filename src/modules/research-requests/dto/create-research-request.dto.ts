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
import {
  RESEARCH_DEADLINES,
  RESEARCH_SERVICE_IDS,
  type ResearchDeadline,
  type ResearchServiceId,
} from '../research-services.constants';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** Empty optional text becomes undefined, so it is stored as null. */
const trimOptional = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
};

/** The short form a client fills in on the «Research services» page. */
export class CreateResearchRequestDto {
  @ApiProperty({ enum: RESEARCH_SERVICE_IDS, example: 'data-analysis' })
  @IsIn(RESEARCH_SERVICE_IDS)
  serviceId: ResearchServiceId;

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

  @ApiProperty({
    description: 'The problem or situation behind the request',
    minLength: 20,
    maxLength: 3000,
  })
  @Transform(trim)
  @IsString()
  @MinLength(20)
  @MaxLength(3000)
  problem: string;

  @ApiProperty({
    description: 'What the client wants to find out',
    minLength: 10,
    maxLength: 3000,
  })
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(3000)
  goal: string;

  @ApiPropertyOptional({
    description: 'Data the client already has, or who should be surveyed',
    maxLength: 2000,
  })
  @IsOptional()
  @Transform(trimOptional)
  @IsString()
  @MaxLength(2000)
  dataInfo?: string;

  @ApiPropertyOptional({ enum: RESEARCH_DEADLINES })
  @IsOptional()
  @IsIn(RESEARCH_DEADLINES)
  deadline?: ResearchDeadline;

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
