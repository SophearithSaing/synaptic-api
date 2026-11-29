import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

@Injectable()
export class LocalLinkGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  /**
   * Allows registration only on the explicitly enabled loopback instance.
   *
   * @param context Current request context.
   * @returns Whether the local linking route is available.
   */
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (
      this.config.get<string>('CHATGPT_LOCAL_LINK') !== 'true' ||
      req.hostname !== '127.0.0.1' ||
      !['127.0.0.1', '::ffff:127.0.0.1'].includes(
        req.socket.remoteAddress ?? '',
      )
    ) {
      throw new NotFoundException();
    }
    return true;
  }
}
