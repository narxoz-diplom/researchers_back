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

function clientWith(env: Record<string, string> = {}) {
  const config = { get: (key: string) => env[key] } as unknown as ConfigService;
  return new GeminiReviewClient(config);
}

describe('GeminiReviewClient', () => {
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    fetchMock = jest.spyOn(global, 'fetch');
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

  it('asks the second model when the first one is busy', async () => {
    fetchMock
      .mockResolvedValueOnce(
        failure(503, 'This model is currently experiencing high demand.'),
      )
      .mockResolvedValueOnce(answer({ ok: 2 }));
    await expect(clientWith().generateJson(request)).resolves.toMatchObject({
      data: { ok: 2 },
    });
    expect(modelsAsked()).toEqual([
      'gemini-3.8-flash',
      'gemini-3.5-flash-lite',
    ]);
  });

  it('asks the second model when the first one is too slow', async () => {
    const timeouts = jest.spyOn(AbortSignal, 'timeout');
    fetchMock
      .mockRejectedValueOnce(
        new DOMException(
          'The operation was aborted due to timeout',
          'TimeoutError',
        ),
      )
      .mockResolvedValueOnce(answer({ ok: 3 }));
    await expect(clientWith().generateJson(request)).resolves.toMatchObject({
      data: { ok: 3 },
    });
    // The first model may not take the whole time: the second one needs some too.
    const [first, second] = timeouts.mock.calls.map(([ms]) => ms);
    expect(first).toBeGreaterThan(11_000);
    expect(first).toBeLessThanOrEqual(12_000);
    expect(second).toBeGreaterThan(7_000);
  });

  it('gives the first model at most 15 s of a long wait', async () => {
    const timeouts = jest.spyOn(AbortSignal, 'timeout');
    fetchMock
      .mockResolvedValueOnce(failure(503, 'Busy.'))
      .mockResolvedValueOnce(answer({ ok: 4 }));
    await clientWith().generateJson({ ...request, timeoutMs: 55_000 });
    const [first, second] = timeouts.mock.calls.map(([ms]) => ms);
    expect(first).toBe(15_000);
    expect(second).toBeGreaterThan(50_000);
  });

  it('does not try another model with a key Google refuses', async () => {
    fetchMock.mockResolvedValue(failure(400, 'API key not valid.'));
    await expect(clientWith().generateJson(request)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(modelsAsked()).toEqual(['gemini-3.8-flash']);
  });

  it('gives up when both models fail', async () => {
    fetchMock.mockResolvedValue(failure(503, 'Busy.'));
    await expect(clientWith().generateJson(request)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(modelsAsked()).toHaveLength(2);
  });

  it('takes both models from the environment and asks one when they match', async () => {
    fetchMock.mockResolvedValue(failure(503, 'Busy.'));
    await expect(
      clientWith({
        ARTICLE_REVIEW_MODEL: 'gemini-3.5-flash-lite',
        ARTICLE_REVIEW_FALLBACK_MODEL: ' gemini-3.5-flash-lite ',
      }).generateJson(request),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(modelsAsked()).toEqual(['gemini-3.5-flash-lite']);
  });
});
