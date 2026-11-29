import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { z } from 'zod';

const grantSchema = z.object({
  clientId: z.string().min(1),
  subject: z.string().min(1),
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresAt: z.number(),
});

export type ChatGptGrant = z.infer<typeof grantSchema>;

@Injectable()
export class ChatGptVault {
  constructor(private readonly config: ConfigService) {}

  /**
   * Encrypts a grant and binds it to the Synaptic account that authorized it.
   *
   * @param userId Authenticated account ID.
   * @param grant Verified OAuth credentials.
   * @returns Encoded ciphertext with its nonce and authentication tag.
   */
  seal(userId: string, grant: ChatGptGrant): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key(), iv);
    cipher.setAAD(Buffer.from(userId));
    const data = Buffer.concat([
      cipher.update(JSON.stringify(grant), 'utf8'),
      cipher.final(),
    ]);
    return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
  }

  /**
   * Opens a grant only for its original account.
   *
   * @param userId Authenticated account ID.
   * @param sealed Stored ciphertext.
   * @returns Verified credentials.
   */
  open(userId: string, sealed: string): ChatGptGrant {
    const data = Buffer.from(sealed, 'base64');
    const key = this.key();
    try {
      const cipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
      cipher.setAAD(Buffer.from(userId));
      cipher.setAuthTag(data.subarray(12, 28));
      const plain = Buffer.concat([
        cipher.update(data.subarray(28)),
        cipher.final(),
      ]);
      return grantSchema.parse(JSON.parse(plain.toString('utf8')));
    } catch {
      throw new ServiceUnavailableException('Cannot open ChatGPT connection');
    }
  }

  /**
   * Loads the deployment key independently of the database.
   *
   * @returns A 256-bit key.
   */
  private key(): Buffer {
    const raw = this.config.get<string>('CHATGPT_ENCRYPTION_KEY') ?? '';
    if (!/^[\da-f]{64}$/i.test(raw)) {
      throw new ServiceUnavailableException(
        'ChatGPT encryption key is missing or invalid',
      );
    }
    return Buffer.from(raw, 'hex');
  }
}
