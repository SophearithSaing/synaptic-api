import { Types } from 'mongoose';
import { LivePracticeService } from '../../src/sessions/practice/live-practice.service';
import { QuestionType } from '../../src/questions/schemas/question-set.schema';
import { SessionStatus } from '../../src/sessions/schemas/session.schema';

describe('live practice reads', () => {
  const userId = new Types.ObjectId().toHexString();
  const sessionId = new Types.ObjectId().toHexString();
  const topic = new Types.ObjectId();
  const questionSetId = new Types.ObjectId();
  const question = {
    id: 'q1',
    type: QuestionType.MCQ,
    prompt: 'Question',
    options: [
      { id: 'a', text: 'A' },
      { id: 'b', text: 'B' },
    ],
    correctOptionId: 'a',
    targetConcepts: ['concept'],
    feedback: { correct: 'Yes', incorrect: 'No' },
    rubrics: { keyPoints: ['answer'], misconceptions: [] },
  };
  const session = { currentLevel: 10, status: SessionStatus.Active, topic };
  const sessions = { findOne: jest.fn() };
  const attempts = { distinct: jest.fn(), findOne: jest.fn() };
  const questionSets = { findOne: jest.fn() };
  let service: LivePracticeService;

  beforeEach(() => {
    jest.resetAllMocks();
    sessions.findOne.mockReturnValue({ exec: () => Promise.resolve(session) });
    attempts.distinct.mockReturnValue({
      exec: () => Promise.resolve([9, 0, 4]),
    });
    attempts.findOne.mockReturnValue({
      sort: () => ({
        exec: () =>
          Promise.resolve({ questionSet: questionSetId, answers: [] }),
      }),
    });
    questionSets.findOne.mockReturnValue({
      exec: () => Promise.resolve({ questions: [question] }),
    });
    service = new LivePracticeService(
      sessions as never,
      attempts as never,
      questionSets as never,
    );
  });

  it('lists only the owned session’s passed, previously completed levels', async () => {
    await expect(service.list(userId, sessionId)).resolves.toEqual({
      sessionId,
      levels: [0, 4, 9],
    });
    expect(sessions.findOne).toHaveBeenCalledWith({
      _id: new Types.ObjectId(sessionId),
      student: new Types.ObjectId(userId),
    });
    expect(attempts.distinct).toHaveBeenCalledWith('level', {
      user: new Types.ObjectId(userId),
      liveSession: new Types.ObjectId(sessionId),
      passed: true,
      level: { $gte: 0, $lte: 9 },
    });
  });

  it('loads any completed level without revealing answer keys or rubrics', async () => {
    const result = await service.get(userId, sessionId, 7);
    expect(result.questions).toEqual([
      {
        id: 'q1',
        type: 'mcq',
        prompt: 'Question',
        options: question.options,
        targetConcepts: ['concept'],
      },
    ]);
    expect(attempts.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        liveSession: new Types.ObjectId(sessionId),
        user: new Types.ObjectId(userId),
        passed: true,
        level: 7,
      }),
    );
    expect(questionSets.findOne).toHaveBeenCalledWith({
      _id: questionSetId,
      topic,
      level: 7,
      setType: 'live',
    });
  });

  it('rejects other users before reading attempts or questions', async () => {
    sessions.findOne.mockReturnValue({ exec: () => Promise.resolve(null) });
    await expect(service.get(userId, sessionId, 1)).rejects.toThrow(
      'Live session not found',
    );
    expect(attempts.findOne).not.toHaveBeenCalled();
    expect(questionSets.findOne).not.toHaveBeenCalled();
  });

  it.each([-1, 10, 11])(
    'rejects unavailable level %s before reading its questions',
    async (level) => {
      await expect(service.get(userId, sessionId, level)).rejects.toThrow(
        'Completed level',
      );
      expect(attempts.findOne).not.toHaveBeenCalled();
    },
  );

  it('includes the final level of a completed session', async () => {
    sessions.findOne.mockReturnValue({
      exec: () =>
        Promise.resolve({
          ...session,
          currentLevel: 100,
          status: SessionStatus.Completed,
        }),
    });
    await expect(service.get(userId, sessionId, 100)).resolves.toHaveProperty(
      'level',
      100,
    );
  });

  it('does not substitute topic-wide questions when no passed attempt exists', async () => {
    attempts.findOne.mockReturnValue({
      sort: () => ({ exec: () => Promise.resolve(null) }),
    });
    await expect(service.get(userId, sessionId, 2)).rejects.toThrow(
      'Completed level',
    );
    expect(questionSets.findOne).not.toHaveBeenCalled();
  });
});
