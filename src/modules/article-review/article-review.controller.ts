import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { JwtPayloadUser } from '../../common/decorators/current-user.decorator';
import { ArticleReviewService } from './article-review.service';
import {
  ArticleReviewDto,
  ArticleReviewStatusDto,
} from './dto/article-review-response.dto';
import { ReviewArticleDto } from './dto/review-article.dto';

@ApiTags('article-review')
@ApiBearerAuth()
@Controller('article-review')
export class ArticleReviewController {
  constructor(private readonly service: ArticleReviewService) {}

  @Get('status')
  @ApiOperation({
    summary: 'Whether the AI article review works and how many are left',
  })
  @ApiResponse({ status: 200, type: ArticleReviewStatusDto })
  getStatus(
    @CurrentUser() user: JwtPayloadUser,
  ): Promise<ArticleReviewStatusDto> {
    return this.service.getStatus(user.id);
  }

  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Review a manuscript before it goes to a journal',
    description:
      'The text goes to Google Gemini and is neither stored nor logged here.',
  })
  @ApiResponse({ status: 200, type: ArticleReviewDto })
  @ApiResponse({ status: 403, description: 'ARTICLE_REVIEW_LIMIT_EXCEEDED' })
  @ApiResponse({ status: 503, description: 'ARTICLE_REVIEW_UNAVAILABLE' })
  review(
    @CurrentUser() user: JwtPayloadUser,
    @Body() dto: ReviewArticleDto,
  ): Promise<ArticleReviewDto> {
    return this.service.review(user.id, dto);
  }
}
