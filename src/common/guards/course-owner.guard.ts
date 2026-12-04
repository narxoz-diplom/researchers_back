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
import { PrismaService } from '../../prisma/prisma.service';
import { JwtPayloadUser } from '../decorators/current-user.decorator';
import { ErrorCode } from '../errors/error-codes';
import { assertApprovedAuthor } from './author-approval';
import { isCoAuthor } from './course-editing';

@Injectable()
export class CourseOwnerGuard implements CanActivate {
  constructor(
    @Inject(COURSES_REPOSITORY)
    private readonly coursesRepository: ICoursesRepository,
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

    const rawId =
      request.params.id ??
      request.params.courseId ??
      (request.body as { courseId?: string } | undefined)?.courseId;
    const courseId = Array.isArray(rawId) ? rawId[0] : rawId;

    if (!courseId) {
      throw new ForbiddenException();
    }

    const course = await this.coursesRepository.findById(courseId);
    if (!course) {
      throw new NotFoundException('Course not found');
    }

    if (
      course.authorId !== user.id &&
      !(await isCoAuthor(this.prisma, course.id, user.id))
    ) {
      throw new ForbiddenException(ErrorCode.OWNERSHIP_REQUIRED);
    }

    return true;
  }
}
