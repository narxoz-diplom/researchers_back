import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Length, Min } from 'class-validator';

export class CreateCourseReviewDto {
  @ApiProperty({ example: 'Гүлшат, докторант' })
  @IsString()
  @Length(1, 120)
  authorName: string;

  @ApiProperty({ example: 'Семинар өте пайдалы болды, көп рақмет!' })
  @IsString()
  @Length(1, 2000)
  text: string;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  orderNumber?: number;
}

export class UpdateCourseReviewDto extends PartialType(CreateCourseReviewDto) {}

export class CourseReviewDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  authorName: string;

  @ApiProperty()
  text: string;

  @ApiProperty()
  orderNumber: number;
}
