import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayUnique,
  Equals,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  APC_OPTIONS,
  FINDER_LANGUAGES,
  ORIGINS,
  PUBLICATION_TYPES,
  QUARTILES,
  RESEARCH_FIELDS,
} from '../journal-finder.constants';
import type {
  ApcOption,
  FinderLanguage,
  JournalOrigin,
  PublicationType,
  Quartile,
  ResearchField,
} from '../journal-finder.constants';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class SearchJournalsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  title?: string;

  @ApiProperty({ description: 'Research problem or abstract' })
  @Transform(trim)
  @IsString()
  @MinLength(40)
  @MaxLength(5_000)
  abstract!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  keywords?: string;

  @ApiProperty({ enum: RESEARCH_FIELDS })
  @IsIn(RESEARCH_FIELDS)
  field!: ResearchField;

  @ApiProperty({
    enum: QUARTILES,
    isArray: true,
    description: 'Empty means all quartiles',
  })
  @IsArray()
  @ArrayUnique()
  @IsIn(QUARTILES, { each: true })
  quartiles!: Quartile[];

  @ApiProperty({ enum: PUBLICATION_TYPES })
  @IsIn(PUBLICATION_TYPES)
  publicationType!: PublicationType;

  @ApiProperty({ enum: APC_OPTIONS })
  @IsIn(APC_OPTIONS)
  apc!: ApcOption;

  @ApiPropertyOptional({ description: 'Longest time to publication, weeks' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(104)
  maxWeeks?: number;

  @ApiProperty({ enum: ORIGINS })
  @IsIn(ORIGINS)
  origin!: JournalOrigin;

  @ApiProperty({ enum: FINDER_LANGUAGES })
  @IsIn(FINDER_LANGUAGES)
  language!: FinderLanguage;

  @ApiProperty({
    description:
      'The author agrees that the text goes to Google Gemini and OpenAlex',
  })
  @Equals(true)
  consent!: boolean;
}
