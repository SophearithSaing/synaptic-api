import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  QuestionSet,
  QuestionSetDocument,
  QuestionSetType,
  QuestionType,
  Question,
} from '../../questions/schemas/question-set.schema';
import {
  LiveSession,
  LiveSessionDocument,
} from '../schemas/live-session.schema';
import { SessionStatus } from '../schemas/session.schema';
import {
  Answer,
  SetAttempt,
  SetAttemptDocument,
} from '../schemas/set-attempt.schemas';
import {
  PracticeLevelResponse,
  PracticeLevelsResponse,
  PracticeAnswerResult,
  PracticeSubmitResponse,
  SubmitPracticeDto,
} from './live-practice.dto';
import { SubmitAnswerItemDto } from '../dtos/session.dto';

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
   * Checks MCQs locally and returns saved references for written self-review.
   *
   * @param userId Authenticated student ID.
   * @param sessionId Live session ID.
   * @param level Completed level being practiced.
   * @param body One answer for every saved question.
   * @returns Ephemeral feedback without persisting or advancing progress.
   */
  async submit(
    userId: string,
    sessionId: string,
    level: number,
    body: SubmitPracticeDto,
  ): Promise<PracticeSubmitResponse> {
    const { questionSet, attempt } = await this.load(userId, sessionId, level);
    const submitted = new Map(
      body.answers.map((item) => [item.questionId, item]),
    );
    if (
      submitted.size !== body.answers.length ||
      submitted.size !== questionSet.questions.length ||
      questionSet.questions.some((question) => !submitted.has(question.id))
    ) {
      throw new BadRequestException(
        'Submit each practice question exactly once',
      );
    }
    const answers = questionSet.questions.map((question) =>
      this.checkAnswer(question, submitted.get(question.id)!, attempt.answers),
    );
    const scores = answers.flatMap((item) =>
      item.score === null ? [] : [item.score],
    );
    return {
      sessionId,
      level,
      answers,
      mcqScore: scores.length
        ? scores.reduce((sum, score) => sum + score, 0) / scores.length
        : null,
    };
  }

  /**
   * Evaluates a saved MCQ or exposes a saved written reference.
   *
   * @param question Original generated question.
   * @param submitted Current practice answer.
   * @param references Original passed-attempt feedback.
   * @returns Local evaluation or explicitly ungraded self-review.
   */
  private checkAnswer(
    question: Question,
    submitted: SubmitAnswerItemDto,
    references: Answer[],
  ): PracticeAnswerResult {
    if (question.type === QuestionType.Written) {
      const reference = references.find(
        (item) => item.questionId === question.id,
      );
      if (!reference)
        throw new NotFoundException('Saved written reference not found');
      return {
        questionId: question.id,
        answer: submitted.answer,
        reviewMode: 'self-review',
        score: null,
        correctAnswer: reference.correctAnswer,
        correctAnswerText: null,
        feedback: null,
        referenceFeedback: reference.feedback,
      };
    }
    const correct = question.options?.find(
      (item) => item.id === question.correctOptionId,
    );
    if (!correct) throw new NotFoundException('Saved MCQ answer not found');
    if (!question.options?.some((item) => item.id === submitted.answer)) {
      throw new BadRequestException('Answer must be a saved option ID');
    }
    const passed = submitted.answer === correct.id;
    return {
      questionId: question.id,
      answer: submitted.answer,
      reviewMode: 'graded',
      score: passed ? 1 : 0,
      correctAnswer: correct.id,
      correctAnswerText: correct.text,
      feedback: passed
        ? question.feedback.correct
        : question.feedback.incorrect,
      referenceFeedback: null,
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
