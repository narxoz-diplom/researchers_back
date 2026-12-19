import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { memoryStorage } from 'multer';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { JwtPayloadUser } from '../../common/decorators/current-user.decorator';
import { ErrorCode } from '../../common/errors/error-codes';
import { UPLOAD_CEILING_MB } from './data-lab.constants';
import { DataLabService } from './data-lab.service';
import {
  LabLangDto,
  LabMessageDto,
  LabProjectDto,
  LabReportDto,
  LabRunDto,
} from './dto/data-lab.dto';
import { LabAccessService } from './lab-access.service';
import { ProPaymentsService } from './pro-payments.service';

const REPORT_TYPES = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

@ApiTags('data-lab')
@ApiBearerAuth()
@Controller('data-lab')
export class DataLabController {
  constructor(
    private readonly service: DataLabService,
    private readonly access: LabAccessService,
    private readonly payments: ProPaymentsService,
  ) {}

  @Get('status')
  @ApiOperation({ summary: 'Plan, limits, what is used and what works now' })
  getStatus(@CurrentUser() user: JwtPayloadUser) {
    return this.access.status(user);
  }

  @Post('payments')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Say that PRO has been paid through Kaspi QR' })
  declarePayment(@CurrentUser() user: JwtPayloadUser) {
    return this.payments.declare(user);
  }

  @Get('projects')
  listProjects(@CurrentUser() user: JwtPayloadUser) {
    return this.service.listProjects(user.id);
  }

  @Post('projects')
  createProject(
    @CurrentUser() user: JwtPayloadUser,
    @Body() dto: LabProjectDto,
  ) {
    return this.service.createProject(user, dto);
  }

  @Get('projects/:id')
  getProject(@CurrentUser() user: JwtPayloadUser, @Param('id') id: string) {
    return this.service.getProject(user.id, id);
  }

  @Put('projects/:id')
  updateProject(
    @CurrentUser() user: JwtPayloadUser,
    @Param('id') id: string,
    @Body() dto: LabProjectDto,
  ) {
    return this.service.updateProject(user.id, id, dto);
  }

  @Delete('projects/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a study with its files and results' })
  deleteProject(@CurrentUser() user: JwtPayloadUser, @Param('id') id: string) {
    return this.service.deleteProject(user.id, id);
  }

  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('projects/:id/files')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload data; kept encrypted until it expires' })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: UPLOAD_CEILING_MB * 1024 * 1024, files: 1 },
    }),
  )
  addFile(
    @CurrentUser() user: JwtPayloadUser,
    @Param('id') id: string,
    @Body() dto: LabLangDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    if (!file?.buffer?.length) {
      throw new BadRequestException(ErrorCode.LAB_FILE_REQUIRED);
    }
    // Multer reads the header as latin1; names here are often Cyrillic.
    const name = Buffer.from(file.originalname, 'latin1').toString('utf8');
    return this.service.addFile(
      user,
      id,
      { name, data: file.buffer },
      dto.lang,
    );
  }

  @Post('projects/:id/demo')
  @ApiOperation({ summary: 'Add the sample data made up for practice' })
  addDemoFile(
    @CurrentUser() user: JwtPayloadUser,
    @Param('id') id: string,
    @Body() dto: LabLangDto,
  ) {
    return this.service.addDemoFile(user, id, dto.lang);
  }

  @Get('files/:id')
  getFile(@CurrentUser() user: JwtPayloadUser, @Param('id') id: string) {
    return this.service.getFile(user.id, id);
  }

  @Get('files/:id/content')
  @Header('Cache-Control', 'no-store')
  async downloadFile(
    @CurrentUser() user: JwtPayloadUser,
    @Param('id') id: string,
  ): Promise<StreamableFile> {
    const { name, data } = await this.service.downloadFile(user.id, id);
    return new StreamableFile(data, {
      type: 'application/octet-stream',
      disposition: `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
    });
  }

  @Delete('files/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteFile(@CurrentUser() user: JwtPayloadUser, @Param('id') id: string) {
    return this.service.deleteFile(user.id, id);
  }

  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('projects/:id/analyses')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: 'Start an analysis',
    description:
      'Returns at once; ask GET analyses/:id until it is not RUNNING.',
  })
  run(
    @CurrentUser() user: JwtPayloadUser,
    @Param('id') id: string,
    @Body() dto: LabRunDto,
  ) {
    return this.service.run(user, id, dto);
  }

  @Get('analyses')
  @ApiOperation({ summary: 'Own history over all studies' })
  listAnalyses(@CurrentUser() user: JwtPayloadUser) {
    return this.service.listAnalyses(user.id);
  }

  @Get('analyses/:id')
  getAnalysis(@CurrentUser() user: JwtPayloadUser, @Param('id') id: string) {
    return this.service.getAnalysis(user, id);
  }

  @Delete('analyses/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteAnalysis(@CurrentUser() user: JwtPayloadUser, @Param('id') id: string) {
    return this.service.deleteAnalysis(user.id, id);
  }

  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('analyses/:id/interpretation')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Explain a result',
    description:
      'Tables go to Google Gemini, rows of the file do not. Sentences with numbers that were not calculated are removed.',
  })
  interpret(
    @CurrentUser() user: JwtPayloadUser,
    @Param('id') id: string,
    @Body() dto: LabLangDto,
  ) {
    return this.service.interpret(user, id, dto.lang);
  }

  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('projects/:id/messages')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Ask the assistant' })
  sendMessage(
    @CurrentUser() user: JwtPayloadUser,
    @Param('id') id: string,
    @Body() dto: LabMessageDto,
  ) {
    return this.service.sendMessage(user, id, dto);
  }

  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('projects/:id/report')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Word or Excel report (PRO)' })
  async report(
    @CurrentUser() user: JwtPayloadUser,
    @Param('id') id: string,
    @Body() dto: LabReportDto,
  ): Promise<StreamableFile> {
    const data = await this.service.report(user, id, dto);
    return new StreamableFile(data, { type: REPORT_TYPES[dto.format] });
  }
}
