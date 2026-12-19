import {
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
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { JwtPayloadUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { SearchKzJournalsDto } from './dto/search-kz-journals.dto';
import { KzJournalsService } from './kz-journals.service';

@ApiTags('kz-journals')
@ApiBearerAuth()
@Controller('kz-journals')
export class KzJournalsController {
  constructor(private readonly service: KzJournalsService) {}

  @Public()
  @Get()
  @Header('Cache-Control', 'public, max-age=3600')
  @ApiOperation({
    summary: 'Journals of the official list with links to their sites',
  })
  getCatalog() {
    return this.service.getCatalog();
  }

  @Get('status')
  @ApiOperation({ summary: 'Plan and selections left this month' })
  getStatus(@CurrentUser() user: JwtPayloadUser) {
    return this.service.getStatus(user.id);
  }

  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('searches')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Choose journals of the list for an article',
    description:
      'The text goes to Google Gemini, which only picks journals from the list.',
  })
  search(
    @CurrentUser() user: JwtPayloadUser,
    @Body() dto: SearchKzJournalsDto,
  ) {
    return this.service.search(user.id, dto);
  }

  @Get('searches')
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

  @Get('favorites')
  @ApiOperation({ summary: 'Ids of own favourite journals' })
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
