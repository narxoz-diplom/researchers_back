import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { JwtPayloadUser } from '../../common/decorators/current-user.decorator';
import { SearchJournalsDto } from './dto/search-journals.dto';
import { JournalFinderService } from './journal-finder.service';

@ApiTags('journal-finder')
@ApiBearerAuth()
@Controller('journal-finder')
export class JournalFinderController {
  constructor(private readonly service: JournalFinderService) {}

  @Get('status')
  @ApiOperation({ summary: 'Plan, searches left and which data is loaded' })
  getStatus(@CurrentUser() user: JwtPayloadUser) {
    return this.service.getStatus(user.id);
  }

  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('searches')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Find journals that fit an article',
    description:
      'The text goes to Google Gemini, its English summary to OpenAlex. Scopus status comes only from the official source list.',
  })
  search(@CurrentUser() user: JwtPayloadUser, @Body() dto: SearchJournalsDto) {
    return this.service.search(user.id, dto);
  }

  @Get('searches')
  @ApiOperation({ summary: 'Own search history' })
  listSearches(@CurrentUser() user: JwtPayloadUser) {
    return this.service.listSearches(user.id);
  }

  @Get('searches/:id')
  getSearch(@CurrentUser() user: JwtPayloadUser, @Param('id') id: string) {
    return this.service.getSearch(user.id, id);
  }

  @Delete('searches/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteSearch(@CurrentUser() user: JwtPayloadUser, @Param('id') id: string) {
    return this.service.deleteSearch(user.id, id);
  }

  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('searches/:id/advice')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'AI Research Advisor for one search (PRO)' })
  advise(@CurrentUser() user: JwtPayloadUser, @Param('id') id: string) {
    return this.service.advise(user.id, id);
  }

  @Get('favorites')
  listFavorites(@CurrentUser() user: JwtPayloadUser) {
    return this.service.listFavorites(user.id);
  }

  @Put('favorites/:journalId')
  @HttpCode(HttpStatus.NO_CONTENT)
  addFavorite(
    @CurrentUser() user: JwtPayloadUser,
    @Param('journalId') journalId: string,
  ) {
    return this.service.addFavorite(user.id, journalId);
  }

  @Delete('favorites/:journalId')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeFavorite(
    @CurrentUser() user: JwtPayloadUser,
    @Param('journalId') journalId: string,
  ) {
    return this.service.removeFavorite(user.id, journalId);
  }
}
