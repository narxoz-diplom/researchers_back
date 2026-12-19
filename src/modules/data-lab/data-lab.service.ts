import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import {
  LabStatus,
  Prisma,
  type LabAnalysis,
  type LabFile,
  type LabProject,
} from '@prisma/client';
import type { JwtPayloadUser } from '../../common/decorators/current-user.decorator';
import { ErrorCode } from '../../common/errors/error-codes';
import { asText } from '../../common/utils/json-shape';
import { PrismaService } from '../../prisma/prisma.service';
import { DEMO_CSV, DEMO_NAME } from './data/demo.data';
import {
  ANALYSIS_SECONDS,
  CODE_SECONDS,
  FREE_FORMATS,
  FREE_KINDS,
  MAX_CODE_LENGTH,
  MAX_MESSAGES,
  MAX_PARAMS_LENGTH,
  MAX_PROJECTS,
  PRO_FORMATS,
  QUICK_SECONDS,
  type Lang,
} from './data-lab.constants';
import type { LabProfile, LabResult } from './data-lab.types';
import {
  toAnalysisView,
  toFileView,
  toMessageView,
  toProjectView,
} from './data-lab.views';
import type {
  LabMessageDto,
  LabProjectDto,
  LabReportDto,
  LabRunDto,
} from './dto/data-lab.dto';
import { LabAccessService, type LabPlan } from './lab-access.service';
import { LabAiService } from './lab-ai.service';
import { LabStorageService } from './lab-storage.service';
import { LabClient } from './lab.client';

const FREE_RUN_KINDS: readonly string[] = FREE_KINDS;
/** A run in the background may stand in the queue longer than a person would wait. */
const QUEUE_SECONDS = 150;

interface NewFile {
  name: string;
  suffix: string;
  data: Buffer;
  profile: LabProfile;
  keepDays: number;
  isDemo?: boolean;
}

/** Studies of a user: files, analyses, the talk with the assistant and reports. */
@Injectable()
export class DataLabService {
  private readonly logger = new Logger(DataLabService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: LabAccessService,
    private readonly storage: LabStorageService,
    private readonly lab: LabClient,
    private readonly ai: LabAiService,
  ) {}

  // ---------------------------------------------------------------- studies

  async listProjects(userId: string) {
    const rows = await this.prisma.labProject.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
      take: MAX_PROJECTS.pro,
      include: { _count: { select: { files: true, analyses: true } } },
    });
    return rows.map((row) => ({
      ...toProjectView(row),
      files: row._count.files,
      analyses: row._count.analyses,
    }));
  }

  async createProject(user: JwtPayloadUser, dto: LabProjectDto) {
    const { isPro } = await this.access.planOf(user);
    const count = await this.prisma.labProject.count({
      where: { userId: user.id },
    });
    if (count >= (isPro ? MAX_PROJECTS.pro : MAX_PROJECTS.free)) {
      throw new ConflictException(ErrorCode.LAB_PROJECT_LIMIT_EXCEEDED);
    }
    return toProjectView(
      await this.prisma.labProject.create({
        data: { userId: user.id, topic: dto.topic, goal: dto.goal ?? '' },
      }),
    );
  }

  async updateProject(userId: string, id: string, dto: LabProjectDto) {
    await this.ownProject(userId, id);
    return toProjectView(
      await this.prisma.labProject.update({
        where: { id },
        data: { topic: dto.topic, goal: dto.goal ?? '' },
      }),
    );
  }

  async getProject(userId: string, id: string) {
    const project = await this.ownProject(userId, id);
    const [files, analyses, messages] = await Promise.all([
      this.prisma.labFile.findMany({
        where: { projectId: id },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.labAnalysis.findMany({
        where: { projectId: id },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      this.prisma.labMessage.findMany({
        where: { projectId: id },
        orderBy: { createdAt: 'desc' },
        take: MAX_MESSAGES,
      }),
    ]);
    return {
      ...toProjectView(project),
      files: files.map(toFileView),
      analyses: analyses.map(toAnalysisView),
      messages: messages.reverse().map(toMessageView),
    };
  }

  async deleteProject(userId: string, id: string): Promise<void> {
    await this.ownProject(userId, id);
    const [files, analyses] = await Promise.all([
      this.prisma.labFile.findMany({ where: { projectId: id } }),
      this.prisma.labAnalysis.findMany({ where: { projectId: id } }),
    ]);
    await this.prisma.labProject.delete({ where: { id } });
    await this.storage.remove(
      ...files.flatMap((f) => [f.dataKey, f.profileKey]),
      ...analyses.map((a) => a.resultKey),
    );
  }

  // ------------------------------------------------------------------ files

  async addFile(
    user: JwtPayloadUser,
    projectId: string,
    upload: { name: string; data: Buffer },
    lang: Lang,
  ) {
    const plan = await this.access.planOf(user);
    await this.ownProject(user.id, projectId);
    const suffix = /\.([a-z0-9]{1,5})$/i.exec(upload.name)?.[1]?.toLowerCase();
    if (!suffix || !PRO_FORMATS.includes(suffix)) {
      throw new BadRequestException(ErrorCode.LAB_FORMAT_UNSUPPORTED);
    }
    if (!plan.isPro && !FREE_FORMATS.includes(suffix)) {
      throw new ForbiddenException(ErrorCode.PRO_REQUIRED);
    }
    if (upload.data.length > plan.limits.fileMb * 1024 * 1024) {
      throw new PayloadTooLargeException(ErrorCode.LAB_FILE_TOO_LARGE);
    }
    await this.checkFileCount(user.id, plan);
    const profile = await this.lab.run<LabProfile>({
      kind: 'inspect',
      lang,
      file: { data: upload.data, suffix },
      seconds: QUICK_SECONDS,
    });
    return toFileView(
      await this.saveFile(
        user.id,
        projectId,
        {
          name: upload.name.slice(0, 200),
          suffix,
          data: upload.data,
          profile,
          keepDays: plan.limits.keepDays,
        },
        plan.limits.files,
      ),
    );
  }

  /** Data made up for practice: anyone may have it, it takes no place among own files. */
  async addDemoFile(user: JwtPayloadUser, projectId: string, lang: Lang) {
    const plan = await this.access.planOf(user);
    await this.ownProject(user.id, projectId);
    const ready = await this.prisma.labFile.findFirst({
      where: { projectId, isDemo: true },
    });
    if (ready) return toFileView(ready);
    const data = Buffer.from(DEMO_CSV);
    const profile = await this.lab.run<LabProfile>({
      kind: 'inspect',
      lang,
      file: { data, suffix: 'csv' },
      seconds: QUICK_SECONDS,
    });
    return toFileView(
      await this.saveFile(user.id, projectId, {
        name: DEMO_NAME,
        suffix: 'csv',
        data,
        profile,
        keepDays: plan.limits.keepDays,
        isDemo: true,
      }),
    );
  }

  async getFile(userId: string, id: string) {
    const file = await this.ownFile(userId, id);
    return {
      ...toFileView(file),
      profile: await this.storage.getJson<LabProfile>(file.profileKey),
    };
  }

  async downloadFile(userId: string, id: string) {
    const file = await this.ownFile(userId, id);
    return { name: file.name, data: await this.storage.get(file.dataKey) };
  }

  async deleteFile(userId: string, id: string): Promise<void> {
    const file = await this.prisma.labFile.findFirst({ where: { id, userId } });
    if (!file) throw new NotFoundException(ErrorCode.NOT_FOUND);
    await this.prisma.labFile.delete({ where: { id } });
    await this.storage.remove(file.dataKey, file.profileKey);
  }

  private async checkFileCount(userId: string, plan: LabPlan): Promise<void> {
    const count = await this.prisma.labFile.count({
      where: { userId, isDemo: false },
    });
    if (count >= plan.limits.files) {
      throw new ForbiddenException(ErrorCode.LAB_FILE_LIMIT_EXCEEDED);
    }
  }

  /** With a limit, the files are counted once more under a lock: two uploads at once are one too many. */
  private async saveFile(
    userId: string,
    projectId: string,
    file: NewFile,
    limit?: number,
  ): Promise<LabFile> {
    const dataKey = await this.storage.put(file.data);
    const profileKey = await this.storage.putJson(file.profile);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
        if (limit !== undefined) {
          const count = await tx.labFile.count({
            where: { userId, isDemo: false },
          });
          if (count >= limit) {
            throw new ForbiddenException(ErrorCode.LAB_FILE_LIMIT_EXCEEDED);
          }
        }
        await tx.labProject.updateMany({
          where: { id: projectId },
          data: { updatedAt: new Date() },
        });
        return tx.labFile.create({
          data: {
            userId,
            projectId,
            name: file.name,
            suffix: file.suffix,
            size: file.data.length,
            isText: file.profile.kind === 'text',
            isDemo: file.isDemo ?? false,
            dataKey,
            profileKey,
            expiresAt: daysFromNow(file.keepDays),
          },
        });
      });
    } catch (error) {
      await this.storage.remove(dataKey, profileKey);
      throw error;
    }
  }

  // --------------------------------------------------------------- analyses

  /** Starts the work and returns at once; the page asks for the result until it is ready. */
  async run(user: JwtPayloadUser, projectId: string, dto: LabRunDto) {
    const plan = await this.access.planOf(user);
    const project = await this.ownProject(user.id, projectId);
    const file = await this.ownFile(user.id, dto.fileId);
    if (file.projectId !== projectId) {
      throw new NotFoundException(ErrorCode.NOT_FOUND);
    }
    checkParams(dto, file);

    // FREE gets one advanced analysis, on the sample data only.
    const isDemo = !plan.isPro && !FREE_RUN_KINDS.includes(dto.kind);
    const demoKind = !['python', 'r', 'transform'].includes(dto.kind);
    if (isDemo && !(file.isDemo && demoKind)) {
      throw new ForbiddenException(ErrorCode.PRO_REQUIRED);
    }
    const running = await this.prisma.labAnalysis.count({
      where: { userId: user.id, status: LabStatus.RUNNING },
    });
    if (running >= (plan.isPro ? 2 : 1)) {
      throw new ConflictException(ErrorCode.LAB_RUN_IN_PROGRESS);
    }
    if (dto.kind === 'transform') await this.checkFileCount(user.id, plan);

    const refunds: (() => Promise<void>)[] = [];
    const refund = async () => {
      for (const back of refunds.splice(0)) await back();
    };
    let row: LabAnalysis;
    try {
      refunds.push(
        await this.access.take(user.id, 'runCount', plan.limits.runsPerDay),
      );
      if (dto.kind === 'qualitative') {
        refunds.push(
          await this.access.take(user.id, 'aiCount', plan.limits.aiPerDay),
        );
      }
      if (isDemo) refunds.push(await this.access.takeDemo(user.id));
      row = await this.prisma.labAnalysis.create({
        data: {
          userId: user.id,
          projectId,
          fileId: file.id,
          fileName: file.name,
          kind: dto.kind,
          params: dto.params as Prisma.InputJsonObject,
          isDemo,
          expiresAt: daysFromNow(plan.limits.keepDays),
        },
      });
    } catch (error) {
      await refund();
      throw error;
    }
    void this.perform(row, project, file, dto, plan, refund);
    return toAnalysisView(row);
  }

  /** Never throws: nobody waits for it, the outcome is written to the row. */
  private async perform(
    row: LabAnalysis,
    project: LabProject,
    file: LabFile,
    dto: LabRunDto,
    plan: LabPlan,
    refund: () => Promise<void>,
  ): Promise<void> {
    try {
      const result = await this.calculate(project, file, dto, plan);
      const resultKey = await this.storage.putJson(result);
      const saved = await this.prisma.labAnalysis.updateMany({
        where: { id: row.id, status: LabStatus.RUNNING },
        data: {
          status: LabStatus.DONE,
          title: result.title.slice(0, 200),
          resultKey,
          finishedAt: new Date(),
        },
      });
      // The study was deleted meanwhile.
      if (saved.count === 0) await this.storage.remove(resultKey);
      else await this.touch(project.id);
    } catch (error) {
      const known = error instanceof HttpException;
      if (!known) {
        this.logger.error(
          `Analysis ${row.kind} failed: ${error instanceof Error ? error.name : 'unknown error'}`,
        );
      }
      // Code that runs out of time has used the server: that attempt counts.
      const spent =
        known && error.message === (ErrorCode.LAB_TIMEOUT as string);
      if (!spent) await refund().catch(() => undefined);
      await this.prisma.labAnalysis
        .updateMany({
          where: { id: row.id },
          data: {
            status: LabStatus.FAILED,
            error: (known ? error.message : ErrorCode.LAB_FAILED).slice(
              0,
              1000,
            ),
            finishedAt: new Date(),
          },
        })
        .catch(() => undefined);
    }
  }

  private async calculate(
    project: LabProject,
    file: LabFile,
    dto: LabRunDto,
    plan: LabPlan,
  ): Promise<LabResult> {
    const { lang, params } = dto;
    const base = {
      lang,
      file: {
        data: await this.storage.get(file.dataKey),
        suffix: file.suffix,
      },
      wait: QUEUE_SECONDS,
    };
    switch (dto.kind) {
      case 'python':
      case 'r':
        return this.lab.run<LabResult>({
          ...base,
          kind: 'run',
          params: { language: dto.kind, code: params.code },
          seconds: CODE_SECONDS + 10,
        });
      case 'transform':
        return this.clean(project, file, dto, plan, base);
      case 'qualitative': {
        const { segments } = await this.lab.run<{ segments: string[] }>({
          ...base,
          kind: 'segments',
          params: { column: params.column },
          seconds: QUICK_SECONDS,
        });
        const question =
          asText(params.question).slice(0, 1000) ||
          project.goal ||
          project.topic;
        const { tokens, ...coded } = await this.ai.codeText(
          question,
          segments,
          lang,
        );
        await this.access.addTokens(project.userId, tokens);
        return this.lab.run<LabResult>({
          kind: 'code',
          lang,
          params: coded,
          seconds: ANALYSIS_SECONDS,
          wait: QUEUE_SECONDS,
        });
      }
      default:
        return this.lab.run<LabResult>({
          ...base,
          kind: 'analysis',
          params: { ...params, analysis: dto.kind },
          seconds: ANALYSIS_SECONDS,
        });
    }
  }

  /** Cleaning makes a new file next to the old one, so nothing is lost. */
  private async clean(
    project: LabProject,
    file: LabFile,
    dto: LabRunDto,
    plan: LabPlan,
    base: { lang: Lang; file: { data: Buffer; suffix: string }; wait: number },
  ): Promise<LabResult> {
    const out = await this.lab.run<{
      file: string;
      log: string[];
      profile: LabProfile;
    }>({
      ...base,
      kind: 'transform',
      params: { steps: dto.params.steps },
      seconds: ANALYSIS_SECONDS,
    });
    const ru = dto.lang === 'ru';
    const stem = file.name.replace(/\.[^.]+$/, '').slice(0, 150);
    const name = `${stem} (${ru ? 'обработан' : 'өңделген'}).csv`;
    await this.saveFile(
      project.userId,
      project.id,
      {
        name,
        suffix: 'csv',
        data: Buffer.from(out.file, 'base64'),
        profile: out.profile,
        keepDays: plan.limits.keepDays,
      },
      plan.limits.files,
    );
    return {
      title: ru ? 'Обработка данных' : 'Деректі өңдеу',
      method: {
        name: 'pandas',
        why: ru
          ? `Исходный файл не изменён, результат сохранён как «${name}».`
          : `Бастапқы файл өзгерген жоқ, нәтиже «${name}» атымен сақталды.`,
      },
      n: out.profile.kind === 'table' ? out.profile.rows : null,
      checks: [],
      tables: [],
      charts: [],
      summary: out.log,
      recommendations: [
        ru
          ? 'Опишите эти шаги в разделе «Методы» статьи.'
          : 'Бұл қадамдарды мақаланың «Әдістер» бөлімінде сипаттаңыз.',
      ],
      code: { python: '', r: '', spss: '' },
    };
  }

  async listAnalyses(userId: string) {
    const rows = await this.prisma.labAnalysis.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { project: { select: { topic: true } } },
    });
    return rows.map((row) => ({
      ...toAnalysisView(row),
      topic: row.project.topic,
    }));
  }

  async getAnalysis(user: JwtPayloadUser, id: string) {
    const row = await this.ownAnalysis(user.id, id);
    const result = row.resultKey
      ? await this.storage.getJson<LabResult>(row.resultKey)
      : null;
    // Code and SPSS syntax belong to PRO; the demo shows them as well.
    if (result && !row.isDemo && !(await this.access.planOf(user)).isPro) {
      result.code = { python: '', r: '', spss: '' };
    }
    return {
      ...toAnalysisView(row),
      params: row.params,
      interpretation: row.interpretation,
      result,
    };
  }

  async deleteAnalysis(userId: string, id: string): Promise<void> {
    const row = await this.ownAnalysis(userId, id);
    await this.prisma.labAnalysis.delete({ where: { id } });
    await this.storage.remove(row.resultKey);
  }

  // -------------------------------------------------------------- assistant

  async interpret(user: JwtPayloadUser, id: string, lang: Lang) {
    const plan = await this.access.planOf(user);
    const row = await this.ownAnalysis(user.id, id);
    if (!row.resultKey) throw new NotFoundException(ErrorCode.NOT_FOUND);
    const result = await this.storage.getJson<LabResult>(row.resultKey);
    const project = await this.ownProject(user.id, row.projectId);
    const refund = await this.access.take(
      user.id,
      'aiCount',
      plan.limits.aiPerDay,
    );
    try {
      const { tokens, ...answer } = await this.ai.interpret(
        project.topic,
        project.goal,
        result,
        lang,
        plan.isPro,
      );
      await this.prisma.labAnalysis.updateMany({
        where: { id },
        data: { interpretation: answer },
      });
      await this.access.addTokens(user.id, tokens);
      return answer;
    } catch (error) {
      await refund();
      throw error;
    }
  }

  async sendMessage(
    user: JwtPayloadUser,
    projectId: string,
    dto: LabMessageDto,
  ) {
    const plan = await this.access.planOf(user);
    const project = await this.ownProject(user.id, projectId);
    const file = dto.fileId ? await this.ownFile(user.id, dto.fileId) : null;
    const [history, results, profile] = await Promise.all([
      this.prisma.labMessage.findMany({
        where: { projectId },
        orderBy: { createdAt: 'desc' },
        take: 8,
      }),
      this.recentResults(projectId),
      file
        ? this.storage.getJson<LabProfile>(file.profileKey)
        : Promise.resolve(null),
    ]);
    const refund = await this.access.take(
      user.id,
      'aiCount',
      plan.limits.aiPerDay,
    );
    try {
      const answer = await this.ai.chat({
        topic: project.topic,
        goal: project.goal,
        fileName: file?.name ?? null,
        profile,
        results,
        history: history.reverse(),
        text: dto.text,
        lang: dto.lang,
        isPro: plan.isPro,
      });
      const now = Date.now();
      const pair = await this.prisma.$transaction([
        this.prisma.labMessage.create({
          data: {
            projectId,
            fromUser: true,
            text: dto.text,
            createdAt: new Date(now),
          },
        }),
        this.prisma.labMessage.create({
          data: {
            projectId,
            fromUser: false,
            text: answer.reply,
            offers: answer.offers as unknown as Prisma.InputJsonArray,
            createdAt: new Date(now + 1),
          },
        }),
      ]);
      await this.access.addTokens(user.id, answer.tokens);
      await this.touch(projectId);
      return pair.map(toMessageView);
    } catch (error) {
      await refund();
      throw error;
    }
  }

  private async recentResults(projectId: string): Promise<LabResult[]> {
    const rows = await this.prisma.labAnalysis.findMany({
      where: { projectId, status: LabStatus.DONE, resultKey: { not: null } },
      orderBy: { createdAt: 'desc' },
      take: 4,
    });
    const found = await Promise.all(
      rows.map((row) =>
        this.storage
          .getJson<LabResult>(row.resultKey as string)
          .catch(() => null),
      ),
    );
    return found.filter((result) => result !== null);
  }

  // ----------------------------------------------------------------- report

  async report(user: JwtPayloadUser, projectId: string, dto: LabReportDto) {
    const { isPro } = await this.access.planOf(user);
    if (!isPro) throw new ForbiddenException(ErrorCode.PRO_REQUIRED);
    const project = await this.ownProject(user.id, projectId);
    const rows = await this.prisma.labAnalysis.findMany({
      where: {
        projectId,
        id: { in: dto.analysisIds },
        status: LabStatus.DONE,
        resultKey: { not: null },
      },
      orderBy: { createdAt: 'asc' },
    });
    if (!rows.length) throw new NotFoundException(ErrorCode.NOT_FOUND);
    const results = await Promise.all(
      rows.map(async (row) => ({
        ...(await this.storage.getJson<LabResult>(row.resultKey as string)),
        interpretation:
          (row.interpretation as { paragraphs?: string[] } | null)
            ?.paragraphs ?? [],
      })),
    );
    const { file } = await this.lab.run<{ file: string }>({
      kind: 'report',
      lang: dto.lang,
      params: {
        format: dto.format,
        project: {
          title: project.topic,
          goal: project.goal,
          date: new Intl.DateTimeFormat('ru-RU', {
            timeZone: 'Asia/Almaty',
          }).format(new Date()),
        },
        results,
      },
      seconds: QUICK_SECONDS,
    });
    return Buffer.from(file, 'base64');
  }

  // ---------------------------------------------------------------- clean-up

  /** Old files and results go for good; so does anything in the storage that nothing refers to. */
  async removeExpired(now = new Date()): Promise<number> {
    const where = { expiresAt: { lt: now } };
    const [files, analyses] = await Promise.all([
      this.prisma.labFile.findMany({ where }),
      this.prisma.labAnalysis.findMany({ where }),
    ]);
    await this.prisma.labFile.deleteMany({
      where: { id: { in: files.map((f) => f.id) } },
    });
    await this.prisma.labAnalysis.deleteMany({
      where: { id: { in: analyses.map((a) => a.id) } },
    });
    await this.storage.remove(
      ...files.flatMap((f) => [f.dataKey, f.profileKey]),
      ...analyses.map((a) => a.resultKey),
    );

    const stored = await this.storage.listSettled();
    if (stored.length) {
      const [usedFiles, usedResults] = await Promise.all([
        this.prisma.labFile.findMany({
          select: { dataKey: true, profileKey: true },
        }),
        this.prisma.labAnalysis.findMany({
          where: { resultKey: { not: null } },
          select: { resultKey: true },
        }),
      ]);
      const used = new Set<string | null>([
        ...usedFiles.flatMap((f) => [f.dataKey, f.profileKey]),
        ...usedResults.map((a) => a.resultKey),
      ]);
      await this.storage.remove(...stored.filter((name) => !used.has(name)));
    }
    return files.length + analyses.length;
  }

  /** Runs cut off by a restart would otherwise stay «running» for ever. */
  async failStale(startedBefore: Date): Promise<void> {
    await this.prisma.labAnalysis.updateMany({
      where: {
        status: LabStatus.RUNNING,
        createdAt: { lt: startedBefore },
      },
      data: {
        status: LabStatus.FAILED,
        error: ErrorCode.LAB_FAILED,
        finishedAt: new Date(),
      },
    });
  }

  // -------------------------------------------------------------- ownership

  private async ownProject(userId: string, id: string): Promise<LabProject> {
    const row = await this.prisma.labProject.findFirst({
      where: { id, userId },
    });
    if (!row) throw new NotFoundException(ErrorCode.NOT_FOUND);
    return row;
  }

  private async ownFile(userId: string, id: string): Promise<LabFile> {
    const row = await this.prisma.labFile.findFirst({ where: { id, userId } });
    if (!row) throw new NotFoundException(ErrorCode.NOT_FOUND);
    if (row.expiresAt < new Date()) {
      throw new NotFoundException(ErrorCode.LAB_FILE_GONE);
    }
    return row;
  }

  private async ownAnalysis(userId: string, id: string): Promise<LabAnalysis> {
    const row = await this.prisma.labAnalysis.findFirst({
      where: { id, userId },
    });
    if (!row) throw new NotFoundException(ErrorCode.NOT_FOUND);
    return row;
  }

  private async touch(projectId: string): Promise<void> {
    await this.prisma.labProject.updateMany({
      where: { id: projectId },
      data: { updatedAt: new Date() },
    });
  }
}

/** What the calculation server does not check itself. */
export function checkParams(
  dto: Pick<LabRunDto, 'kind' | 'params' | 'consent'>,
  file: Pick<LabFile, 'isText'>,
): void {
  if (JSON.stringify(dto.params).length > MAX_PARAMS_LENGTH) {
    throw new BadRequestException('params are too long');
  }
  const { code, column } = dto.params;
  if (dto.kind === 'python' || dto.kind === 'r') {
    if (typeof code !== 'string' || code.length > MAX_CODE_LENGTH) {
      throw new BadRequestException('code must be a text');
    }
  }
  if (dto.kind === 'qualitative') {
    // The answers of people go to Google: only after an explicit yes.
    if (dto.consent !== true) {
      throw new BadRequestException(ErrorCode.LAB_CONSENT_REQUIRED);
    }
    if (!file.isText && typeof column !== 'string') {
      throw new BadRequestException('column is required');
    }
  } else if (file.isText) {
    throw new BadRequestException(ErrorCode.LAB_TABLE_REQUIRED);
  }
}

function daysFromNow(days: number): Date {
  return new Date(Date.now() + days * 86_400_000);
}
