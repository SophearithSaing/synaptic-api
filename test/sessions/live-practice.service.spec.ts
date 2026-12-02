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

  it('checks MCQs repeatedly without modifying live progress or original questions', async () => {
    const before = JSON.stringify({ session, question });
    const correct = await service.submit(userId, sessionId, 7, {
      answers: [{ questionId: 'q1', answer: 'a' }],
    });
    expect(correct.mcqScore).toBe(1);
    expect(correct.answers[0]).toMatchObject({
      score: 1,
      reviewMode: 'graded',
      correctAnswer: 'a',
      feedback: 'Yes',
    });
    const incorrect = await service.submit(userId, sessionId, 7, {
      answers: [{ questionId: 'q1', answer: 'b' }],
    });
    expect(incorrect.mcqScore).toBe(0);
    expect(incorrect.answers[0].feedback).toBe('No');
    expect(JSON.stringify({ session, question })).toBe(before);
  });

  it.each([
    { answers: [] },
    {
      answers: [
        { questionId: 'q1', answer: 'a' },
        { questionId: 'q1', answer: 'b' },
      ],
    },
    { answers: [{ questionId: 'other', answer: 'a' }] },
    { answers: [{ questionId: 'q1', answer: 'not-an-option' }] },
  ])(
    'rejects incomplete, duplicate, unknown or invalid-option submissions',
    async ({ answers }) => {
      await expect(
        service.submit(userId, sessionId, 7, { answers }),
      ).rejects.toThrow();
    },
  );

  it('returns saved written references without reusing old scores for new answers', async () => {
    const written = { ...question, id: 'written', type: QuestionType.Written };
    questionSets.findOne.mockReturnValue({
      exec: () => Promise.resolve({ questions: [question, written] }),
    });
    attempts.findOne.mockReturnValue({
      sort: () => ({
        exec: () =>
          Promise.resolve({
            questionSet: questionSetId,
            answers: [
              {
                questionId: 'written',
                correctAnswer: 'Saved reference',
                feedback: 'Original feedback',
                score: 0.9,
              },
            ],
          }),
      }),
    });
    const result = await service.submit(userId, sessionId, 7, {
      answers: [
        { questionId: 'written', answer: 'A brand new answer' },
        { questionId: 'q1', answer: 'a' },
      ],
    });
    expect(result.mcqScore).toBe(1);
    expect(result.answers[1]).toEqual({
      questionId: 'written',
      answer: 'A brand new answer',
      reviewMode: 'self-review',
      score: null,
      correctAnswer: 'Saved reference',
      correctAnswerText: null,
      feedback: null,
      referenceFeedback: 'Original feedback',
    });
  });

  it('returns no aggregate score for written-only practice', async () => {
    questionSets.findOne.mockReturnValue({
      exec: () =>
        Promise.resolve({
          questions: [{ ...question, type: QuestionType.Written }],
        }),
    });
    attempts.findOne.mockReturnValue({
      sort: () => ({
        exec: () =>
          Promise.resolve({
            questionSet: questionSetId,
            answers: [
              {
                questionId: 'q1',
                correctAnswer: 'Saved',
                feedback: 'Feedback',
              },
            ],
          }),
      }),
    });
    const result = await service.submit(userId, sessionId, 7, {
      answers: [{ questionId: 'q1', answer: 'New' }],
    });
    expect(result.mcqScore).toBeNull();
  });

  it('rejects missing saved sets instead of generating replacements', async () => {
    questionSets.findOne.mockReturnValue({ exec: () => Promise.resolve(null) });
    await expect(service.get(userId, sessionId, 7)).rejects.toThrow(
      'Saved question set',
    );
  });
});
