import {
  ExecutionContext,
  INestApplication,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import type { Server } from 'node:http';
import request from 'supertest';
import { JwtAuthGuard } from '../../src/auth/guards/jwt-auth.guard';
import { CsrfGuard } from '../../src/auth/guards/csrf.guard';
import { LivePracticeController } from '../../src/sessions/practice/live-practice.controller';
import { LivePracticeService } from '../../src/sessions/practice/live-practice.service';
import type { RequestWithUser } from '../../src/auth/types/request-with-user.type';

describe('live practice HTTP contracts', () => {
  const sessionId = '507f1f77bcf86cd799439011';
  const base = `/sessions/live/${sessionId}/practice`;
  let app: INestApplication;
  const practice = { list: jest.fn(), get: jest.fn(), submit: jest.fn() };

  beforeEach(async () => {
    jest.resetAllMocks();
    const module = await Test.createTestingModule({
      controllers: [LivePracticeController],
      providers: [
        { provide: LivePracticeService, useValue: practice },
        { provide: APP_GUARD, useClass: CsrfGuard },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate(context: ExecutionContext): boolean {
          const req = context.switchToHttp().getRequest<RequestWithUser>();
          if (req.headers.authorization !== 'Bearer test')
            throw new UnauthorizedException();
          req.user = {
            userId: 'authenticated-student',
          } as RequestWithUser['user'];
          return true;
        },
      })
      .compile();
    app = module.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('requires login for reads', async () => {
    await request(app.getHttpServer() as Server)
      .get(base)
      .expect(401);
    expect(practice.list).not.toHaveBeenCalled();
  });

  it('forwards the authenticated user and returns private, non-cacheable questions', async () => {
    practice.get.mockResolvedValue({ sessionId, level: 7, questions: [] });
    const response = await request(app.getHttpServer() as Server)
      .get(`${base}/7`)
      .set('Authorization', 'Bearer test')
      .expect(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(practice.get).toHaveBeenCalledWith(
      'authenticated-student',
      sessionId,
      7,
    );
  });

  it('validates session IDs and integer levels', async () => {
    await request(app.getHttpServer() as Server)
      .get('/sessions/live/invalid/practice')
      .set('Authorization', 'Bearer test')
      .expect(400);
    await request(app.getHttpServer() as Server)
      .get(`${base}/1.5`)
      .set('Authorization', 'Bearer test')
      .expect(400);
    expect(practice.get).not.toHaveBeenCalled();
  });

  it('requires CSRF on submissions even when authenticated', async () => {
    await request(app.getHttpServer() as Server)
      .post(`${base}/7/submit`)
      .set('Authorization', 'Bearer test')
      .send({ answers: [{ questionId: 'q1', answer: 'a' }] })
      .expect(403);
    expect(practice.submit).not.toHaveBeenCalled();
  });

  it('submits answers and returns 200 without advancing to another level', async () => {
    const body = { answers: [{ questionId: 'q1', answer: 'a' }] };
    practice.submit.mockResolvedValue({
      sessionId,
      level: 7,
      answers: [],
      mcqScore: 1,
    });
    const response = await request(app.getHttpServer() as Server)
      .post(`${base}/7/submit`)
      .set('Authorization', 'Bearer test')
      .set('Cookie', 'csrf_token=csrf')
      .set('x-csrf-token', 'csrf')
      .send(body)
      .expect(200);
    expect(practice.submit).toHaveBeenCalledWith(
      'authenticated-student',
      sessionId,
      7,
      body,
    );
    expect(response.body).not.toHaveProperty('nextQuestion');
  });

  it.each([
    {},
    { answers: [] },
    { answers: [{ questionId: 'q1', answer: '' }] },
    { answers: [{ questionId: 'q1', answer: 'a', score: 1 }] },
    { answers: [{ questionId: 'q1', answer: 'a' }], userId: 'someone-else' },
  ])('rejects invalid or caller-controlled submission fields', async (body) => {
    await request(app.getHttpServer() as Server)
      .post(`${base}/7/submit`)
      .set('Authorization', 'Bearer test')
      .set('Cookie', 'csrf_token=csrf')
      .set('x-csrf-token', 'csrf')
      .send(body)
      .expect(400);
    expect(practice.submit).not.toHaveBeenCalled();
  });
});
