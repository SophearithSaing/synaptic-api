import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { z } from 'zod';
import { ChatGptConnection } from './chatgpt-connection.schema';
import { ChatGptVault } from './chatgpt-vault';
import {
  ChatGptAccessService,
  type ChatGptAccess,
} from './chatgpt-access.service';

const catalog = z.object({
  models: z.array(
    z.object({
      slug: z.string(),
      display_name: z.string(),
      visibility: z.string(),
    }),
  ),
});

@Injectable()
export class ChatGptAccountService {
  constructor(
    @InjectModel(ChatGptConnection.name)
    private readonly connections: Model<ChatGptConnection>,
    private readonly access: ChatGptAccessService,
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
   * Lists the model choices exposed by the linked account.
   *
   * @param userId Authenticated account ID.
   * @returns Visible models in catalog order.
   */
  async models(userId: string): Promise<{ id: string; name: string }[]> {
    const link = await this.requireLink(userId);
    return this.fetchModels(link.accessToken);
  }

  /**
   * Changes the model only if the validated registration still exists.
   *
   * @param userId Authenticated account ID.
   * @param model Requested catalog slug.
   */
  async select(userId: string, model: string): Promise<void> {
    const link = await this.requireLink(userId);
    const models = await this.fetchModels(link.accessToken);
    if (!models.some((item) => item.id === model)) {
      throw new BadRequestException('Choose an available ChatGPT model');
    }
    const result = await this.connections
      .updateOne(
        { _id: userId, credentials: link.credentials },
        { $set: { model } },
      )
      .exec();
    if (!result.matchedCount)
      throw new ConflictException('ChatGPT connection changed');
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

  /**
   * Loads the credential record for an account settings request.
   *
   * @param userId Authenticated account ID.
   * @returns User-specific connection.
   */
  private async requireLink(userId: string): Promise<ChatGptAccess> {
    const link = await this.access.resolve(userId);
    if (!link) throw new BadRequestException('Link a ChatGPT account first');
    return link;
  }

  /**
   * Requests visible models with the user's own access token.
   *
   * @param accessToken Current account bearer token.
   * @returns Selectable model IDs and display names.
   */
  private async fetchModels(
    accessToken: string,
  ): Promise<{ id: string; name: string }[]> {
    const response = await fetch('https://api.openai.com/v1/models', {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(15000),
    });
    if (response.status === 401)
      throw new ConflictException('Reconnect your ChatGPT account');
    if (!response.ok)
      throw new BadGatewayException('ChatGPT model catalog unavailable');
    const data = catalog.safeParse(await response.json());
    if (!data.success)
      throw new BadGatewayException('Unexpected ChatGPT model catalog');
    return data.data.models
      .filter((item) => item.visibility === 'list')
      .map((item) => ({ id: item.slug, name: item.display_name }));
  }
}
