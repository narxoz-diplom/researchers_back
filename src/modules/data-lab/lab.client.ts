import {
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ErrorCode } from '../../common/errors/error-codes';
import type { Lang } from './data-lab.constants';

export interface LabRequest {
  kind:
    | 'inspect'
    | 'analysis'
    | 'run'
    | 'transform'
    | 'segments'
    | 'code'
    | 'report';
  lang: Lang;
  params?: unknown;
  file?: { data: Buffer; suffix: string };
  seconds: number;
  /** How long to stand in the queue for a free place. */
  wait?: number;
}

interface LabAnswer {
  ok: boolean;
  result?: unknown;
  message?: string;
  code?: string;
}

/** Talks to the calculation server. Only this side can reach it, over a network of their own. */
@Injectable()
export class LabClient {
  private readonly logger = new Logger(LabClient.name);

  constructor(private readonly config: ConfigService) {}

  async isUp(): Promise<boolean> {
    try {
      const response = await fetch(`${this.url()}/health`, {
        signal: AbortSignal.timeout(3000),
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  async run<T>(request: LabRequest): Promise<T> {
    const wait = request.wait ?? 10;
    let answer: LabAnswer;
    try {
      const response = await fetch(`${this.url()}/run`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Seconds': String(request.seconds),
          'X-Wait': String(wait),
        },
        body: JSON.stringify({
          kind: request.kind,
          lang: request.lang,
          params: request.params ?? {},
          seconds: request.seconds - 10,
          ...(request.file
            ? {
                file: request.file.data.toString('base64'),
                suffix: request.file.suffix,
              }
            : {}),
        }),
        signal: AbortSignal.timeout((request.seconds + wait + 15) * 1000),
      });
      answer = (await response.json()) as LabAnswer;
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown error';
      this.logger.warn(`The calculation server did not answer: ${reason}`);
      throw new ServiceUnavailableException(ErrorCode.LAB_UNAVAILABLE);
    }
    if (answer.ok) return answer.result as T;
    if (answer.code === 'busy') {
      throw new ServiceUnavailableException(ErrorCode.LAB_BUSY);
    }
    // A message of the server itself is written for the user.
    throw new UnprocessableEntityException(
      answer.message ??
        {
          timeout: ErrorCode.LAB_TIMEOUT,
          large: ErrorCode.LAB_RESULT_TOO_LARGE,
        }[answer.code ?? ''] ??
        ErrorCode.LAB_FAILED,
    );
  }

  private url(): string {
    return (
      this.config.get<string>('LAB_URL')?.trim() || 'http://127.0.0.1:8000'
    ).replace(/\/$/, '');
  }
}
