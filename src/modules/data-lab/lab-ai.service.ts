import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ErrorCode } from '../../common/errors/error-codes';
import {
  asList,
  asNumber,
  asRecord,
  asText,
} from '../../common/utils/json-shape';
import { PlatformAiSettingsService } from '../ai/platform-ai-settings.service';
import { GeminiReviewClient } from '../article-review/gemini-review.client';
import {
  BACKGROUND_AI_TIMEOUT_MS,
  CHAT_TIMEOUT_MS,
  MAX_TEXT_LENGTH,
  TEXT_BATCH_LENGTH,
  type Lang,
} from './data-lab.constants';
import {
  CHAT_SCHEMA,
  CODEBOOK_SCHEMA,
  CODING_SCHEMA,
  INTERPRET_SCHEMA,
  chatInstruction,
  chatPrompt,
  codebookInstruction,
  codingInstruction,
  describeProfile,
  fragmentsPrompt,
  interpretInstruction,
  interpretPrompt,
} from './data-lab.prompts';
import type { LabOffer, LabResult } from './data-lab.types';
import { toOffers } from './lab-offers';
import { keepProven, keepProvenClaims, knownNumbers } from './number-check';

export interface Theme {
  name: string;
  description: string;
  codes: {
    name: string;
    quotes: { segment: number; text: string; mood: string }[];
  }[];
}

type Answer<T> = T & { tokens: number };

/** The assistant: it plans, explains and codes texts. It never calculates statistics. */
@Injectable()
export class LabAiService {
  constructor(
    private readonly aiSettings: PlatformAiSettingsService,
    private readonly gemini: GeminiReviewClient,
  ) {}

  async isAvailable(): Promise<boolean> {
    return (await this.aiSettings.getSubscriberChatSettings()).hasApiKey;
  }

  async chat(
    input: Parameters<typeof chatPrompt>[0] & { lang: Lang; isPro: boolean },
  ): Promise<Answer<{ reply: string; offers: LabOffer[]; dropped: number }>> {
    const { data, tokens } = await this.ask(
      chatInstruction(input.lang, input.isPro),
      chatPrompt(input),
      CHAT_SCHEMA,
      CHAT_TIMEOUT_MS,
    );
    const raw = asRecord(data);
    const known = new Set<number>();
    const texts = [
      input.topic,
      input.goal,
      input.text,
      ...input.history.filter((m) => m.fromUser).map((m) => m.text),
      input.profile ? describeProfile('', input.profile) : '',
    ];
    for (const result of input.results.length ? input.results : [EMPTY]) {
      for (const n of knownNumbers(result, ...texts)) known.add(n);
    }
    const { text, dropped } = keepProvenClaims(asText(raw.reply), known);
    if (!text) throw unavailable();
    return {
      reply: text,
      dropped,
      offers: toOffers(raw.offers, input.profile, input.isPro),
      tokens,
    };
  }

  async interpret(
    topic: string,
    goal: string,
    result: LabResult,
    lang: Lang,
    isPro: boolean,
  ): Promise<Answer<{ paragraphs: string[]; next: string[] }>> {
    const { data, tokens } = await this.ask(
      interpretInstruction(lang, isPro),
      interpretPrompt(topic, goal, result),
      INTERPRET_SCHEMA,
      CHAT_TIMEOUT_MS,
    );
    const raw = asRecord(data);
    const known = knownNumbers(result, topic, goal);
    const clean = (value: unknown, limit: number) =>
      asList(value)
        .map(asText)
        .map((text) => keepProven(text, known).text)
        .filter(Boolean)
        .slice(0, limit);
    const paragraphs = clean(raw.paragraphs, 6);
    if (!paragraphs.length) throw unavailable();
    return { paragraphs, next: clean(raw.next, 3), tokens };
  }

  /** A codebook from the whole text, then every fragment against it, part by part. */
  async codeText(
    question: string,
    segments: string[],
    lang: Lang,
  ): Promise<Answer<{ themes: Theme[]; segments: string[]; skipped: number }>> {
    const read = withinLimit(segments, MAX_TEXT_LENGTH);
    const fragments = read.map((text, index) => ({ number: index + 1, text }));
    const book = await this.ask(
      codebookInstruction(lang),
      fragmentsPrompt(question, fragments),
      CODEBOOK_SCHEMA,
      BACKGROUND_AI_TIMEOUT_MS,
    );
    const themes: Theme[] = asList(asRecord(book.data).themes)
      .map(asRecord)
      .map((theme) => ({
        name: asText(theme.name).slice(0, 120),
        description: asText(theme.description).slice(0, 400),
        codes: [...new Set(asList(theme.codes).map(asText).filter(Boolean))]
          .slice(0, 8)
          .map((name) => ({ name: name.slice(0, 120), quotes: [] })),
      }))
      .filter((theme) => theme.name && theme.codes.length)
      .slice(0, 10);
    if (!themes.length) throw unavailable();

    const codes = themes.flatMap((theme) =>
      theme.codes.map((code) => ({ theme, code })),
    );
    const list = codes
      .map(({ theme, code }, i) => `${i + 1}. ${theme.name}: ${code.name}`)
      .join('\n');
    let tokens = book.tokens;
    for (const part of batches(fragments, TEXT_BATCH_LENGTH)) {
      const answer = await this.ask(
        codingInstruction(),
        fragmentsPrompt(question, part, list),
        CODING_SCHEMA,
        BACKGROUND_AI_TIMEOUT_MS,
      );
      tokens += answer.tokens;
      for (const entry of asList(asRecord(answer.data).entries).map(asRecord)) {
        const target = codes[(asNumber(entry.code) ?? 0) - 1];
        const quote = asText(entry.quote);
        if (!target || !quote) continue;
        target.code.quotes.push({
          segment: asNumber(entry.fragment) ?? 0,
          text: quote.slice(0, 600),
          mood: asText(entry.mood),
        });
      }
    }
    return {
      themes,
      segments: read,
      skipped: segments.length - read.length,
      tokens,
    };
  }

  private async ask(
    systemInstruction: string,
    prompt: string,
    schema: object,
    timeoutMs: number,
  ): Promise<{ data: unknown; tokens: number }> {
    const apiKey = await this.aiSettings.getDecryptedSubscriberChatKey();
    if (!apiKey) throw unavailable();
    try {
      return await this.gemini.generateJson({
        apiKey,
        systemInstruction,
        prompt,
        schema,
        timeoutMs,
      });
    } catch {
      // The client has logged the reason under the name of its own service.
      throw unavailable();
    }
  }
}

const EMPTY: LabResult = {
  title: '',
  method: { name: '', why: '' },
  n: null,
  checks: [],
  tables: [],
  charts: [],
  summary: [],
  recommendations: [],
  code: { python: '', r: '', spss: '' },
};

function unavailable(): ServiceUnavailableException {
  return new ServiceUnavailableException(ErrorCode.AI_SERVICE_UNAVAILABLE);
}

function withinLimit(segments: string[], limit: number): string[] {
  let length = 0;
  const end = segments.findIndex((text) => (length += text.length) > limit);
  return end === -1 ? segments : segments.slice(0, Math.max(1, end));
}

function batches<T extends { text: string }>(items: T[], size: number): T[][] {
  const out: T[][] = [[]];
  let length = 0;
  for (const item of items) {
    if (length + item.text.length > size && out[out.length - 1].length) {
      out.push([]);
      length = 0;
    }
    out[out.length - 1].push(item);
    length += item.text.length;
  }
  return out;
}
