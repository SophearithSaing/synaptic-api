import {
  BadGatewayException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { z } from 'zod';
import { ChatGptConnection } from './chatgpt-connection.schema';
import { ChatGptVault } from './chatgpt-vault';

export interface ChatGptAccess {
  model: string | null;
  accessToken: string;
  credentials: string;
}

@Injectable()
export class ChatGptAccessService {
  constructor(
    @InjectModel(ChatGptConnection.name)
    private readonly connections: Model<ChatGptConnection>,
    private readonly vault: ChatGptVault,
  ) {}

  /**
   * Resolves one user's connection and serializes rotating-token refreshes.
   *
   * @param userId Authenticated account ID.
   * @returns Current model, bearer token and credential revision, or null.
   */
  async resolve(userId: string): Promise<ChatGptAccess | null> {
    const link = await this.connections.findById(userId).lean().exec();
    if (!link) return null;
    const grant = this.vault.open(userId, link.credentials);
    if (grant.expiresAt > Date.now() + 30000) {
      return {
        model: link.model,
        accessToken: grant.accessToken,
        credentials: link.credentials,
      };
    }
    const revision = { _id: userId, credentials: link.credentials };
    const refreshingUntil = new Date(Date.now() + 60000);
    const lock = await this.connections
      .updateOne(
        {
          ...revision,
          $or: [
            { refreshingUntil: null },
            { refreshingUntil: { $lte: new Date() } },
          ],
        },
        { $set: { refreshingUntil } },
      )
      .exec();
    if (!lock.matchedCount)
      throw new ConflictException('ChatGPT connection is updating; retry');
    const owner = { ...revision, refreshingUntil };
    try {
      const response = await fetch(
        'https://auth.openai.com/api/accounts/oauth/token',
        {
          method: 'POST',
          signal: AbortSignal.timeout(15000),
          body: new URLSearchParams({
            client_id: grant.clientId,
            grant_type: 'refresh_token',
            refresh_token: grant.refreshToken,
            resource: 'https://api.openai.com/v1',
          }),
        },
      );
      if (!response.ok)
        throw new BadGatewayException(
          'Cannot renew ChatGPT access; reconnect if the problem persists',
        );
      const tokens = z
        .object({
          access_token: z.string().min(1),
          expires_in: z.number().positive(),
          refresh_token: z.string().min(1).optional(),
          scope: z.string().optional(),
        })
        .parse(await response.json());
      if (
        tokens.scope !== undefined &&
        !['resource.invoke', 'chatgpt.tokens.use.direct'].every((scope) =>
          tokens.scope!.split(' ').includes(scope),
        )
      ) {
        throw new ConflictException('Reconnect to grant ChatGPT plan access');
      }
      const credentials = this.vault.seal(userId, {
        ...grant,
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token ?? grant.refreshToken,
        expiresAt: Date.now() + tokens.expires_in * 1000,
      });
      const updated = await this.connections
        .updateOne(owner, {
          $set: { credentials },
          $unset: { refreshingUntil: 1 },
        })
        .exec();
      if (!updated.matchedCount)
        throw new ConflictException('ChatGPT connection changed');
      return {
        model: link.model,
        credentials,
        accessToken: tokens.access_token,
      };
    } catch (error) {
      await this.connections
        .updateOne(owner, { $unset: { refreshingUntil: 1 } })
        .exec();
      throw error;
    }
  }
}
