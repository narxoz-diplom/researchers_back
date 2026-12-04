import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  IsIn,
} from 'class-validator';
import {
  COURSE_SECTION_CATEGORIES,
  type CourseSectionCategory,
} from '../../../common/constants/course-categories';

export class CreateCourseDto {
  @ApiProperty({ maxLength: 200 })
  @IsString()
  @MaxLength(200)
  title: string;

  @ApiProperty({ maxLength: 5000 })
  @IsString()
  @MaxLength(5000)
  description: string;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Cover image URL (Cloudinary secure_url or any public image).',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }): string | null | undefined => {
    if (value === undefined) return undefined;
    if (value === null) return null;
    if (typeof value === 'string' && value.trim() === '') return null;
    return typeof value === 'string' ? value : undefined;
  })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsUrl({ require_tld: false })
  coverUrl?: string | null;

  @ApiPropertyOptional({
    description: 'Price in minor currency units (e.g. 499000 = 4990.00 ₽)',
    default: 499000,
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  priceCents?: number;

  @ApiPropertyOptional({
    enum: COURSE_SECTION_CATEGORIES,
    description:
      'Deprecated single-section form of `categories`; ignored when `categories` is sent.',
  })
  @IsOptional()
  @IsIn(COURSE_SECTION_CATEGORIES)
  category?: CourseSectionCategory;

  @ApiPropertyOptional({
    enum: COURSE_SECTION_CATEGORIES,
    isArray: true,
    description:
      'Landing sections the course belongs to (one or several): publication | methods | tools | wellness',
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(COURSE_SECTION_CATEGORIES.length)
  @IsIn(COURSE_SECTION_CATEGORIES, { each: true })
  categories?: CourseSectionCategory[];

  @ApiPropertyOptional({
    isArray: true,
    type: String,
    description:
      'Ids of extra authors shown on the course (approved authors or admins). The owning author (authorId) keeps edit rights; sending the field replaces the whole list.',
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  coAuthorIds?: string[];

  @ApiPropertyOptional({
    description:
      'Admins only: the approved AUTHOR (or admin) who owns the course — on create, the course is made for them; on update, it is handed over to them. Authors get 403 for another id.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  authorId?: string;

  @ApiPropertyOptional({ minimum: 0, maximum: 5 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(5)
  ratingAvg?: number;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  ratingCount?: number;
}
