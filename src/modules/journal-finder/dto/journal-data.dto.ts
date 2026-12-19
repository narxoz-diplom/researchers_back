import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { JournalDataKind, ScopusSourceStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  Equals,
  IsArray,
  IsDateString,
  IsEnum,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { QUARTILES } from '../journal-finder.constants';
import type { Quartile } from '../journal-finder.constants';

const ISSN = /^\d{4}-\d{3}[\dX]$/;
export const IMPORT_BATCH = 2_000;

export class OpenAlexKeyDto {
  @ApiProperty()
  @IsString()
  @MinLength(10)
  @MaxLength(200)
  apiKey!: string;
}

export class StartImportDto {
  @ApiProperty({ enum: JournalDataKind })
  @IsEnum(JournalDataKind)
  kind!: JournalDataKind;

  @ApiProperty({ example: 'Scopus source list, November 2026' })
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  label!: string;

  @ApiProperty({ description: 'Date the data is valid for' })
  @IsDateString()
  asOf!: string;

  @ApiProperty({
    description:
      'The admin confirms the right to use this file in the service (Elsevier asks for written permission for commercial use)',
  })
  @Equals(true)
  hasRights!: boolean;
}

export class ScopusRowDto {
  @IsString()
  @Matches(/^\d{1,20}$/)
  sourceId!: string;

  @IsString()
  @MaxLength(500)
  title!: string;

  @IsOptional()
  @Matches(ISSN)
  issn?: string;

  @IsOptional()
  @Matches(ISSN)
  eissn?: string;

  @IsEnum(ScopusSourceStatus)
  status!: ScopusSourceStatus;

  @IsString()
  @MaxLength(300)
  coverage!: string;
}

export class MetricRowDto {
  @Matches(ISSN)
  issn!: string;

  @IsOptional()
  @IsIn(QUARTILES)
  quartile?: Quartile;

  @IsOptional()
  @IsNumber()
  @Min(0)
  citeScore?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  sjr?: number;
}

export class ImportRowsDto {
  @ApiPropertyOptional({ type: [ScopusRowDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(IMPORT_BATCH)
  @ValidateNested({ each: true })
  @Type(() => ScopusRowDto)
  scopus?: ScopusRowDto[];

  @ApiPropertyOptional({ type: [MetricRowDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(IMPORT_BATCH)
  @ValidateNested({ each: true })
  @Type(() => MetricRowDto)
  metrics?: MetricRowDto[];
}
