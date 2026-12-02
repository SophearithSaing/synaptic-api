import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  QuestionSet,
  QuestionSetDocument,
  QuestionSetType,
} from '../../questions/schemas/question-set.schema';
import {
  LiveSession,
  LiveSessionDocument,
} from '../schemas/live-session.schema';
import { SessionStatus } from '../schemas/session.schema';
import { SetAttempt, SetAttemptDocument } from '../schemas/set-attempt.schemas';
import {
  PracticeLevelResponse,
  PracticeLevelsResponse,
} from './live-practice.dto';

@Injectable()
export class LivePracticeService {
  constructor(
    @InjectModel(LiveSession.name)
    private readonly sessions: Model<LiveSessionDocument>,
    @InjectModel(SetAttempt.name)
    private readonly attempts: Model<SetAttemptDocument>,
    @InjectModel(QuestionSet.name)
    private readonly questionSets: Model<QuestionSetDocument>,
  ) {}

  /**
   * Lists passed levels from the authenticated user's own live session.
   *
   * @param userId Authenticated student ID.
   * @param sessionId Live session ID.
   * @returns Available levels in ascending order.
   */
  async list(
    userId: string,
    sessionId: string,
  ): Promise<PracticeLevelsResponse> {
    const session = await this.requireSession(userId, sessionId);
    const levels = await this.attempts
      .distinct('level', {
        user: new Types.ObjectId(userId),
        liveSession: new Types.ObjectId(sessionId),
        passed: true,
        level: { $gte: 0, $lte: this.completedThrough(session) },
      })
      .exec();
    return { sessionId, levels: levels.sort((a, b) => a - b) };
  }

  /**
   * Loads saved questions without exposing answers or evaluation rubrics.
   *
   * @param userId Authenticated student ID.
   * @param sessionId Live session ID.
   * @param level Completed level to practice.
   * @returns Questions safe to render before submission.
   */
  async get(
    userId: string,
    sessionId: string,
    level: number,
  ): Promise<PracticeLevelResponse> {
    const { questionSet } = await this.load(userId, sessionId, level);
    return {
      sessionId,
      level,
      questions: questionSet.questions.map((question) => ({
        id: question.id,
        type: question.type,
        prompt: question.prompt,
        ...(question.options && {
          options: question.options.map(({ id, text }) => ({ id, text })),
        }),
        targetConcepts: question.targetConcepts,
      })),
    };
  }

  /**
   * Requires ownership before looking up any review material.
   *
   * @param userId Authenticated student ID.
   * @param sessionId Live session ID.
   * @returns The owned live session.
   */
  private async requireSession(
    userId: string,
    sessionId: string,
  ): Promise<LiveSessionDocument> {
    const session = await this.sessions
      .findOne({
        _id: new Types.ObjectId(sessionId),
        student: new Types.ObjectId(userId),
      })
      .exec();
    if (!session) throw new NotFoundException('Live session not found');
    return session;
  }

  /**
   * Computes the latest level that no longer affects active progression.
   *
   * @param session Owned live session.
   * @returns Inclusive completed-level bound.
   */
  private completedThrough(session: LiveSession): number {
    return session.status === SessionStatus.Completed
      ? session.currentLevel
      : session.currentLevel - 1;
  }

  /**
   * Reads a passed attempt and its saved set without mutating progression.
   *
   * @param userId Authenticated student ID.
   * @param sessionId Live session ID.
   * @param level Completed level to practice.
   * @returns Original question set and passed answer reference.
   */
  private async load(
    userId: string,
    sessionId: string,
    level: number,
  ): Promise<{
    questionSet: QuestionSetDocument;
    attempt: SetAttemptDocument;
  }> {
    const session = await this.requireSession(userId, sessionId);
    if (level < 0 || level > this.completedThrough(session)) {
      throw new NotFoundException('Completed level not found');
    }
    const attempt = await this.attempts
      .findOne({
        user: new Types.ObjectId(userId),
        liveSession: new Types.ObjectId(sessionId),
        level,
        passed: true,
      })
      .sort({ submittedAt: -1, _id: -1 })
      .exec();
    if (!attempt) throw new NotFoundException('Completed level not found');
    const questionSet = await this.questionSets
      .findOne({
        _id: attempt.questionSet,
        topic: session.topic,
        level,
        setType: QuestionSetType.Live,
      })
      .exec();
    if (!questionSet)
      throw new NotFoundException('Saved question set not found');
    return { questionSet, attempt };
  }
}
