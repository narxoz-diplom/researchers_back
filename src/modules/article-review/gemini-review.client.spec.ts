import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GeminiReviewClient } from './gemini-review.client';

const request = {
  apiKey: 'test-key',
  systemInstruction: 'Answer in JSON.',
  prompt: 'An article.',
  schema: { type: 'object' },
  timeoutMs: 20_000,
};

const answer = (data: unknown) =>
  new Response(
    JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify(data) }] } }],
      usageMetadata: { totalTokenCount: 42 },
    }),
    { status: 200 },
  );

const failure = (status: number, message: string) =>
  new Response(JSON.stringify({ error: { message } }), { status });

const busy = () =>
  failure(503, 'This model is currently experiencing high demand.');

function clientWith(env: Record<string, string> = {}) {
  const config = { get: (key: string) => env[key] } as unknown as ConfigService;
  return new GeminiReviewClient(config);
}

describe('GeminiReviewClient', () => {
  let fetchMock: jest.SpyInstance;
  let pauses: jest.SpyInstance;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    fetchMock = jest.spyOn(global, 'fetch');
    pauses = jest
      .spyOn(
        GeminiReviewClient.prototype as unknown as {
          pause: () => Promise<void>;
        },
        'pause',
      )
      .mockResolvedValue(undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  const modelsAsked = () =>
    fetchMock.mock.calls.map(([url]) =>
      String(url).replace(/^.*\/models\/|:generateContent$/g, ''),
    );

  it('answers from the first model when it works', async () => {
    fetchMock.mockResolvedValueOnce(answer({ ok: 1 }));
    await expect(clientWith().generateJson(request)).resolves.toEqual({
      data: { ok: 1 },
      tokens: 42,
    });
    expect(modelsAsked()).toEqual(['gemini-3.8-flash']);
  });

  it('asks the next model when the first one is busy', async () => {
    fetchMock
      .mockResolvedValueOnce(busy())
      .mockResolvedValueOnce(answer({ ok: 2 }));
    await expect(clientWith().generateJson(request)).resolves.toMatchObject({
      data: { ok: 2 },
    });
    expect(modelsAsked()).toEqual([
      'gemini-3.8-flash',
      'gemini-3.5-flash-lite',
    ]);
  });

  it('asks the third model when the first two are busy', async () => {
    fetchMock
      .mockResolvedValueOnce(busy())
      .mockResolvedValueOnce(busy())
      .mockResolvedValueOnce(answer({ ok: 3 }));
    await expect(clientWith().generateJson(request)).resolves.toMatchObject({
      data: { ok: 3 },
    });
    expect(modelsAsked()).toEqual([
      'gemini-3.8-flash',
      'gemini-3.5-flash-lite',
      'gemini-3.6-flash',
    ]);
    expect(pauses).not.toHaveBeenCalled();
  });

  it('asks all of them once more after a pause when all are busy', async () => {
    fetchMock
      .mockResolvedValueOnce(busy())
      .mockResolvedValueOnce(busy())
      .mockResolvedValueOnce(busy())
      .mockResolvedValueOnce(busy())
      .mockResolvedValueOnce(answer({ ok: 4 }));
    await expect(clientWith().generateJson(request)).resolves.toMatchObject({
      data: { ok: 4 },
    });
    expect(modelsAsked()).toEqual([
      'gemini-3.8-flash',
      'gemini-3.5-flash-lite',
      'gemini-3.6-flash',
      'gemini-3.8-flash',
      'gemini-3.5-flash-lite',
    ]);
    expect(pauses).toHaveBeenCalledTimes(1);
  });

  it('gives up after two rounds of busy models', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(busy()));
    await expect(clientWith().generateJson(request)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(modelsAsked()).toHaveLength(6);
  });

  it('leaves time for the next model when one is too slow', async () => {
    const timeouts = jest.spyOn(AbortSignal, 'timeout');
    fetchMock
      .mockRejectedValueOnce(
        new DOMException(
          'The operation was aborted due to timeout',
          'TimeoutError',
        ),
      )
      .mockResolvedValueOnce(answer({ ok: 5 }));
    await expect(clientWith().generateJson(request)).resolves.toMatchObject({
      data: { ok: 5 },
    });
    const [first, second] = timeouts.mock.calls.map(([ms]) => ms);
    expect(first).toBeGreaterThan(11_000);
    expect(first).toBeLessThanOrEqual(12_000);
    expect(second).toBeGreaterThanOrEqual(4_000);
  });

  it('gives one model at most 15 s of a long wait', async () => {
    const timeouts = jest.spyOn(AbortSignal, 'timeout');
    fetchMock
      .mockResolvedValueOnce(busy())
      .mockResolvedValueOnce(answer({ ok: 6 }));
    await clientWith().generateJson({ ...request, timeoutMs: 55_000 });
    expect(timeouts.mock.calls.map(([ms]) => ms)).toEqual([15_000, 15_000]);
  });

  it('stops when no time is left for another attempt', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(busy()));
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    fetchMock.mockImplementationOnce(() => {
      now.mockReturnValue(1_000_000 + 17_000);
      return Promise.resolve(busy());
    });
    await expect(clientWith().generateJson(request)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(modelsAsked()).toEqual(['gemini-3.8-flash']);
  });

  it('does not try another model with a key Google refuses', async () => {
    fetchMock.mockResolvedValue(failure(400, 'API key not valid.'));
    await expect(clientWith().generateJson(request)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(modelsAsked()).toEqual(['gemini-3.8-flash']);
  });

  it('takes the models from the environment without repeats', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(busy()));
    await expect(
      clientWith({
        ARTICLE_REVIEW_MODEL: 'gemini-3.5-flash-lite',
        ARTICLE_REVIEW_FALLBACK_MODELS:
          ' gemini-3.5-flash-lite , gemini-3.6-flash,',
      }).generateJson(request),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(modelsAsked()).toEqual([
      'gemini-3.5-flash-lite',
      'gemini-3.6-flash',
      'gemini-3.5-flash-lite',
      'gemini-3.6-flash',
    ]);
  });
});
