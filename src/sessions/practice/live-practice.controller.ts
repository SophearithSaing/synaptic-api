import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import type { RequestWithUser } from '../../auth/types/request-with-user.type';
import { MongoIdPipe } from '../../common/pipes/mongo-id.pipe';
import { LivePracticeService } from './live-practice.service';
import {
  SubmitPracticeDto,
  type PracticeSubmitResponse,
  type PracticeLevelResponse,
  type PracticeLevelsResponse,
} from './live-practice.dto';

@Controller('sessions/live/:id/practice')
@UseGuards(JwtAuthGuard)
export class LivePracticeController {
  constructor(private readonly practice: LivePracticeService) {}

  /**
   * Lists reviewable levels for the current user.
   *
   * @param request Authenticated request.
   * @param id Live session ID.
   * @returns Completed levels.
   */
  @Get()
  @Header('Cache-Control', 'no-store')
  list(
    @Req() request: RequestWithUser,
    @Param('id', MongoIdPipe) id: string,
  ): Promise<PracticeLevelsResponse> {
    return this.practice.list(request.user.userId, id);
  }

  /**
   * Fetches one completed level without its answer key.
   *
   * @param request Authenticated request.
   * @param id Live session ID.
   * @param level Requested level.
   * @returns Saved practice questions.
   */
  @Get(':level')
  @Header('Cache-Control', 'no-store')
  get(
    @Req() request: RequestWithUser,
    @Param('id', MongoIdPipe) id: string,
    @Param('level', ParseIntPipe) level: number,
  ): Promise<PracticeLevelResponse> {
    return this.practice.get(request.user.userId, id, level);
  }

  /**
   * Returns practice feedback without updating any session data.
   *
   * @param request Authenticated request.
   * @param id Live session ID.
   * @param level Requested completed level.
   * @param body Practice answers.
   * @returns Locally graded MCQs and written self-review references.
   */
  @Post(':level/submit')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  submit(
    @Req() request: RequestWithUser,
    @Param('id', MongoIdPipe) id: string,
    @Param('level', ParseIntPipe) level: number,
    @Body() body: SubmitPracticeDto,
  ): Promise<PracticeSubmitResponse> {
    return this.practice.submit(request.user.userId, id, level, body);
  }
}
