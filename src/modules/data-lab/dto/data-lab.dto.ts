import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ProPaymentStatus } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import {
  ANALYSIS_KINDS,
  LANGS,
  UPLOAD_CEILING_MB,
  type AnalysisKind,
  type Lang,
} from '../data-lab.constants';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class LabLangDto {
  @ApiProperty({ enum: LANGS })
  @IsIn(LANGS)
  lang!: Lang;
}

export class LabProjectDto {
  @ApiProperty({ description: 'Research topic' })
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  topic!: string;

  @ApiPropertyOptional({ description: 'Research goal' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2_000)
  goal?: string;
}

export class LabRunDto extends LabLangDto {
  @ApiProperty()
  @IsString()
  @MaxLength(50)
  fileId!: string;

  @ApiProperty({ enum: ANALYSIS_KINDS })
  @IsIn(ANALYSIS_KINDS)
  kind!: AnalysisKind;

  @ApiProperty({
    description: 'Checked by the calculation server against the file',
  })
  @IsObject()
  params!: Record<string, unknown>;

  @ApiPropertyOptional({
    description: 'Qualitative analysis: the text may be sent to Google Gemini',
  })
  @IsOptional()
  @IsBoolean()
  consent?: boolean;
}

export class LabMessageDto extends LabLangDto {
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(12_000)
  text!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  fileId?: string;
}

export class LabReportDto extends LabLangDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @IsString({ each: true })
  analysisIds!: string[];

  @ApiProperty({ enum: ['docx', 'xlsx'] })
  @IsIn(['docx', 'xlsx'])
  format!: 'docx' | 'xlsx';
}

export class LabPlanLimitsDto {
  @ApiProperty()
  @IsInt()
  @Min(0)
  @Max(10_000)
  aiPerDay!: number;

  @ApiProperty()
  @IsInt()
  @Min(0)
  @Max(10_000)
  runsPerDay!: number;

  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(1_000)
  files!: number;

  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(UPLOAD_CEILING_MB)
  fileMb!: number;

  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(730)
  keepDays!: number;
}

export class LabSettingsDto {
  @ApiProperty()
  @ValidateNested()
  @IsObject()
  @Type(() => LabPlanLimitsDto)
  free!: LabPlanLimitsDto;

  @ApiProperty()
  @ValidateNested()
  @IsObject()
  @Type(() => LabPlanLimitsDto)
  pro!: LabPlanLimitsDto;

  @ApiProperty({ nullable: true, description: 'Tenge; null: not on sale' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10_000_000)
  proPrice!: number | null;

  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(730)
  proDays!: number;
}

export class LabPageQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;
}

export class ProPaymentsQueryDto extends LabPageQueryDto {
  @ApiPropertyOptional({ enum: ProPaymentStatus })
  @IsOptional()
  @IsIn(Object.values(ProPaymentStatus))
  status?: ProPaymentStatus;
}

export class LabStatsQueryDto {
  @ApiPropertyOptional({ default: 30 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  days?: number;
}
