import {
  Controller,
  ForbiddenException,
  Get,
  INestApplication,
  UseGuards,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { Server } from 'node:http';
import { requestLogging } from '../../src/common/logging/request-logging';
import { HttpExceptionFilter } from '../../src/common/logging/http-exception.filter';
import { appLog } from '../../src/common/logging/app-log';

class DenyGuard {
  canActivate(): boolean {
    throw new ForbiddenException('secret cookie');
  }
}

@Controller()
class TestController {
  @Get('ok')
  ok(): string {
    appLog('INFO', 'test.inside');
    return 'ok';
  }

  @Get('denied')
  @UseGuards(DenyGuard)
  denied(): void {}

  @Get('error')
  error(): void {
    throw new Error('access_token=secret');
  }
}

describe('structured request logging', () => {
  let app: INestApplication;
  let output: jest.SpyInstance;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      controllers: [TestController],
    }).compile();
    app = module.createNestApplication();
    app.use(requestLogging);
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
    await app.listen(0, '127.0.0.1');
    output = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });

  afterEach(async () => {
    output.mockRestore();
    await app.close();
  });

  it('records guard failures with the final 403 status and no query secrets', async () => {
    const result = await request(app.getHttpServer() as Server).get(
      '/denied?code=private',
    );
    expect(result.status).toBe(403);
    expect(result.headers['x-request-id']).toBeDefined();
    const logs = output.mock.calls.map(
      ([line]) => JSON.parse(String(line)) as Record<string, unknown>,
    );
    expect(logs).toEqual([
      expect.objectContaining({ status: 403, severity: 'WARNING' }),
    ]);
    expect(JSON.stringify(logs)).not.toMatch(/private|secret/);
  });

  it('correlates nested events with the request and sanitizes unexpected errors', async () => {
    const result = await request(app.getHttpServer() as Server).get('/ok');
    const logs = output.mock.calls.map(
      ([line]) => JSON.parse(String(line)) as Record<string, unknown>,
    );
    expect(logs).toHaveLength(2);
    expect(
      logs.every((log) => log.requestId === result.headers['x-request-id']),
    ).toBe(true);
    output.mockClear();
    await request(app.getHttpServer() as Server)
      .get('/error')
      .expect(500);
    expect(output.mock.calls.join('')).not.toContain('access_token');
    expect(output.mock.calls.join('')).toContain('stackFrames');
  });

  it('ignores Cloud Trace configuration while retaining request correlation', async () => {
    const previous = process.env.GOOGLE_CLOUD_PROJECT;
    process.env.GOOGLE_CLOUD_PROJECT = 'synaptic-test';
    try {
      const result = await request(app.getHttpServer() as Server)
        .get('/ok')
        .set(
          'X-Cloud-Trace-Context',
          '1234567890abcdef1234567890abcdef/255;o=1',
        )
        .expect(200);
      const logs = output.mock.calls.map(
        ([line]) => JSON.parse(String(line)) as Record<string, unknown>,
      );
      for (const log of logs) {
        expect(log).not.toHaveProperty('logging.googleapis.com/trace');
        expect(log).not.toHaveProperty('logging.googleapis.com/spanId');
        expect(log).not.toHaveProperty('logging.googleapis.com/trace_sampled');
        expect(log.requestId).toBe(result.headers['x-request-id']);
      }
    } finally {
      if (previous === undefined) delete process.env.GOOGLE_CLOUD_PROJECT;
      else process.env.GOOGLE_CLOUD_PROJECT = previous;
    }
  });

  it('does not log unknown paths and isolates concurrent request IDs', async () => {
    const results = await Promise.all([
      request(app.getHttpServer() as Server).get('/ok'),
      request(app.getHttpServer() as Server).get('/ok'),
      request(app.getHttpServer() as Server).get('/private-value?token=secret'),
    ]);
    const ids = results.map((result) => result.headers['x-request-id']);
    expect(new Set(ids).size).toBe(3);
    const logs = output.mock.calls.map(
      ([line]) => JSON.parse(String(line)) as Record<string, unknown>,
    );
    expect(
      logs.filter((log) => log.event === 'http.request.completed'),
    ).toHaveLength(3);
    expect(logs.find((log) => log.requestId === ids[2])).toMatchObject({
      route: '<unmatched>',
      status: 404,
    });
    expect(JSON.stringify(logs)).not.toMatch(/private-value|secret/);
  });
});
