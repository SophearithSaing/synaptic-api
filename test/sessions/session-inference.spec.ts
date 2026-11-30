import { ConfigService } from '@nestjs/config';
import { SessionInferenceService } from '../../src/sessions/ai/session-inference.service';
import { generatedLiveQuestionResponseFormat } from '../../src/sessions/ai/sessions-ai.constant';

describe('session inference routing', () => {
  const prompt = {
    instructions: 'Generate one question',
    input: 'Automata',
    format: generatedLiveQuestionResponseFormat,
    temperature: 0.7,
  };

  beforeEach(() => {
    jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });

  afterEach(() => jest.restoreAllMocks());

  it('uses only the linked student’s token and model for ChatGPT requests', async () => {
    const resolve = jest.fn((id: string) =>
      Promise.resolve(
        id === 'alice'
          ? { model: 'selected-model', accessToken: 'alice-token' }
          : null,
      ),
    );
    const http = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          `data: ${JSON.stringify({
            type: 'response.completed',
            response: {
              output: [
                {
                  type: 'message',
                  content: [{ type: 'output_text', text: 'done' }],
                },
              ],
            },
          })}\n\n`,
          { headers: { 'content-type': 'text/event-stream' } },
        ),
      )
      .mockResolvedValueOnce(
        Response.json({ choices: [{ message: { content: 'default' } }] }),
      );
    const service = new SessionInferenceService(
      new ConfigService({
        TOGETHER_API_KEY: 'default-key',
        AI_MODEL: 'default-model',
      }),
      { resolve } as never,
    );
    await expect(service.complete('alice', prompt)).resolves.toEqual({
      text: 'done',
      model: 'selected-model',
      provider: 'chatgpt',
    });
    await expect(service.complete('bob', prompt)).resolves.toEqual({
      text: 'default',
      model: 'default-model',
      provider: 'together',
    });
    expect(
      http.mock.calls.map(([, init]) =>
        new Headers(init?.headers).get('authorization'),
      ),
    ).toEqual(['Bearer alice-token', 'Bearer default-key']);
    expect(resolve.mock.calls).toEqual([['alice'], ['bob']]);
  });

  it('never falls back when a linked account fails', async () => {
    const http = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({}, { status: 429 }));
    const service = new SessionInferenceService(
      new ConfigService({ TOGETHER_API_KEY: 'default-key' }),
      {
        resolve: () =>
          Promise.resolve({
            model: 'selected-model',
            accessToken: 'alice-token',
          }),
      } as never,
    );
    await expect(service.complete('alice', prompt)).rejects.toThrow('ChatGPT');
    expect(http).toHaveBeenCalledTimes(1);
  });

  it('records terminal stream error codes without logging provider messages', async () => {
    const output = jest
      .spyOn(process.stdout, 'write')
      .mockImplementation(() => true);
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        `data: ${JSON.stringify({
          type: 'response.failed',
          response: {
            error: {
              code: 'subscription_sharing_usage_limit_exceeded',
              message: 'private token',
            },
          },
        })}\n\n`,
        { headers: { 'content-type': 'text/event-stream' } },
      ),
    );
    const service = new SessionInferenceService(new ConfigService(), {
      resolve: () =>
        Promise.resolve({ model: 'assigned', accessToken: 'private' }),
    } as never);
    await expect(service.complete('alice', prompt)).rejects.toThrow('ChatGPT');
    const logs = output.mock.calls.join('');
    expect(logs).toContain('subscription_sharing_usage_limit_exceeded');
    expect(logs).not.toContain('private');
  });
});
