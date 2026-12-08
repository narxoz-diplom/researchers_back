import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MailService } from '../mail/mail.service';
import { TelegramService } from '../telegram/telegram.service';
import { CreateFeedbackDto } from './dto/create-feedback.dto';

@Injectable()
export class FeedbackService {
  private readonly logger = new Logger(FeedbackService.name);

  constructor(
    private readonly mailService: MailService,
    private readonly telegramService: TelegramService,
    private readonly configService: ConfigService,
  ) {}

  async submit(dto: CreateFeedbackDto): Promise<{ ok: true }> {
    if (dto.website?.trim()) {
      this.logger.warn(`Feedback honeypot filled, dropped (${dto.email})`);
      return { ok: true };
    }

    const to = this.configService.get<string>(
      'FEEDBACK_NOTIFY_EMAIL',
      this.configService.get<string>(
        'REGISTRATION_NOTIFY_EMAIL',
        'akbayanbekarystankyzy@gmail.com',
      ),
    );

    const [mail, telegram] = await Promise.allSettled([
      this.mailService.sendTemplatedEmail({
        to,
        subject: `Кері байланыс: ${dto.name}`,
        replyTo: dto.email,
        body: [
          'Сайттағы кері байланыс формасынан жаңа хат келді.',
          '',
          `Аты-жөні: ${dto.name}`,
          `Email: ${dto.email}`,
          '',
          dto.message,
          '',
          'Жауап беру үшін осы хатқа «Жауап беру» батырмасын басыңыз.',
        ].join('\n'),
      }),
      this.telegramService.notifyFeedback(dto),
    ]);

    for (const [channel, result] of [
      ['mail', mail],
      ['telegram', telegram],
    ] as const) {
      if (result.status === 'rejected') {
        this.logger.error(
          `Feedback ${channel} delivery for ${dto.email} failed: ${String(result.reason)}`,
        );
      }
    }

    // One working channel is enough; losing the message silently is not.
    if (mail.status === 'rejected' && telegram.status === 'rejected') {
      throw new ServiceUnavailableException('FEEDBACK_DELIVERY_FAILED');
    }
    return { ok: true };
  }
}
