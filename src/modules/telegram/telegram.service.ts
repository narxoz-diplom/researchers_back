import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  RESEARCH_DEADLINE_TITLES_RU,
  RESEARCH_SERVICE_TITLES_RU,
  TRANSCRIPTION_DEADLINE_TITLES_RU,
  TRANSCRIPTION_LANGUAGE_TITLES_RU,
  TRANSCRIPTION_SERVICE_TITLE_RU,
  type TranscriptionDeadline,
  type TranscriptionLanguage,
  type ResearchDeadline,
  type ResearchServiceId,
} from '../research-requests/research-services.constants';

export type EnrollmentTelegramEvent =
  | 'request'
  | 'resubmit'
  | 'purchase'
  | 'cancel';

export interface EnrollmentTelegramPayload {
  email: string;
  courseTitle: string;
  submittedAt: Date;
  event: EnrollmentTelegramEvent;
  paidAmountCents?: number;
  expectedAmountCents?: number;
}

@Injectable()
export class TelegramService implements OnModuleInit {
  private readonly logger = new Logger(TelegramService.name);
  private botToken: string | null = null;
  private chatId: string | null = null;

  constructor(private readonly configService: ConfigService) {}

  onModuleInit(): void {
    this.botToken =
      this.configService.get<string>('TELEGRAM_BOT_TOKEN')?.trim() || null;
    this.chatId =
      this.configService.get<string>('TELEGRAM_CHAT_ID')?.trim() || null;

    if (!this.botToken || !this.chatId) {
      this.logger.warn(
        'Telegram is not configured; enrollment notifications will be logged to the console',
      );
      return;
    }

    this.logger.log('Telegram enrollment notifications enabled');
    void this.verifyBot().catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`Telegram bot verification failed: ${message}`);
    });
  }

  async notifyEnrollment(payload: EnrollmentTelegramPayload): Promise<void> {
    const title = this.titleForEvent(payload.event);
    const when = this.formatDate(payload.submittedAt);

    const amountLine =
      payload.paidAmountCents != null
        ? `💰 <b>Сумма:</b> ${this.escapeHtml(this.formatKzt(payload.paidAmountCents))}${
            payload.expectedAmountCents != null
              ? ` / ${this.escapeHtml(this.formatKzt(payload.expectedAmountCents))}`
              : ''
          }`
        : null;

    const text = [
      `📩 <b>${this.escapeHtml(title)}</b>`,
      '',
      `👤 <b>Email:</b> ${this.escapeHtml(payload.email)}`,
      `📚 <b>Курс:</b> ${this.escapeHtml(payload.courseTitle)}`,
      `🕐 <b>Дата:</b> ${this.escapeHtml(when)}`,
      ...(amountLine ? ['', amountLine] : []),
    ].join('\n');

    await this.sendMessage(
      text,
      `${title} — ${payload.email} — ${payload.courseTitle}`,
    );
  }

  async notifyAuthorApplication(payload: {
    email: string;
    fullName: string;
    legalName: string;
    submittedAt: Date;
    resubmitted: boolean;
  }): Promise<void> {
    const title = payload.resubmitted
      ? 'Повторная заявка автора — проверьте оферту'
      : 'Новый автор принял оферту';
    const text = [
      `🧑‍🏫 <b>${this.escapeHtml(title)}</b>`,
      '',
      `👤 <b>Имя:</b> ${this.escapeHtml(payload.fullName)}`,
      `📄 <b>По оферте:</b> ${this.escapeHtml(payload.legalName)}`,
      `✉️ <b>Email:</b> ${this.escapeHtml(payload.email)}`,
      `🕐 <b>Дата:</b> ${this.escapeHtml(this.formatDate(payload.submittedAt))}`,
      '',
      payload.resubmitted
        ? 'Решение — в админке: «Авторы».'
        : 'Автор уже может создавать курсы. Отозвать доступ можно в админке: «Авторы».',
    ].join('\n');

    await this.sendMessage(text, `${title} — ${payload.email}`);
  }

  async notifyFeedback(payload: {
    name: string;
    email: string;
    message: string;
  }): Promise<void> {
    const text = [
      '💬 <b>Новое сообщение с сайта (обратная связь)</b>',
      '',
      `👤 <b>Имя:</b> ${this.escapeHtml(payload.name)}`,
      `✉️ <b>Email:</b> ${this.escapeHtml(payload.email)}`,
      '',
      this.escapeHtml(payload.message),
    ].join('\n');

    await this.sendMessage(text, `Feedback — ${payload.email}`);
  }

  async notifyResearchRequest(payload: {
    serviceId: string;
    fullName: string;
    email: string;
    phone: string | null;
    organization: string | null;
    problem: string;
    goal: string;
    dataInfo: string | null;
    deadline: string | null;
    submittedAt: Date;
  }): Promise<void> {
    const service =
      RESEARCH_SERVICE_TITLES_RU[payload.serviceId as ResearchServiceId] ??
      payload.serviceId;
    const deadline = payload.deadline
      ? (RESEARCH_DEADLINE_TITLES_RU[payload.deadline as ResearchDeadline] ??
        payload.deadline)
      : null;
    // Telegram caps a message at 4096 characters: long answers are cut short.
    const clip = (value: string) =>
      this.escapeHtml(value.length > 700 ? `${value.slice(0, 700)}…` : value);

    const text = [
      `🔬 <b>Новая заявка на исследование</b>`,
      '',
      `🧭 <b>Услуга:</b> ${this.escapeHtml(service)}`,
      `👤 <b>Имя:</b> ${this.escapeHtml(payload.fullName)}`,
      `✉️ <b>Email:</b> ${this.escapeHtml(payload.email)}`,
      ...(payload.phone
        ? [`📞 <b>Телефон:</b> ${this.escapeHtml(payload.phone)}`]
        : []),
      ...(payload.organization
        ? [`🏛 <b>Организация:</b> ${this.escapeHtml(payload.organization)}`]
        : []),
      ...(deadline ? [`⏱ <b>Сроки:</b> ${this.escapeHtml(deadline)}`] : []),
      `🕐 <b>Дата:</b> ${this.escapeHtml(this.formatDate(payload.submittedAt))}`,
      '',
      `<b>Проблема:</b>\n${clip(payload.problem)}`,
      '',
      `<b>Что нужно выяснить:</b>\n${clip(payload.goal)}`,
      ...(payload.dataInfo
        ? ['', `<b>Данные / респонденты:</b>\n${clip(payload.dataInfo)}`]
        : []),
      '',
      'Заявка — в админке: «Заявки на исследования».',
    ].join('\n');

    await this.sendMessage(
      text,
      `Заявка на исследование — ${payload.email} — ${service}`,
    );
  }

  async notifyTranscriptionRequest(payload: {
    fullName: string;
    email: string;
    phone: string | null;
    organization: string | null;
    mediaUrl: string;
    mediaLanguage: string;
    durationMinutes: number | null;
    details: string | null;
    deadline: string | null;
    submittedAt: Date;
  }): Promise<void> {
    const language =
      TRANSCRIPTION_LANGUAGE_TITLES_RU[
        payload.mediaLanguage as TranscriptionLanguage
      ] ?? payload.mediaLanguage;
    const deadline = payload.deadline
      ? (TRANSCRIPTION_DEADLINE_TITLES_RU[
          payload.deadline as TranscriptionDeadline
        ] ?? payload.deadline)
      : null;
    const details = payload.details
      ? this.escapeHtml(
          payload.details.length > 700
            ? `${payload.details.slice(0, 700)}…`
            : payload.details,
        )
      : null;

    const text = [
      `📝 <b>Новая заявка: ${TRANSCRIPTION_SERVICE_TITLE_RU.toLowerCase()}</b>`,
      '',
      `🔗 <b>Запись:</b> ${this.escapeHtml(payload.mediaUrl)}`,
      `🗣 <b>Язык:</b> ${this.escapeHtml(language)}`,
      ...(payload.durationMinutes
        ? [`⏳ <b>Длительность:</b> ~${payload.durationMinutes} мин`]
        : []),
      ...(deadline ? [`⏱ <b>Сроки:</b> ${this.escapeHtml(deadline)}`] : []),
      `👤 <b>Имя:</b> ${this.escapeHtml(payload.fullName)}`,
      `✉️ <b>Email:</b> ${this.escapeHtml(payload.email)}`,
      ...(payload.phone
        ? [`📞 <b>Телефон:</b> ${this.escapeHtml(payload.phone)}`]
        : []),
      ...(payload.organization
        ? [`🏛 <b>Организация:</b> ${this.escapeHtml(payload.organization)}`]
        : []),
      `🕐 <b>Дата:</b> ${this.escapeHtml(this.formatDate(payload.submittedAt))}`,
      ...(details ? ['', `<b>Пожелания:</b>\n${details}`] : []),
      '',
      'Заявка — в админке: «Заявки на исследования».',
    ].join('\n');

    await this.sendMessage(
      text,
      `${TRANSCRIPTION_SERVICE_TITLE_RU} — ${payload.email}`,
    );
  }

  async notifyProPayment(payload: {
    email: string;
    amount: number;
    days: number;
    submittedAt: Date;
  }): Promise<void> {
    const text = [
      '💳 <b>Оплата PRO через Kaspi QR — проверьте</b>',
      '',
      `👤 <b>Email:</b> ${this.escapeHtml(payload.email)}`,
      `💰 <b>Сумма:</b> ${this.escapeHtml(this.formatKzt(payload.amount * 100))} за ${payload.days} дн.`,
      `🕐 <b>Дата:</b> ${this.escapeHtml(this.formatDate(payload.submittedAt))}`,
      '',
      'Подтвердить — в админке: «Data Analysis Lab» → «Оплаты».',
    ].join('\n');

    await this.sendMessage(text, `Оплата PRO — ${payload.email}`);
  }

  private titleForEvent(event: EnrollmentTelegramEvent): string {
    switch (event) {
      case 'purchase':
        return 'Оплата Kaspi QR — проверьте';
      case 'resubmit':
        return 'Повторная заявка на курс';
      case 'cancel':
        return 'Клиент отменил заявку на курс';
      default:
        return 'Новая заявка на курс';
    }
  }

  private async verifyBot(): Promise<void> {
    if (!this.botToken) return;

    const response = await fetch(
      `https://api.telegram.org/bot${this.botToken}/getMe`,
    );
    if (!response.ok) {
      const body = await response.text();
      throw new Error(`getMe failed (${response.status}): ${body}`);
    }

    const data = (await response.json()) as {
      ok: boolean;
      result?: { username?: string };
    };
    if (!data.ok) {
      throw new Error('getMe returned ok=false');
    }

    this.logger.log(
      `Telegram bot connected: @${data.result?.username ?? 'unknown'}`,
    );
  }

  private async sendMessage(text: string, devFallback: string): Promise<void> {
    if (!this.botToken || !this.chatId) {
      this.logger.warn(`Telegram (dev): ${devFallback}`);
      return;
    }

    const response = await fetch(
      `https://api.telegram.org/bot${this.botToken}/sendMessage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: this.chatId,
          text,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        }),
      },
    );

    if (!response.ok) {
      const body = await response.text();
      if (body.includes('chat not found')) {
        this.logger.error(
          'Telegram sendMessage failed: chat not found. Open the bot in Telegram, send /start, then set TELEGRAM_CHAT_ID from getUpdates (see README).',
        );
        return;
      }
      throw new Error(`sendMessage failed (${response.status}): ${body}`);
    }

    this.logger.log('Telegram notification sent');
  }

  private formatKzt(cents: number): string {
    return `${(cents / 100).toLocaleString('ru-RU')} ₸`;
  }

  private formatDate(date: Date): string {
    return new Intl.DateTimeFormat('ru-RU', {
      dateStyle: 'short',
      timeStyle: 'short',
      timeZone: 'Asia/Almaty',
    }).format(date);
  }

  private escapeHtml(value: string): string {
    return value
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;');
  }
}
