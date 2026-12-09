/**
 * Research services offered on the site. The texts live in the frontend
 * (ru / kk); the API keeps only the ids so a request names a real service.
 * Keep in sync with researchers_front/src/features/research-services/services.ts.
 */
export const RESEARCH_SERVICE_IDS = [
  // Classic research
  'research-design',
  'survey',
  'interviews',
  'data-analysis',
  'qualitative',
  'model-testing',
  'market-research',
  'dissertation-support',
  // Digital research
  'reviews-analysis',
  'web-scraping',
  'text-mining',
  'satellite-data',
  'secondary-data',
  'other',
] as const;

export type ResearchServiceId = (typeof RESEARCH_SERVICE_IDS)[number];

/** Russian names used in the Telegram notification for the team. */
export const RESEARCH_SERVICE_TITLES_RU: Record<ResearchServiceId, string> = {
  'research-design': 'Дизайн исследования и гипотезы',
  survey: 'Социологический опрос под ключ',
  interviews: 'Интервью: глубинные и экспертные',
  'data-analysis': 'Анализ количественных данных',
  qualitative: 'Анализ качественных данных',
  'model-testing': 'Построение и проверка модели исследования',
  'market-research': 'Маркетинговое исследование и анализ потребителей',
  'dissertation-support': 'Методологическое сопровождение диссертации и статьи',
  'reviews-analysis': 'Анализ отзывов и социальных сетей',
  'web-scraping': 'Парсинг и сбор данных из интернета',
  'text-mining': 'Анализ текстов и СМИ',
  'satellite-data': 'Анализ спутниковых данных',
  'secondary-data': 'Анализ открытых и вторичных данных',
  other: 'Другое / нужна консультация',
};

export const RESEARCH_DEADLINES = ['month', 'quarter', 'long', 'open'] as const;

export type ResearchDeadline = (typeof RESEARCH_DEADLINES)[number];

export const RESEARCH_DEADLINE_TITLES_RU: Record<ResearchDeadline, string> = {
  month: 'до 1 месяца',
  quarter: '1–3 месяца',
  long: 'более 3 месяцев',
  open: 'сроки не определены',
};

/**
 * Transcription («Стенограмма») requests share the research requests inbox:
 * the client sends a link to the audio or video instead of a problem statement.
 */
export const TRANSCRIPTION_SERVICE_ID = 'transcription';

export const TRANSCRIPTION_SERVICE_TITLE_RU = 'Стенограмма аудио и видео';

export const TRANSCRIPTION_LANGUAGES = ['kk', 'ru', 'mixed'] as const;

export type TranscriptionLanguage = (typeof TRANSCRIPTION_LANGUAGES)[number];

export const TRANSCRIPTION_LANGUAGE_TITLES_RU: Record<
  TranscriptionLanguage,
  string
> = {
  kk: 'казахский',
  ru: 'русский',
  mixed: 'казахский и русский вперемешку',
};

export const TRANSCRIPTION_DEADLINES = [
  'urgent',
  'standard',
  'flexible',
] as const;

export type TranscriptionDeadline = (typeof TRANSCRIPTION_DEADLINES)[number];

export const TRANSCRIPTION_DEADLINE_TITLES_RU: Record<
  TranscriptionDeadline,
  string
> = {
  urgent: 'срочно, за 24 часа',
  standard: 'стандартно, 2–3 рабочих дня',
  flexible: 'не срочно',
};
