import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { Public } from '../../common/decorators/public.decorator';
import { CreateFeedbackDto } from './dto/create-feedback.dto';
import { FeedbackService } from './feedback.service';

@ApiTags('feedback')
@Controller('feedback')
export class FeedbackController {
  constructor(private readonly feedbackService: FeedbackService) {}

  @Public()
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 3, ttl: 10 * 60_000 } })
  @Post()
  @ApiOperation({
    summary: 'Contact form: forwards the message to the platform owner',
  })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 429, description: 'Too many messages' })
  submit(@Body() dto: CreateFeedbackDto): Promise<{ ok: true }> {
    return this.feedbackService.submit(dto);
  }
}
