import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ErrorCode } from '../../common/errors/error-codes';
import {
  ARTICLE_REVIEW_DEFAULT_MODEL,
  ARTICLE_REVIEW_FALLBACK_MODELS,
  ARTICLE_REVIEW_TIMEOUT_MS,
} from './article-review.constants';

const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
/** Answers worth asking another model about: busy, slow, gone or broken for a while. */
const RETRY_STATUSES = new Set([404, 408, 429, 500, 502, 503, 504]);
/** Less time than this is not enough for another model to answer. */
const MIN_ATTEMPT_MS = 4_000;
/** The share of the time left that one model gets while another attempt can still follow. */
const ATTEMPT_SHARE = 0.6;
/** A busy model should not keep a person waiting long before the next one is asked. */
const ATTEMPT_MAX_MS = 15_000;
/** Busy answers come within seconds, so the models are asked once more if time allows. */
const ROUNDS = 2;
const ROUND_PAUSE_MS = 1_000;

class GeminiStatusError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(`status=${status} ${message}`);
  }
}

interface GeminiResponse {
  candidates?: {
    finishReason?: string;
    content?: { parts?: { text?: string; thought?: boolean }[] };
  }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { totalTokenCount?: number };
}

export interface GeminiJsonRequest {
  apiKey: string;
  systemInstruction: string;
  prompt: string;
  schema: object;
  timeoutMs?: number;
}

/** Asks Gemini for one JSON answer. Never logs the prompt: it holds an unpublished article. */
@Injectable()
export class GeminiReviewClient {
  private readonly logger = new Logger(GeminiReviewClient.name);

  constructor(private readonly config: ConfigService) {}

  async generateJson(
    request: GeminiJsonRequest,
  ): Promise<{ data: unknown; tokens: number }> {
    const models = this.models();
    const attempts = Array.from({ length: ROUNDS }, () => models).flat();
    const deadline =
      Date.now() + (request.timeoutMs ?? ARTICLE_REVIEW_TIMEOUT_MS);

    for (const [index, model] of attempts.entries()) {
      if (index > 0 && index % models.length === 0) {
        // Every model was busy a moment ago: after a short pause one is often free.
        if (deadline - Date.now() < ROUND_PAUSE_MS + MIN_ATTEMPT_MS) break;
        await this.pause(ROUND_PAUSE_MS);
      }
      const left = deadline - Date.now();
      if (index > 0 && left < MIN_ATTEMPT_MS) break;
      const canFollow =
        index < attempts.length - 1 && left >= 2 * MIN_ATTEMPT_MS;
      try {
        const answer = await this.ask(
          model,
          request,
          canFollow
            ? Math.min(Math.round(left * ATTEMPT_SHARE), ATTEMPT_MAX_MS)
            : left,
        );
        if (index > 0) {
          this.logger.log(
            `Gemini answered via ${model} on attempt ${index + 1} of ${attempts.length}`,
          );
        }
        return answer;
      } catch (error) {
        this.logger.warn(
          `Gemini answer via ${model} failed: ${reasonOf(error)}`,
        );
        // A wrong key or request fails the same way with every model.
        if (
          error instanceof GeminiStatusError &&
          !RETRY_STATUSES.has(error.status)
        ) {
          break;
        }
      }
    }
    throw new ServiceUnavailableException(ErrorCode.ARTICLE_REVIEW_UNAVAILABLE);
  }

  /** The first model, then the ones asked in turn when it fails. */
  private models(): string[] {
    const first =
      this.config.get<string>('ARTICLE_REVIEW_MODEL')?.trim() ||
      ARTICLE_REVIEW_DEFAULT_MODEL;
    const listed = (
      this.config.get<string>('ARTICLE_REVIEW_FALLBACK_MODELS') ?? ''
    )
      .split(',')
      .map((model) => model.trim())
      .filter(Boolean);
    return [
      ...new Set([
        first,
        ...(listed.length > 0 ? listed : ARTICLE_REVIEW_FALLBACK_MODELS),
      ]),
    ];
  }

  private pause(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private async ask(
    model: string,
    request: GeminiJsonRequest,
    timeoutMs: number,
  ): Promise<{ data: unknown; tokens: number }> {
    const response = await fetch(`${GEMINI_URL}/${model}:generateContent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': request.apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: request.systemInstruction }] },
        contents: [{ role: 'user', parts: [{ text: request.prompt }] }],
        generationConfig: {
          maxOutputTokens: 16_384,
          thinkingConfig: { thinkingLevel: 'low' },
          responseFormat: {
            text: { mimeType: 'APPLICATION_JSON', schema: request.schema },
          },
        },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new GeminiStatusError(response.status, errorMessage(body));
    }

    const payload = (await response.json()) as GeminiResponse;
    const candidate = payload.candidates?.[0];
    const text = (candidate?.content?.parts ?? [])
      .filter((part) => !part.thought)
      .map((part) => part.text ?? '')
      .join('');
    if (!text) {
      throw new Error(
        `empty answer, reason=${candidate?.finishReason ?? payload.promptFeedback?.blockReason ?? 'unknown'}`,
      );
    }

    return {
      data: JSON.parse(text) as unknown,
      tokens: payload.usageMetadata?.totalTokenCount ?? 0,
    };
  }
}

/** A JSON.parse message can quote the answer, so only its kind is logged. */
function reasonOf(error: unknown): string {
  if (error instanceof SyntaxError) return 'answer is not valid JSON';
  return error instanceof Error ? error.message : 'unknown error';
}

function errorMessage(body: string): string {
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } };
    return (parsed.error?.message ?? '').slice(0, 300);
  } catch {
    return '';
  }
}
