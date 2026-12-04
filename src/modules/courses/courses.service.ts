import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AuthorStatus,
  CourseEnrollmentStatus,
  CourseStatus,
  Role,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { JwtPayloadUser } from '../../common/decorators/current-user.decorator';
import { isCourseSectionCategory } from '../../common/constants/course-categories';
import { ErrorCode } from '../../common/errors/error-codes';
import { EnrollmentsService } from '../enrollments/enrollments.service';
import { MediaService } from '../media/media.service';
import { LessonIndexService } from '../vector/lesson-index.service';
import { COURSES_REPOSITORY } from './courses.constants';
import type { ICoursesRepository } from './courses.repository.interface';
import {
  toCourseDetail,
  toCourseListItem,
  toCourseListItemFromAuthorCourse,
} from './courses.mapper';
import { CreateCourseDto } from './dto/create-course.dto';
import { ListCoursesQueryDto } from './dto/list-courses-query.dto';
import {
  CourseDetailDto,
  CourseListItemDto,
  PagedCoursesDto,
} from './dto/course-response.dto';
import { UpdateCourseDto } from './dto/update-course.dto';

@Injectable()
export class CoursesService {
  constructor(
    @Inject(COURSES_REPOSITORY)
    private readonly coursesRepository: ICoursesRepository,
    private readonly enrollmentsService: EnrollmentsService,
    private readonly mediaService: MediaService,
    private readonly lessonIndexService: LessonIndexService,
    private readonly prisma: PrismaService,
  ) {}

  async listCatalog(query: ListCoursesQueryDto): Promise<PagedCoursesDto> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;

    const { data, total } = await this.coursesRepository.findPublished({
      search: query.search,
      category: query.category,
      page,
      pageSize,
    });

    return {
      data: data.map(toCourseListItem),
      meta: { total, page, pageSize },
    };
  }

  /** Studio list: own courses; an admin may ask for every course (scope=all). */
  async listMine(
    user: JwtPayloadUser,
    scope?: string,
  ): Promise<CourseListItemDto[]> {
    const all = scope === 'all' && user.role === Role.ADMIN;
    const courses = await this.coursesRepository.findMine(
      all ? undefined : user.id,
    );
    return courses.map(toCourseListItem);
  }

  async getById(
    id: string,
    user: JwtPayloadUser | null,
  ): Promise<CourseDetailDto> {
    const course = await this.coursesRepository.findById(id);
    if (!course) {
      throw new NotFoundException('Course not found');
    }

    // Co-authors manage the course like its owner.
    const isEditor = user
      ? user.role === Role.ADMIN ||
        course.authorId === user.id ||
        course.coAuthors.some((c) => c.user.id === user.id)
      : false;

    this.assertCanViewCourse(course.status, isEditor);

    // Free published courses are open to everyone, sign-in included.
    const isFree =
      course.priceCents === 0 && course.status === CourseStatus.PUBLISHED;
    const hasAccess =
      isEditor ||
      isFree ||
      (user ? await this.resolveStudentAccess(course.id, user) : false);
    const includeUnpublished = isEditor;
    const myEnrollment = user
      ? await this.enrollmentsService.getMyEnrollmentForCourse(course.id, user)
      : null;
    return toCourseDetail(course, hasAccess, myEnrollment, includeUnpublished);
  }

  async create(
    user: JwtPayloadUser,
    dto: CreateCourseDto,
  ): Promise<CourseListItemDto> {
    const authorId = await this.resolveAuthorId(user, dto.authorId);
    const course = await this.coursesRepository.create({
      authorId,
      title: dto.title,
      description: dto.description,
      coverUrl: dto.coverUrl,
      priceCents: dto.priceCents,
      categories: categoriesFrom(dto),
      coAuthorIds: await this.resolveCoAuthorIds(authorId, dto.coAuthorIds),
      ...ratingFor(user, dto),
    });
    return toCourseListItemFromAuthorCourse(course);
  }

  async update(
    id: string,
    dto: UpdateCourseDto,
    user: JwtPayloadUser,
  ): Promise<CourseListItemDto> {
    const existing = await this.coursesRepository.findById(id);
    if (!existing) {
      throw new NotFoundException('Course not found');
    }

    // Only an admin may hand a course over to another author.
    const authorId =
      dto.authorId !== undefined && dto.authorId !== existing.authorId
        ? await this.resolveAuthorId(user, dto.authorId)
        : undefined;

    const course = await this.coursesRepository.update(id, {
      ...(authorId ? { authorId } : {}),
      title: dto.title,
      description: dto.description,
      coverUrl: dto.coverUrl,
      priceCents: dto.priceCents,
      categories: categoriesFrom(dto),
      coAuthorIds: await this.resolveCoAuthorIds(
        authorId ?? existing.authorId,
        dto.coAuthorIds,
      ),
      ...ratingFor(user, dto),
    });

    return toCourseListItemFromAuthorCourse(course, existing.lessons.length);
  }

  async publish(id: string): Promise<CourseListItemDto> {
    return this.changeStatus(id, CourseStatus.PUBLISHED);
  }

  async archive(id: string): Promise<CourseListItemDto> {
    return this.changeStatus(id, CourseStatus.ARCHIVED);
  }

  async draft(id: string): Promise<CourseListItemDto> {
    return this.changeStatus(id, CourseStatus.DRAFT);
  }

  async delete(id: string, user?: JwtPayloadUser): Promise<void> {
    const existing = await this.coursesRepository.findById(id);
    if (!existing) {
      throw new NotFoundException('Course not found');
    }

    // Paid enrollments are the record of money received; authors archive such
    // a course instead. Admins may still delete it, payment history included.
    if (user?.role !== Role.ADMIN) {
      const paidEnrollments = await this.prisma.courseEnrollment.count({
        where: {
          courseId: id,
          status: {
            in: [
              CourseEnrollmentStatus.PAID,
              CourseEnrollmentStatus.UNDERPAID,
              CourseEnrollmentStatus.APPROVED,
            ],
          },
        },
      });
      if (paidEnrollments > 0) {
        throw new ConflictException(ErrorCode.COURSE_HAS_PAID_ENROLLMENTS);
      }
    }

    const publicIds =
      await this.coursesRepository.findMediaPublicIdsByCourseId(id);
    await this.coursesRepository.delete(id);
    this.lessonIndexService.scheduleDeleteCourseVectors(id);
    // Storage cleanup after the course is gone: a Cloudinary error must not
    // keep a course the admin asked to delete.
    await this.mediaService.deleteCourseAssets(publicIds);
  }

  private async changeStatus(
    id: string,
    status: CourseStatus,
  ): Promise<CourseListItemDto> {
    const existing = await this.coursesRepository.findById(id);
    if (!existing) {
      throw new NotFoundException('Course not found');
    }

    if (
      status === CourseStatus.PUBLISHED &&
      (existing.categories.length === 0 ||
        !existing.categories.every(isCourseSectionCategory))
    ) {
      throw new BadRequestException(ErrorCode.COURSE_CATEGORY_REQUIRED);
    }

    const course = await this.coursesRepository.updateStatus(id, status);
    return toCourseListItemFromAuthorCourse(course, existing.lessons.length);
  }

  /** An admin may publish a course under an author's name (e.g. importing a package for them). */
  private async resolveAuthorId(
    user: JwtPayloadUser,
    requested?: string,
  ): Promise<string> {
    if (!requested || requested === user.id) {
      return user.id;
    }
    if (user.role !== Role.ADMIN) {
      throw new ForbiddenException(ErrorCode.FORBIDDEN_ROLE);
    }
    const author = await this.prisma.user.findUnique({
      where: { id: requested },
      select: { id: true, role: true, authorStatus: true },
    });
    const canOwn =
      author &&
      (author.role === Role.ADMIN ||
        (author.role === Role.AUTHOR &&
          author.authorStatus === AuthorStatus.APPROVED));
    if (!canOwn) {
      throw new BadRequestException(ErrorCode.AUTHOR_NOT_APPROVED);
    }
    return author.id;
  }

  /**
   * Co-authors edit the course like its owner (only ownership transfer stays
   * admin-only). Each must be able to own a course (admin or approved author);
   * the owner is never duplicated into the list. `undefined` leaves the stored
   * list as is.
   */
  private async resolveCoAuthorIds(
    ownerId: string,
    requested?: string[],
  ): Promise<string[] | undefined> {
    if (requested === undefined) {
      return undefined;
    }
    const ids = [...new Set(requested)].filter((id) => id !== ownerId);
    if (ids.length === 0) {
      return [];
    }
    const users = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, role: true, authorStatus: true },
    });
    const usable = new Set(
      users
        .filter(
          (u) =>
            u.role === Role.ADMIN ||
            (u.role === Role.AUTHOR &&
              u.authorStatus === AuthorStatus.APPROVED),
        )
        .map((u) => u.id),
    );
    if (ids.some((id) => !usable.has(id))) {
      throw new BadRequestException(ErrorCode.AUTHOR_NOT_APPROVED);
    }
    return ids;
  }

  private assertCanViewCourse(status: CourseStatus, isEditor: boolean): void {
    if (isEditor) {
      return;
    }

    if (status !== CourseStatus.PUBLISHED) {
      throw new NotFoundException('Course not found');
    }
  }

  private async resolveStudentAccess(
    courseId: string,
    user: JwtPayloadUser,
  ): Promise<boolean> {
    if (user.role === Role.SUBSCRIBER) {
      return this.enrollmentsService.hasApprovedAccess(user.id, courseId);
    }

    return false;
  }
}

/** `categories` wins; the deprecated single `category` still works for old clients. */
function categoriesFrom(dto: {
  categories?: string[];
  category?: string;
}): string[] | undefined {
  if (dto.categories !== undefined) return dto.categories;
  if (dto.category !== undefined) return [dto.category];
  return undefined;
}

/** Ratings are curated by admins; authors cannot set their own. */
function ratingFor(
  user: JwtPayloadUser,
  dto: { ratingAvg?: number; ratingCount?: number },
): { ratingAvg?: number; ratingCount?: number } {
  if (user.role !== Role.ADMIN) return {};
  return { ratingAvg: dto.ratingAvg, ratingCount: dto.ratingCount };
}
