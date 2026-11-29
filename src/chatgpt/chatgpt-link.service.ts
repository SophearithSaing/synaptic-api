import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import { createHash, createPublicKey, randomBytes } from 'node:crypto';
import { Model } from 'mongoose';
import { z } from 'zod';
import { ChatGptConnection } from './chatgpt-connection.schema';
import { ChatGptVault } from './chatgpt-vault';
import { getDefaultModel } from './default-model';

const issuer = 'https://auth.openai.com';
const resource = 'https://api.openai.com/v1';
const scopes =
  'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const tokenResponse = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  id_token: z.string().min(1),
  expires_in: z.number().positive(),
  scope: z.string(),
});

interface Attempt {
  state: string;
  nonce: string;
  verifier: string;
  expiresAt: number;
  previous: string | null;
}

@Injectable()
export class ChatGptLinkService {
  private readonly pending = new Map<string, Attempt>();

  constructor(
    @InjectModel(ChatGptConnection.name)
    private readonly connections: Model<ChatGptConnection>,
    private readonly config: ConfigService,
    private readonly jwt: JwtService,
    private readonly vault: ChatGptVault,
  ) {}

  /**
   * Cancels any pending callback on the linking instance.
   *
   * @param userId Signed-in Synaptic account.
   */
  cancel(userId: string): void {
    this.pending.delete(userId);
  }

  /**
   * Starts a local, user-bound OAuth attempt.
   *
   * @param userId Signed-in Synaptic account.
   * @returns Authorization URL to open in the same browser.
   */
  async start(userId: string): Promise<{ url: string }> {
    const hostId = this.config.get<string>('CHATGPT_HOST_ID') ?? '';
    if (
      !/^urn:uuid:[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(
        hostId,
      )
    ) {
      throw new ServiceUnavailableException(
        'Configure a stable ChatGPT host ID',
      );
    }
    const existing = await this.connections.findById(userId).lean().exec();
    const grant = existing && this.vault.open(userId, existing.credentials);
    for (const [id, attempt] of this.pending) {
      if (attempt.expiresAt <= Date.now()) this.pending.delete(id);
    }
    const attempt: Attempt = {
      state: randomBytes(32).toString('base64url'),
      nonce: randomBytes(32).toString('base64url'),
      verifier: randomBytes(32).toString('base64url'),
      expiresAt: Date.now() + 600_000,
      previous: existing?.credentials ?? null,
    };
    this.pending.set(userId, attempt);
    const url = new URL('/api/accounts/authorize', issuer);
    url.search = new URLSearchParams({
      client_id: grant?.clientId ?? 'dynamic_agent_client',
      ...(!grant && { agent_name_hint: 'Synaptic' }),
      ext_agent_host_id: hostId,
      redirect_uri: this.redirectUri(),
      response_type: 'code',
      scope: scopes,
      resource,
      state: attempt.state,
      nonce: attempt.nonce,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256')
        .update(attempt.verifier)
        .digest('base64url'),
    }).toString();
    return { url: url.href };
  }

  /**
   * Consumes one callback without replacing a newer connection.
   *
   * @param userId Signed-in Synaptic account.
   * @param query Callback query parameters.
   */
  async finish(userId: string, query: Record<string, unknown>): Promise<void> {
    const attempt = this.pending.get(userId);
    if (
      !attempt ||
      attempt.state !== query.state ||
      attempt.expiresAt <= Date.now()
    ) {
      throw new BadRequestException('Invalid or expired linking attempt');
    }
    this.pending.delete(userId);
    const prior = attempt.previous && this.vault.open(userId, attempt.previous);
    const clientId = query.client_id ?? (prior && prior.clientId);
    if (
      query.error ||
      typeof query.code !== 'string' ||
      typeof clientId !== 'string' ||
      !clientId ||
      clientId === 'dynamic_agent_client' ||
      (prior && prior.clientId !== clientId)
    ) {
      throw new BadRequestException('ChatGPT authorization was not completed');
    }
    const response = await fetch(`${issuer}/api/accounts/oauth/token`, {
      method: 'POST',
      signal: AbortSignal.timeout(15000),
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        code: query.code,
        code_verifier: attempt.verifier,
        redirect_uri: this.redirectUri(),
        resource,
      }),
    });
    if (!response.ok)
      throw new BadGatewayException('ChatGPT code exchange failed');
    const tokens = tokenResponse.safeParse(await response.json());
    if (
      !tokens.success ||
      !['chatgpt.tokens.use.direct', 'resource.invoke'].every((scope) =>
        tokens.data.scope.split(' ').includes(scope),
      )
    ) {
      throw new BadRequestException('ChatGPT plan access was not granted');
    }
    const subject = await this.verifyIdentity(
      tokens.data.id_token,
      clientId,
      attempt.nonce,
    );
    if (prior && prior.subject !== subject) {
      throw new BadRequestException(
        'ChatGPT account does not match existing link',
      );
    }
    const credentials = this.vault.seal(userId, {
      clientId,
      subject,
      accessToken: tokens.data.access_token,
      refreshToken: tokens.data.refresh_token,
      expiresAt: Date.now() + tokens.data.expires_in * 1000,
    });
    const model = await getDefaultModel(tokens.data.access_token);
    if (!prior) {
      await this.connections.create({ _id: userId, credentials, model });
      return;
    }
    const result = await this.connections
      .updateOne(
        { _id: userId, credentials: attempt.previous },
        { $set: { credentials, model } },
      )
      .exec();
    if (!result.matchedCount)
      throw new ConflictException('Connection changed during sign-in');
  }

  /**
   * Validates the ID token against OpenAI's keys and the pending request.
   *
   * @param token Signed ID token.
   * @param clientId Registration audience.
   * @param nonce Expected request nonce.
   * @returns Verified ChatGPT account subject.
   */
  private async verifyIdentity(
    token: string,
    clientId: string,
    nonce: string,
  ): Promise<string> {
    const keys = await fetch(`${issuer}/.well-known/jwks.json`, {
      signal: AbortSignal.timeout(15000),
    });
    if (!keys.ok)
      throw new BadGatewayException('Cannot verify ChatGPT identity');
    const jwks = z
      .object({
        keys: z.array(
          z.object({
            kid: z.string(),
            kty: z.string(),
            n: z.string().optional(),
            e: z.string().optional(),
          }),
        ),
      })
      .parse(await keys.json());
    try {
      const decoded = this.jwt.decode<{ header: { kid?: string } } | null>(
        token,
        { complete: true },
      );
      const key = jwks.keys.find(
        (item) => item.kid === decoded?.header.kid && item.kty === 'RSA',
      );
      if (!key) throw new Error();
      const payload = await this.jwt.verifyAsync<Record<string, unknown>>(
        token,
        {
          publicKey: createPublicKey({ format: 'jwk', key }).export({
            type: 'spki',
            format: 'pem',
          }),
          algorithms: ['RS256'],
          issuer,
          audience: clientId,
          nonce,
        },
      );
      return z
        .object({ exp: z.number(), sub: z.string().min(1) })
        .parse(payload).sub;
    } catch {
      throw new BadRequestException('Invalid ChatGPT identity');
    }
  }

  /**
   * Builds the fixed loopback callback served by the local API.
   *
   * @returns Local callback URL.
   */
  private redirectUri(): string {
    return `http://127.0.0.1:${this.config.get<string>('PORT') ?? '3000'}/chatgpt/callback`;
  }
}
