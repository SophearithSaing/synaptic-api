import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { SessionsController } from './sessions.controller';
import { SessionsService } from './sessions.service';
import {
  QuestionSet,
  QuestionSetSchema,
} from '../questions/schemas/question-set.schema';
import { Topic, TopicSchema } from '../topics/schemas/topic.schema';
import {
  LiveQuestion,
  LiveQuestionSchema,
} from './schemas/live-question.schema';
import { LiveSession, LiveSessionSchema } from './schemas/live-session.schema';
import {
  SessionEvaluation,
  SessionEvaluationSchema,
} from './schemas/session-evaluation.schemas';
import { Session, SessionSchema } from './schemas/session.schema';
import { SetAttempt, SetAttemptSchema } from './schemas/set-attempt.schemas';
import { AiModule } from '../ai/ai.module';
import { ChatGptModule } from '../chatgpt/chatgpt.module';
import { SessionInferenceService } from './ai/session-inference.service';
import { InferenceTestController } from './ai/inference-test.controller';
import { LivePracticeController } from './practice/live-practice.controller';
import { LivePracticeService } from './practice/live-practice.service';

@Module({
  imports: [
    AiModule,
    ChatGptModule,
    MongooseModule.forFeature([
      { name: QuestionSet.name, schema: QuestionSetSchema },
      { name: LiveQuestion.name, schema: LiveQuestionSchema },
      { name: LiveSession.name, schema: LiveSessionSchema },
      { name: Session.name, schema: SessionSchema },
      { name: SessionEvaluation.name, schema: SessionEvaluationSchema },
      { name: SetAttempt.name, schema: SetAttemptSchema },
      { name: Topic.name, schema: TopicSchema },
    ]),
  ],
  controllers: [
    SessionsController,
    InferenceTestController,
    LivePracticeController,
  ],
  providers: [SessionsService, SessionInferenceService, LivePracticeService],
})
export class SessionsModule {}
