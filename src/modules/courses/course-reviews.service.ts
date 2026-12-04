import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CourseReviewDto,
  CreateCourseReviewDto,
  UpdateCourseReviewDto,
} from './dto/course-review.dto';

/** Curated testimonials on the course page; written in by the course's editors. */
@Injectable()
export class CourseReviewsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(courseId: string): Promise<CourseReviewDto[]> {
    const rows = await this.prisma.courseReview.findMany({
      where: { courseId },
      orderBy: [{ orderNumber: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map(toDto);
  }

  async create(
    courseId: string,
    dto: CreateCourseReviewDto,
  ): Promise<CourseReviewDto> {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true },
    });
    if (!course) {
      throw new NotFoundException('Course not found');
    }
    const orderNumber =
      dto.orderNumber ??
      (await this.prisma.courseReview.count({ where: { courseId } })) + 1;
    const row = await this.prisma.courseReview.create({
      data: {
        courseId,
        authorName: dto.authorName,
        text: dto.text,
        orderNumber,
      },
    });
    return toDto(row);
  }

  async update(
    courseId: string,
    reviewId: string,
    dto: UpdateCourseReviewDto,
  ): Promise<CourseReviewDto> {
    await this.findOrThrow(courseId, reviewId);
    const row = await this.prisma.courseReview.update({
      where: { id: reviewId },
      data: {
        authorName: dto.authorName,
        text: dto.text,
        orderNumber: dto.orderNumber,
      },
    });
    return toDto(row);
  }

  async delete(courseId: string, reviewId: string): Promise<void> {
    await this.findOrThrow(courseId, reviewId);
    await this.prisma.courseReview.delete({ where: { id: reviewId } });
  }

  private async findOrThrow(courseId: string, reviewId: string) {
    const row = await this.prisma.courseReview.findUnique({
      where: { id: reviewId },
    });
    if (!row || row.courseId !== courseId) {
      throw new NotFoundException('Review not found');
    }
    return row;
  }
}

function toDto(row: {
  id: string;
  authorName: string;
  text: string;
  orderNumber: number;
}): CourseReviewDto {
  return {
    id: row.id,
    authorName: row.authorName,
    text: row.text,
    orderNumber: row.orderNumber,
  };
}
