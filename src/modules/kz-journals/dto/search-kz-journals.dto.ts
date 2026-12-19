import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayUnique,
  Equals,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  FINDER_LANGUAGES,
  type FinderLanguage,
} from '../../journal-finder/journal-finder.constants';
import {
  KZ_FIELDS,
  KZ_LISTS,
  type KzField,
  type KzList,
} from '../kz-journals.types';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class SearchKzJournalsDto {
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

  @ApiPropertyOptional({
    enum: KZ_FIELDS,
    description: 'Only journals listed for this field; absent means any',
  })
  @IsOptional()
  @IsIn(KZ_FIELDS)
  field?: KzField;

  @ApiProperty({
    enum: KZ_LISTS,
    isArray: true,
    description: 'Empty means all lists',
  })
  @IsArray()
  @ArrayUnique()
  @IsIn(KZ_LISTS, { each: true })
  lists!: KzList[];

  @ApiProperty({ enum: FINDER_LANGUAGES })
  @IsIn(FINDER_LANGUAGES)
  language!: FinderLanguage;

  @ApiProperty({
    description: 'The author agrees that the text goes to Google Gemini',
  })
  @Equals(true)
  consent!: boolean;
}

export type KzSearchInput = Omit<SearchKzJournalsDto, 'consent'>;
