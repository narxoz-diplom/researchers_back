import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  Equals,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  ARTICLE_REVIEW_MAX_CHARS,
  ARTICLE_REVIEW_MIN_CHARS,
  ARTICLE_TYPES,
  REVIEW_LANGUAGES,
} from '../article-review.constants';
import type { ArticleType, ReviewLanguage } from '../article-review.constants';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class ReviewArticleDto {
  @ApiProperty({ description: 'Plain text of the manuscript' })
  @Transform(trim)
  @IsString()
  @MinLength(ARTICLE_REVIEW_MIN_CHARS)
  @MaxLength(ARTICLE_REVIEW_MAX_CHARS)
  text!: string;

  @ApiProperty({ enum: ARTICLE_TYPES })
  @IsIn(ARTICLE_TYPES)
  articleType!: ArticleType;

  @ApiProperty({
    enum: REVIEW_LANGUAGES,
    description: 'Language of the report',
  })
  @IsIn(REVIEW_LANGUAGES)
  language!: ReviewLanguage;

  @ApiPropertyOptional({ description: 'Target journal, if already chosen' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  journal?: string;

  @ApiProperty({
    description:
      'The author agrees that the text is sent to Google Gemini for this review',
  })
  @Equals(true)
  consent!: boolean;
}
