import {
  Controller,
  Header,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import type { RequestWithUser } from '../../auth/types/request-with-user.type';
import {
  SessionInferenceService,
  type InferenceTestResult,
} from './session-inference.service';

@Controller('ai')
@UseGuards(JwtAuthGuard)
export class InferenceTestController {
  constructor(private readonly inference: SessionInferenceService) {}

  /**
   * Sends a small diagnostic prompt using the authenticated user's provider.
   *
   * @param request Authenticated request.
   * @returns Routing metadata and the model reply.
   */
  @Post('test')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  test(@Req() request: RequestWithUser): Promise<InferenceTestResult> {
    return this.inference.test(request.user.userId);
  }
}
