import { InferenceTestController } from '../../src/sessions/ai/inference-test.controller';
import type { RequestWithUser } from '../../src/auth/types/request-with-user.type';
import { SessionInferenceService } from '../../src/sessions/ai/session-inference.service';
import { ConfigService } from '@nestjs/config';

describe('inference diagnostic', () => {
  it('uses the authenticated user rather than caller-supplied routing', async () => {
    const result = {
      provider: 'chatgpt',
      model: 'assigned',
      thinkingEffort: 'provider-default',
      reply: 'ok',
    };
    const test = jest.fn().mockResolvedValue(result);
    const controller = new InferenceTestController({ test } as never);
    await expect(
      controller.test({
        user: { userId: 'alice' },
      } as RequestWithUser),
    ).resolves.toEqual(result);
    expect(test).toHaveBeenCalledWith('alice');
  });

  it('returns authoritative metadata independently of model claims', async () => {
    const service = new SessionInferenceService(
      new ConfigService(),
      {} as never,
    );
    const complete = jest.spyOn(service, 'complete').mockResolvedValue({
      text: '{"reply":"I do not know"}',
      model: 'assigned',
      provider: 'chatgpt',
    });
    await expect(service.test('alice')).resolves.toEqual({
      reply: '{"reply":"I do not know"}',
      model: 'assigned',
      provider: 'chatgpt',
      thinkingEffort: 'provider-default',
    });
    expect(complete).toHaveBeenCalledWith(
      'alice',
      expect.objectContaining({
        input: expect.stringContaining('thinking effort') as unknown,
      }),
    );
  });
});
