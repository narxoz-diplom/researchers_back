import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { Request } from 'express';
import { COURSES_REPOSITORY } from '../../modules/courses/courses.constants';
import type { ICoursesRepository } from '../../modules/courses/courses.repository.interface';
import { LESSONS_REPOSITORY } from '../../modules/lessons/lessons.constants';
import type { ILessonsRepository } from '../../modules/lessons/lessons.repository.interface';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtPayloadUser } from '../decorators/current-user.decorator';
import { ErrorCode } from '../errors/error-codes';
import { assertApprovedAuthor } from './author-approval';
import { isCoAuthor } from './course-editing';

@Injectable()
export class LessonOwnerGuard implements CanActivate {
  constructor(
    @Inject(COURSES_REPOSITORY)
    private readonly coursesRepository: ICoursesRepository,
    @Inject(LESSONS_REPOSITORY)
    private readonly lessonsRepository: ILessonsRepository,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: JwtPayloadUser }>();
    const user = request.user;

    if (!user) {
      throw new ForbiddenException();
    }

    if (user.role === Role.ADMIN) {
      return true;
    }

    // A revoked or not yet approved author cannot change even their own courses.
    await assertApprovedAuthor(this.prisma, user);

    const course = await this.resolveCourse(request);
    if (!course) {
      throw new ForbiddenException();
    }

    if (
      course.authorId !== user.id &&
      !(await isCoAuthor(this.prisma, course.id, user.id))
    ) {
      throw new ForbiddenException(ErrorCode.OWNERSHIP_REQUIRED);
    }

    return true;
  }

  private async resolveCourse(
    request: Request,
  ): Promise<{ id: string; authorId: string } | null> {
    const courseIdRaw = request.params.courseId;
    const courseId = Array.isArray(courseIdRaw) ? courseIdRaw[0] : courseIdRaw;
    if (courseId) {
      const course = await this.coursesRepository.findById(courseId);
      if (!course) {
        throw new NotFoundException('Course not found');
      }
      return { id: course.id, authorId: course.authorId };
    }

    const resourceIdRaw = request.params.id ?? request.params.lessonId;
    const resourceId = Array.isArray(resourceIdRaw)
      ? resourceIdRaw[0]
      : resourceIdRaw;
    if (!resourceId) {
      return null;
    }

    const lesson = await this.lessonsRepository.findByIdWithCourse(resourceId);
    if (lesson) {
      return lesson.course;
    }

    const video = await this.lessonsRepository.findVideoById(resourceId);
    if (video) {
      return video.lesson.course;
    }

    const material = await this.lessonsRepository.findMaterialById(resourceId);
    if (material) {
      return material.lesson.course;
    }

    throw new NotFoundException('Resource not found');
  }
}
