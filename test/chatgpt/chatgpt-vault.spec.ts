import { ConfigService } from '@nestjs/config';
import { ChatGptVault } from '../../src/chatgpt/chatgpt-vault';

describe('ChatGPT credential storage', () => {
  it('only decrypts a grant for the account that linked it', () => {
    const vault = new ChatGptVault(
      new ConfigService({ CHATGPT_ENCRYPTION_KEY: 'ab'.repeat(32) }),
    );
    const grant = {
      accessToken: 'access',
      refreshToken: 'refresh',
      clientId: 'client',
      subject: 'subject',
      expiresAt: Date.now(),
    };
    const sealed = vault.seal('alice', grant);
    expect(vault.open('alice', sealed)).toEqual(grant);
    expect(() => vault.open('bob', sealed)).toThrow();
    expect(vault.seal('alice', grant)).not.toBe(sealed);
  });
});
