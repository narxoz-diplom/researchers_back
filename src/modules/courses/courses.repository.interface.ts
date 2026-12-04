import { CourseStatus, Prisma } from '@prisma/client';

export interface SearchPublishedParams {
  search?: string;
  category?: string;
  page: number;
  pageSize: number;
}

export interface CreateCoursePayload {
  authorId: string;
  title: string;
  description: string;
  coverUrl?: string | null;
  priceCents?: number;
  categories?: string[];
  /** Replaces the whole co-author list when present. */
  coAuthorIds?: string[];
  ratingAvg?: number;
  ratingCount?: number;
}

export interface UpdateCoursePayload {
  authorId?: string;
  title?: string;
  description?: string;
  coverUrl?: string | null;
  priceCents?: number;
  categories?: string[];
  /** Replaces the whole co-author list when present. */
  coAuthorIds?: string[];
  ratingAvg?: number;
  ratingCount?: number;
}

export const COURSE_AUTHORS_INCLUDE = {
  author: { select: { id: true, fullName: true } },
  coAuthors: {
    orderBy: { orderNumber: 'asc' },
    select: { user: { select: { id: true, fullName: true } } },
  },
} satisfies Prisma.CourseInclude;

export type CourseWithAuthor = Prisma.CourseGetPayload<{
  include: typeof COURSE_AUTHORS_INCLUDE;
}>;

export type CourseWithAuthorAndLessons = Prisma.CourseGetPayload<{
  include: typeof COURSE_AUTHORS_INCLUDE & {
    lessons: {
      orderBy: { orderNumber: 'asc' };
      include: { videos: true; materials: true };
    };
  };
}>;

export type CourseListRow = Prisma.CourseGetPayload<{
  include: typeof COURSE_AUTHORS_INCLUDE & {
    _count: { select: { lessons: true } };
  };
}>;

export interface ICoursesRepository {
  findById(id: string): Promise<CourseWithAuthorAndLessons | null>;
  findPublished(
    params: SearchPublishedParams,
  ): Promise<{ data: CourseListRow[]; total: number }>;
  /** Courses of one author, or every course when authorId is omitted (admin). */
  findMine(authorId?: string): Promise<CourseListRow[]>;
  create(input: CreateCoursePayload): Promise<CourseWithAuthor>;
  update(id: string, input: UpdateCoursePayload): Promise<CourseWithAuthor>;
  updateStatus(id: string, status: CourseStatus): Promise<CourseWithAuthor>;
  delete(id: string): Promise<void>;
  findMediaPublicIdsByCourseId(courseId: string): Promise<{
    videoIds: string[];
    rawIds: string[];
    imageIds: string[];
  }>;
}
