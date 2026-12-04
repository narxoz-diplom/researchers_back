import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { CourseOwnerGuard } from '../../common/guards/course-owner.guard';
import { CourseReviewsService } from './course-reviews.service';
import {
  CourseReviewDto,
  CreateCourseReviewDto,
  UpdateCourseReviewDto,
} from './dto/course-review.dto';

@ApiTags('courses')
@ApiBearerAuth()
@Controller('courses/:courseId/reviews')
export class CourseReviewsController {
  constructor(private readonly reviewsService: CourseReviewsService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Testimonials shown on the course page' })
  @ApiResponse({ status: 200, type: [CourseReviewDto] })
  list(@Param('courseId') courseId: string): Promise<CourseReviewDto[]> {
    return this.reviewsService.list(courseId);
  }

  @Roles(Role.AUTHOR, Role.ADMIN)
  @UseGuards(CourseOwnerGuard)
  @Post()
  @ApiOperation({ summary: 'Add a testimonial (course editors)' })
  @ApiResponse({ status: 201, type: CourseReviewDto })
  create(
    @Param('courseId') courseId: string,
    @Body() dto: CreateCourseReviewDto,
  ): Promise<CourseReviewDto> {
    return this.reviewsService.create(courseId, dto);
  }

  @Roles(Role.AUTHOR, Role.ADMIN)
  @UseGuards(CourseOwnerGuard)
  @Patch(':reviewId')
  @ApiOperation({ summary: 'Edit a testimonial (course editors)' })
  @ApiResponse({ status: 200, type: CourseReviewDto })
  update(
    @Param('courseId') courseId: string,
    @Param('reviewId') reviewId: string,
    @Body() dto: UpdateCourseReviewDto,
  ): Promise<CourseReviewDto> {
    return this.reviewsService.update(courseId, reviewId, dto);
  }

  @Roles(Role.AUTHOR, Role.ADMIN)
  @UseGuards(CourseOwnerGuard)
  @Delete(':reviewId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a testimonial (course editors)' })
  delete(
    @Param('courseId') courseId: string,
    @Param('reviewId') reviewId: string,
  ): Promise<void> {
    return this.reviewsService.delete(courseId, reviewId);
  }
}
