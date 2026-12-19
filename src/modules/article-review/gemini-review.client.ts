import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ErrorCode } from '../../common/errors/error-codes';
import {
  ARTICLE_REVIEW_DEFAULT_MODEL,
  ARTICLE_REVIEW_TIMEOUT_MS,
} from './article-review.constants';

const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models';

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
    const model =
      this.config.get<string>('ARTICLE_REVIEW_MODEL')?.trim() ||
      ARTICLE_REVIEW_DEFAULT_MODEL;

    try {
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
        signal: AbortSignal.timeout(
          request.timeoutMs ?? ARTICLE_REVIEW_TIMEOUT_MS,
        ),
      });

      if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new Error(`status=${response.status} ${errorMessage(body)}`);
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
    } catch (error) {
      // A JSON.parse message can quote the answer, so only its kind is logged.
      const reason =
        error instanceof SyntaxError
          ? 'answer is not valid JSON'
          : error instanceof Error
            ? error.message
            : 'unknown error';
      this.logger.warn(`Gemini answer via ${model} failed: ${reason}`);
      throw new ServiceUnavailableException(
        ErrorCode.ARTICLE_REVIEW_UNAVAILABLE,
      );
    }
  }
}

function errorMessage(body: string): string {
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } };
    return (parsed.error?.message ?? '').slice(0, 300);
  } catch {
    return '';
  }
}
