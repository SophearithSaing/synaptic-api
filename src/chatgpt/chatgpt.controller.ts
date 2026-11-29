import {
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import type { RequestWithUser } from '../auth/types/request-with-user.type';
import { ChatGptLinkService } from './chatgpt-link.service';
import { LocalLinkGuard } from './local-link.guard';
import { ChatGptAccountService } from './chatgpt-account.service';

@Controller('chatgpt')
@UseGuards(JwtAuthGuard)
export class ChatGptController {
  constructor(
    private readonly links: ChatGptLinkService,
    private readonly accounts: ChatGptAccountService,
  ) {}

  /**
   * Reads the user's account settings.
   *
   * @param request Authenticated request.
   * @returns Link status and selected model.
   */
  @Get()
  status(
    @Req() request: RequestWithUser,
  ): Promise<{ linked: boolean; model: string | null }> {
    return this.accounts.status(request.user.userId);
  }

  /**
   * Deletes the user's stored connection.
   *
   * @param request Authenticated request.
   * @returns Whether provider-side revocation was confirmed.
   */
  @Delete()
  unlink(@Req() request: RequestWithUser): Promise<{ revoked: boolean }> {
    this.links.cancel(request.user.userId);
    return this.accounts.unlink(request.user.userId);
  }

  /**
   * Starts linking for the authenticated Synaptic user.
   *
   * @param request Authenticated local request.
   * @returns Browser authorization URL.
   */
  @Post('link')
  @UseGuards(LocalLinkGuard)
  @Header('Cache-Control', 'no-store')
  start(@Req() request: RequestWithUser): Promise<{ url: string }> {
    return this.links.start(request.user.userId);
  }

  /**
   * Completes the loopback sign-in for its initiating user.
   *
   * @param request Authenticated local request.
   * @param query OAuth callback parameters.
   */
  @Get('callback')
  @UseGuards(LocalLinkGuard)
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @HttpCode(204)
  finish(
    @Req() request: RequestWithUser,
    @Query() query: Record<string, unknown>,
  ): Promise<void> {
    return this.links.finish(request.user.userId, query);
  }
}
