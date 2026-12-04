import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CourseStatus, Role } from '@prisma/client';
import { Request } from 'express';
import { LESSONS_REPOSITORY } from '../../modules/lessons/lessons.constants';
import type { ILessonsRepository } from '../../modules/lessons/lessons.repository.interface';
import { EnrollmentsService } from '../../modules/enrollments/enrollments.service';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtPayloadUser } from '../decorators/current-user.decorator';
import { ErrorCode } from '../errors/error-codes';
import { isCoAuthor } from './course-editing';

@Injectable()
export class SubscriptionGuard implements CanActivate {
  constructor(
    private readonly enrollmentsService: EnrollmentsService,
    @Inject(LESSONS_REPOSITORY)
    private readonly lessonsRepository: ILessonsRepository,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: JwtPayloadUser }>();
    const user = request.user;

    const rawId = request.params.id ?? request.params.lessonId;
    const lessonId = Array.isArray(rawId) ? rawId[0] : rawId;
    if (!lessonId) {
      throw new ForbiddenException();
    }

    const lesson = await this.lessonsRepository.findByIdWithCourse(lessonId);
    if (!lesson) {
      throw new NotFoundException('Lesson not found');
    }

    // Free published courses are open to everyone, sign-in included.
    if (
      lesson.isPublished &&
      lesson.course.status === CourseStatus.PUBLISHED &&
      lesson.course.priceCents === 0
    ) {
      return true;
    }

    // Published = listed in the course program. The content itself is paid:
    // only the author, admins and students with an approved enrollment read it.
    if (!user) {
      throw new ForbiddenException(ErrorCode.SUBSCRIPTION_REQUIRED);
    }

    if (user.role === Role.ADMIN) {
      return true;
    }

    // Co-authors read lessons like the course owner.
    if (
      lesson.course.authorId === user.id ||
      (await isCoAuthor(this.prisma, lesson.course.id, user.id))
    ) {
      return true;
    }

    if (!lesson.isPublished) {
      throw new NotFoundException('Lesson not found');
    }

    const hasAccess = await this.enrollmentsService.hasApprovedAccess(
      user.id,
      lesson.course.id,
    );
    if (!hasAccess) {
      throw new ForbiddenException(ErrorCode.SUBSCRIPTION_REQUIRED);
    }

    return true;
  }
}
