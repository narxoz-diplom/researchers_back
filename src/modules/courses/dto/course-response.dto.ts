import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CourseStatus } from '@prisma/client';
import { MyEnrollmentDto } from '../../enrollments/dto/enrollment-response.dto';

export class CourseAuthorDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  fullName: string;
}

export class LessonVideoSummaryDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  title: string;

  @ApiProperty()
  durationSeconds: number;

  @ApiProperty()
  orderNumber: number;

  @ApiProperty()
  source: string;

  @ApiPropertyOptional()
  youtubeVideoId?: string;
}

export class LessonMaterialSummaryDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  title: string;

  @ApiProperty()
  mimeType: string;
}

export class LessonSummaryDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  title: string;

  @ApiProperty()
  orderNumber: number;

  @ApiProperty()
  isPublished: boolean;

  @ApiPropertyOptional({
    description: 'Omitted when the user has no content access',
  })
  content?: string;

  @ApiPropertyOptional({
    type: [LessonVideoSummaryDto],
    description:
      'Omitted without access. Playable links come from GET /lessons/:id.',
  })
  videos?: LessonVideoSummaryDto[];

  @ApiPropertyOptional({
    type: [LessonMaterialSummaryDto],
    description:
      'Omitted without access. Viewable links come from GET /lessons/:id.',
  })
  materials?: LessonMaterialSummaryDto[];
}

export class CourseListItemDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  title: string;

  @ApiProperty()
  description: string;

  @ApiPropertyOptional()
  coverUrl?: string;

  @ApiProperty({ enum: CourseStatus })
  status: CourseStatus;

  @ApiProperty({ type: CourseAuthorDto, description: 'Owning author' })
  author: CourseAuthorDto;

  @ApiProperty({
    type: [CourseAuthorDto],
    description:
      'Every author shown on the course: the owner first, then co-authors',
  })
  authors: CourseAuthorDto[];

  @ApiProperty()
  lessonsCount: number;

  @ApiProperty({
    description: 'Course price in minor currency units (e.g. kopecks)',
  })
  priceCents: number;

  @ApiProperty({
    description:
      'Deprecated: the first entry of `categories` (empty string when none)',
  })
  category: string;

  @ApiProperty({
    type: [String],
    description: 'Landing sections the course belongs to',
  })
  categories: string[];

  @ApiProperty()
  ratingAvg: number;

  @ApiProperty()
  ratingCount: number;

  @ApiProperty()
  createdAt: string;
}

export class CourseDetailDto extends CourseListItemDto {
  @ApiProperty({ type: [LessonSummaryDto] })
  lessons: LessonSummaryDto[];

  @ApiProperty({
    description:
      'True for ADMIN, course author, or subscriber with approved course enrollment',
  })
  hasAccess: boolean;

  @ApiPropertyOptional({ type: MyEnrollmentDto, nullable: true })
  myEnrollment?: MyEnrollmentDto | null;
}

export class PagedCoursesDto {
  @ApiProperty({ type: [CourseListItemDto] })
  data: CourseListItemDto[];

  @ApiProperty()
  meta: { total: number; page: number; pageSize: number };
}
