import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { JwtPayloadUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import {
  LabPageQueryDto,
  LabSettingsDto,
  LabStatsQueryDto,
  ProPaymentsQueryDto,
} from './dto/data-lab.dto';
import { LabAdminService } from './lab-admin.service';
import { LabSettingsService } from './lab-settings.service';
import { ProPaymentsService } from './pro-payments.service';

@ApiTags('data-lab')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/data-lab')
export class AdminDataLabController {
  constructor(
    private readonly admin: LabAdminService,
    private readonly settings: LabSettingsService,
    private readonly payments: ProPaymentsService,
  ) {}

  @Get('settings')
  @ApiOperation({ summary: 'Limits of the plans and the price of PRO' })
  getSettings() {
    return this.settings.get();
  }

  @Put('settings')
  updateSettings(@Body() dto: LabSettingsDto) {
    return this.settings.update({ ...dto, proPrice: dto.proPrice ?? null });
  }

  @Get('stats')
  @ApiOperation({ summary: 'Use of the lab; no contents of users' })
  getStats(@Query() query: LabStatsQueryDto) {
    return this.admin.stats(query.days ?? 30);
  }

  @Get('analyses')
  @ApiOperation({ summary: 'Who ran what and when, without data and results' })
  getHistory(@Query() query: LabPageQueryDto) {
    return this.admin.history(query.page ?? 1);
  }

  @Get('payments')
  listPayments(@Query() query: ProPaymentsQueryDto) {
    return this.payments.list(query.status, query.page ?? 1);
  }

  @Post('payments/:id/confirm')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'The money has come: opens or extends PRO' })
  confirm(@CurrentUser() admin: JwtPayloadUser, @Param('id') id: string) {
    return this.payments.confirm(admin.id, id);
  }

  @Post('payments/:id/reject')
  @HttpCode(HttpStatus.NO_CONTENT)
  reject(@CurrentUser() admin: JwtPayloadUser, @Param('id') id: string) {
    return this.payments.reject(admin.id, id);
  }
}
