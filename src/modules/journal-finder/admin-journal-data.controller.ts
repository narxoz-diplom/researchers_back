import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JournalDataKind, Role } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator';
import { PlatformAiSettingsService } from '../ai/platform-ai-settings.service';
import {
  ImportRowsDto,
  OpenAlexKeyDto,
  StartImportDto,
} from './dto/journal-data.dto';
import { JournalRegistryService } from './journal-registry.service';

@ApiTags('admin-journal-data')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/journal-data')
export class AdminJournalDataController {
  constructor(
    private readonly registry: JournalRegistryService,
    private readonly settings: PlatformAiSettingsService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Which journal data is loaded and how old it is' })
  async get() {
    const [scopus, metrics, openAlex, gemini] = await Promise.all([
      this.registry.describe(JournalDataKind.SCOPUS),
      this.registry.describe(JournalDataKind.METRICS),
      this.settings.getOpenAlexSettings(),
      this.settings.getSubscriberChatSettings(),
    ]);
    return { scopus, metrics, openAlex, hasGeminiKey: gemini.hasApiKey };
  }

  @Put('openalex-key')
  saveKey(@Body() dto: OpenAlexKeyDto) {
    return this.settings.upsertOpenAlexKey(dto.apiKey);
  }

  @Delete('openalex-key')
  deleteKey() {
    return this.settings.deleteOpenAlexKey();
  }

  @Post('imports')
  @ApiOperation({
    summary: 'Start loading a file; the old data works until it is finished',
  })
  start(@Body() dto: StartImportDto) {
    return this.registry.startImport(dto);
  }

  @Post('imports/:id/rows')
  @HttpCode(HttpStatus.NO_CONTENT)
  addRows(@Param('id') id: string, @Body() dto: ImportRowsDto) {
    return this.registry.addRows(id, dto);
  }

  @Post('imports/:id/finish')
  @HttpCode(HttpStatus.OK)
  finish(@Param('id') id: string) {
    return this.registry.finishImport(id);
  }

  @Delete('imports/:kind')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @Param('kind', new ParseEnumPipe(JournalDataKind)) kind: JournalDataKind,
  ) {
    return this.registry.removeImports(kind);
  }
}
