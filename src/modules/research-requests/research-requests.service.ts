import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ResearchRequestStatus } from '@prisma/client';
import type { JwtPayloadUser } from '../../common/decorators/current-user.decorator';
import { ErrorCode } from '../../common/errors/error-codes';
import { PrismaService } from '../../prisma/prisma.service';
import { TelegramService } from '../telegram/telegram.service';
import { CreateResearchRequestDto } from './dto/create-research-request.dto';
import { CreateTranscriptionRequestDto } from './dto/create-transcription-request.dto';
import type { ResearchContactDto } from './dto/research-contact.dto';
import {
  ResearchRequestCreatedDto,
  ResearchRequestDto,
  ResearchRequestStatsDto,
} from './dto/research-request-response.dto';
import { UpdateResearchRequestDto } from './dto/update-research-request.dto';
import { TRANSCRIPTION_SERVICE_ID } from './research-services.constants';

/** The admin list shows the newest requests; older ones stay in the database. */
const ADMIN_LIST_LIMIT = 300;

@Injectable()
export class ResearchRequestsService {
  private readonly logger = new Logger(ResearchRequestsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly telegramService: TelegramService,
  ) {}

  async create(
    dto: CreateResearchRequestDto,
    user: JwtPayloadUser | null,
  ): Promise<ResearchRequestCreatedDto> {
    if (this.isSpam(dto)) return this.spamReply();

    const request = await this.prisma.researchRequest.create({
      data: {
        serviceId: dto.serviceId,
        fullName: dto.fullName,
        email: dto.email,
        phone: dto.phone ?? null,
        organization: dto.organization ?? null,
        problem: dto.problem,
        goal: dto.goal,
        dataInfo: dto.dataInfo ?? null,
        deadline: dto.deadline ?? null,
        language: dto.language ?? 'ru',
        userId: user?.id ?? null,
      },
    });

    void this.telegramService
      .notifyResearchRequest({
        serviceId: request.serviceId,
        fullName: request.fullName,
        email: request.email,
        phone: request.phone,
        organization: request.organization,
        problem: dto.problem,
        goal: dto.goal,
        dataInfo: request.dataInfo,
        deadline: request.deadline,
        submittedAt: request.createdAt,
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        this.logger.error(
          `Telegram research request notification error: ${message}`,
        );
      });

    return { id: request.id, createdAt: request.createdAt };
  }

  async createTranscription(
    dto: CreateTranscriptionRequestDto,
    user: JwtPayloadUser | null,
  ): Promise<ResearchRequestCreatedDto> {
    if (this.isSpam(dto)) return this.spamReply();

    const request = await this.prisma.researchRequest.create({
      data: {
        serviceId: TRANSCRIPTION_SERVICE_ID,
        fullName: dto.fullName,
        email: dto.email,
        phone: dto.phone ?? null,
        organization: dto.organization ?? null,
        mediaUrl: dto.mediaUrl,
        mediaLanguage: dto.mediaLanguage,
        durationMinutes: dto.durationMinutes ?? null,
        dataInfo: dto.details ?? null,
        deadline: dto.deadline ?? null,
        language: dto.language ?? 'ru',
        userId: user?.id ?? null,
      },
    });

    void this.telegramService
      .notifyTranscriptionRequest({
        fullName: request.fullName,
        email: request.email,
        phone: request.phone,
        organization: request.organization,
        mediaUrl: dto.mediaUrl,
        mediaLanguage: dto.mediaLanguage,
        durationMinutes: request.durationMinutes,
        details: request.dataInfo,
        deadline: request.deadline,
        submittedAt: request.createdAt,
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        this.logger.error(
          `Telegram transcription request notification error: ${message}`,
        );
      });

    return { id: request.id, createdAt: request.createdAt };
  }

  async listForAdmin(
    status?: ResearchRequestStatus,
  ): Promise<ResearchRequestDto[]> {
    return this.prisma.researchRequest.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: 'desc' },
      take: ADMIN_LIST_LIMIT,
    });
  }

  async stats(): Promise<ResearchRequestStatsDto> {
    const groups = await this.prisma.researchRequest.groupBy({
      by: ['status'],
      _count: { _all: true },
    });
    const stats: ResearchRequestStatsDto = {
      NEW: 0,
      IN_PROGRESS: 0,
      DONE: 0,
      REJECTED: 0,
    };
    for (const group of groups) {
      stats[group.status] = group._count._all;
    }
    return stats;
  }

  /** Bots fill every field, the hidden one included: answer as usual, store nothing. */
  private isSpam(dto: ResearchContactDto): boolean {
    if (!dto.website?.trim()) return false;
    this.logger.warn(`Research request dropped by the spam trap: ${dto.email}`);
    return true;
  }

  private spamReply(): ResearchRequestCreatedDto {
    return { id: 'received', createdAt: new Date() };
  }

  async update(
    id: string,
    dto: UpdateResearchRequestDto,
  ): Promise<ResearchRequestDto> {
    const existing = await this.prisma.researchRequest.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(ErrorCode.NOT_FOUND);
    }

    return this.prisma.researchRequest.update({
      where: { id },
      data: {
        ...(dto.status ? { status: dto.status } : {}),
        ...(dto.adminNote !== undefined
          ? { adminNote: dto.adminNote === '' ? null : dto.adminNote }
          : {}),
      },
    });
  }
}
