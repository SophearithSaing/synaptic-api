import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ChatGptConnection } from './chatgpt-connection.schema';
import { ChatGptVault } from './chatgpt-vault';

@Injectable()
export class ChatGptAccountService {
  constructor(
    @InjectModel(ChatGptConnection.name)
    private readonly connections: Model<ChatGptConnection>,
    private readonly vault: ChatGptVault,
  ) {}

  /**
   * Reads the user's selection without exposing OAuth credentials.
   *
   * @param userId Authenticated account ID.
   * @returns Current link status and selected model.
   */
  async status(
    userId: string,
  ): Promise<{ linked: boolean; model: string | null }> {
    const link = await this.connections
      .findById(userId)
      .select('model')
      .lean()
      .exec();
    return { linked: Boolean(link), model: link?.model ?? null };
  }

  /**
   * Removes local access and attempts to revoke the renewable session.
   *
   * @param userId Authenticated account ID.
   * @returns Whether provider-side revocation was confirmed.
   */
  async unlink(userId: string): Promise<{ revoked: boolean }> {
    const link = await this.connections.findByIdAndDelete(userId).lean().exec();
    if (!link) return { revoked: false };
    try {
      const grant = this.vault.open(userId, link.credentials);
      const response = await fetch(
        'https://auth.openai.com/api/accounts/oauth/revoke',
        {
          method: 'POST',
          signal: AbortSignal.timeout(15000),
          body: new URLSearchParams({
            client_id: grant.clientId,
            token: grant.refreshToken,
            token_type_hint: 'refresh_token',
          }),
        },
      );
      return { revoked: response.ok };
    } catch {
      return { revoked: false };
    }
  }
}
