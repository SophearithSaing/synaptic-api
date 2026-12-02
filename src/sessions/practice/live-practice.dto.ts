import { Type } from 'class-transformer';
import { ArrayNotEmpty, IsArray, ValidateNested } from 'class-validator';
import { QuestionType } from '../../questions/schemas/question-set.schema';
import { SubmitAnswerItemDto } from '../dtos/session.dto';

export class SubmitPracticeDto {
  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => SubmitAnswerItemDto)
  answers: SubmitAnswerItemDto[];
}

export interface PracticeLevelsResponse {
  sessionId: string;
  levels: number[];
}

export interface PracticeQuestion {
  id: string;
  type: QuestionType;
  prompt: string;
  options?: Array<{ id: string; text: string }>;
  targetConcepts: string[];
}

export interface PracticeLevelResponse {
  sessionId: string;
  level: number;
  questions: PracticeQuestion[];
}

export interface PracticeAnswerResult {
  questionId: string;
  answer: string;
  reviewMode: 'graded' | 'self-review';
  score: number | null;
  correctAnswer: string;
  correctAnswerText: string | null;
  feedback: string | null;
  referenceFeedback: string | null;
}

export interface PracticeSubmitResponse {
  sessionId: string;
  level: number;
  mcqScore: number | null;
  answers: PracticeAnswerResult[];
}
