import { Module } from '@nestjs/common';
import { VectorModule } from '../vector/vector.module';
import { CourseOwnerGuard } from '../../common/guards/course-owner.guard';
import { EnrollmentsModule } from '../enrollments/enrollments.module';
import { MediaModule } from '../media/media.module';
import { COURSES_REPOSITORY } from './courses.constants';
import { CoursesController } from './courses.controller';
import { CoursesService } from './courses.service';
import { CourseReviewsController } from './course-reviews.controller';
import { CourseReviewsService } from './course-reviews.service';
import { PrismaCoursesRepository } from './prisma-courses.repository';

@Module({
  imports: [EnrollmentsModule, MediaModule, VectorModule],
  controllers: [CoursesController, CourseReviewsController],
  providers: [
    CoursesService,
    CourseReviewsService,
    CourseOwnerGuard,
    {
      provide: COURSES_REPOSITORY,
      useClass: PrismaCoursesRepository,
    },
  ],
  exports: [CoursesService, COURSES_REPOSITORY, CourseOwnerGuard],
})
export class CoursesModule {}
