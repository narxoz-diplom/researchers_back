import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ResearchRequestStatus, Role } from '@prisma/client';
import type { JwtPayloadUser } from '../../common/decorators/current-user.decorator';
import { OptionalUser } from '../../common/decorators/optional-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard';
import { CreateResearchRequestDto } from './dto/create-research-request.dto';
import { CreateTranscriptionRequestDto } from './dto/create-transcription-request.dto';
import {
  ResearchRequestCreatedDto,
  ResearchRequestDto,
  ResearchRequestStatsDto,
} from './dto/research-request-response.dto';
import { UpdateResearchRequestDto } from './dto/update-research-request.dto';
import { ResearchRequestsService } from './research-requests.service';

@ApiTags('research-requests')
@Controller('research-requests')
export class ResearchRequestsController {
  constructor(private readonly service: ResearchRequestsService) {}

  @Public()
  @UseGuards(OptionalJwtAuthGuard, ThrottlerGuard)
  // A person sends one or two requests; more from one address is likely spam.
  @Throttle({ default: { limit: 10, ttl: 10 * 60_000 } })
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Leave a request for a research service (guests too; linked to the account when signed in)',
  })
  @ApiResponse({ status: 201, type: ResearchRequestCreatedDto })
  @ApiResponse({ status: 400, description: 'Validation failed' })
  @ApiResponse({ status: 429, description: 'Too many requests' })
  create(
    @Body() dto: CreateResearchRequestDto,
    @OptionalUser() user: JwtPayloadUser | null,
  ): Promise<ResearchRequestCreatedDto> {
    return this.service.create(dto, user);
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard, ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 10 * 60_000 } })
  @Post('transcription')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Order a transcription («Стенограмма») of an audio or video by link (guests too)',
  })
  @ApiResponse({ status: 201, type: ResearchRequestCreatedDto })
  @ApiResponse({ status: 400, description: 'Validation failed' })
  @ApiResponse({ status: 429, description: 'Too many requests' })
  createTranscription(
    @Body() dto: CreateTranscriptionRequestDto,
    @OptionalUser() user: JwtPayloadUser | null,
  ): Promise<ResearchRequestCreatedDto> {
    return this.service.createTranscription(dto, user);
  }
}

@ApiTags('research-requests')
@ApiBearerAuth()
@Controller('admin/research-requests')
@Roles(Role.ADMIN)
export class AdminResearchRequestsController {
  constructor(private readonly service: ResearchRequestsService) {}

  @Get()
  @ApiOperation({
    summary: 'Research requests, newest first (filter by status)',
  })
  @ApiQuery({ name: 'status', required: false, enum: ResearchRequestStatus })
  @ApiResponse({ status: 200, type: [ResearchRequestDto] })
  list(
    @Query(
      'status',
      new ParseEnumPipe(ResearchRequestStatus, { optional: true }),
    )
    status?: ResearchRequestStatus,
  ): Promise<ResearchRequestDto[]> {
    return this.service.listForAdmin(status);
  }

  @Get('stats')
  @ApiOperation({ summary: 'Number of research requests per status' })
  @ApiResponse({ status: 200, type: ResearchRequestStatsDto })
  stats(): Promise<ResearchRequestStatsDto> {
    return this.service.stats();
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Change the status of a request or its admin note' })
  @ApiResponse({ status: 200, type: ResearchRequestDto })
  @ApiResponse({ status: 404, description: 'Request not found' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateResearchRequestDto,
  ): Promise<ResearchRequestDto> {
    return this.service.update(id, dto);
  }
}
