import {
  BadGatewayException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Put,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { JwtPayloadUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ErrorCode } from '../../common/errors/error-codes';
import { PrismaService } from '../../prisma/prisma.service';
import {
  MailTemplateResponseDto,
  UpdateMailTemplateDto,
} from './dto/update-mail-template.dto';
import { MAIL_TEMPLATE_DEFAULTS } from './mail-templates';
import { MailService } from './mail.service';

const TEMPLATE_PLACEHOLDERS = ['{fullName}', '{email}', '{loginUrl}'];

export interface MailTestResultDto {
  ok: true;
  to: string;
  transport: string;
  messageId?: string;
  response?: string;
}

@ApiTags('admin')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/mail')
export class MailController {
  constructor(
    private readonly mailService: MailService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('templates/:id')
  @ApiOperation({
    summary:
      'An editable mail template (the built-in default until the admin saves one)',
  })
  @ApiResponse({ status: 200, type: MailTemplateResponseDto })
  async getTemplate(@Param('id') id: string): Promise<MailTemplateResponseDto> {
    const fallback = MAIL_TEMPLATE_DEFAULTS[id];
    if (!fallback) {
      throw new NotFoundException('Unknown mail template');
    }
    const saved = await this.prisma.mailTemplate.findUnique({ where: { id } });
    return {
      id,
      subject: saved?.subject ?? fallback.subject,
      body: saved?.body ?? fallback.body,
      isDefault: !saved,
      placeholders: TEMPLATE_PLACEHOLDERS,
    };
  }

  @Put('templates/:id')
  @ApiOperation({ summary: 'Save the admin version of a mail template' })
  @ApiResponse({ status: 200, type: MailTemplateResponseDto })
  async updateTemplate(
    @Param('id') id: string,
    @Body() dto: UpdateMailTemplateDto,
  ): Promise<MailTemplateResponseDto> {
    if (!MAIL_TEMPLATE_DEFAULTS[id]) {
      throw new NotFoundException('Unknown mail template');
    }
    const saved = await this.prisma.mailTemplate.upsert({
      where: { id },
      create: { id, subject: dto.subject, body: dto.body },
      update: { subject: dto.subject, body: dto.body },
    });
    return {
      id,
      subject: saved.subject,
      body: saved.body,
      isDefault: false,
      placeholders: TEMPLATE_PLACEHOLDERS,
    };
  }

  @Post('test')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Send a test email to the current admin (SMTP diagnostics)',
    description:
      '503 MAIL_NOT_CONFIGURED when SMTP is not set; 502 MAIL_DELIVERY_FAILED with the SMTP error text when the server refuses the mail.',
  })
  @ApiResponse({
    status: 200,
    description: '{ ok, to, transport, messageId, response }',
  })
  async test(@CurrentUser() admin: JwtPayloadUser): Promise<MailTestResultDto> {
    if (!this.mailService.isConfigured()) {
      throw new ServiceUnavailableException(ErrorCode.MAIL_NOT_CONFIGURED);
    }
    try {
      const info = await this.mailService.sendTestEmail(admin.email);
      return {
        ok: true,
        to: admin.email,
        transport: this.mailService.describeTransport(),
        ...(info.messageId ? { messageId: info.messageId } : {}),
        ...(info.response ? { response: info.response } : {}),
      };
    } catch (error) {
      throw new BadGatewayException({
        statusCode: HttpStatus.BAD_GATEWAY,
        message: ErrorCode.MAIL_DELIVERY_FAILED,
        detail: error instanceof Error ? error.message : String(error),
        transport: this.mailService.describeTransport(),
      });
    }
  }
}
