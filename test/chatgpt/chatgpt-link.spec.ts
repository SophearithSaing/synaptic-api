import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { generateKeyPairSync } from 'node:crypto';
import { ChatGptLinkService } from '../../src/chatgpt/chatgpt-link.service';
import { ChatGptVault } from '../../src/chatgpt/chatgpt-vault';

describe('local ChatGPT linking', () => {
  const config = new ConfigService({
    CHATGPT_HOST_ID: 'urn:uuid:00000000-0000-4000-8000-000000000001',
    CHATGPT_ENCRYPTION_KEY: 'ad'.repeat(32),
  });
  const jwt = new JwtService();
  const vault = new ChatGptVault(config);
  const connections = {
    findById: jest.fn().mockReturnValue({
      lean: () => ({ exec: () => Promise.resolve(null) }),
    }),
    create: jest.fn<
      void,
      [{ _id: string; credentials: string; model: string }]
    >(),
  };
  const service = new ChatGptLinkService(
    connections as never,
    config,
    jwt,
    vault,
  );

  afterEach(() => jest.restoreAllMocks());

  it('accepts a verified callback once and only for the initiating user', async () => {
    const { url } = await service.start('alice');
    const params = new URL(url).searchParams;
    const query = {
      code: 'code',
      client_id: 'issued',
      state: params.get('state'),
    };
    const http = jest.spyOn(globalThis, 'fetch');
    await expect(service.finish('bob', query)).rejects.toThrow('Invalid');
    expect(http).not.toHaveBeenCalled();
    const { publicKey, privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
    });
    const idToken = jwt.sign(
      { sub: 'subject', nonce: params.get('nonce') },
      {
        privateKey,
        algorithm: 'RS256',
        keyid: 'test',
        audience: 'issued',
        issuer: 'https://auth.openai.com',
        expiresIn: 60,
      },
    );
    http
      .mockResolvedValueOnce(
        Response.json({
          id_token: idToken,
          access_token: 'access',
          refresh_token: 'refresh',
          expires_in: 60,
          scope: 'resource.invoke chatgpt.tokens.use.direct',
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'test' }],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          models: [
            { slug: 'hidden', visibility: 'hide' },
            { slug: 'first', visibility: 'list' },
            { slug: 'second', visibility: 'list' },
          ],
        }),
      );
    await service.finish('alice', query);
    expect(connections.create).toHaveBeenCalledTimes(1);
    const saved = connections.create.mock.calls[0][0];
    expect(saved._id).toBe('alice');
    expect(saved.model).toBe('first');
    expect(vault.open('alice', saved.credentials).subject).toBe('subject');
    await expect(service.finish('alice', query)).rejects.toThrow('Invalid');
  });
});
