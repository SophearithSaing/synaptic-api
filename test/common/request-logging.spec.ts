import {
  Controller,
  ForbiddenException,
  Get,
  INestApplication,
  UseGuards,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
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
    output = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });

  afterEach(async () => {
    output.mockRestore();
    await app.close();
  });

  it('records guard failures with the final 403 status and no query secrets', async () => {
    const result = await request(app.getHttpServer()).get(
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
    const result = await request(app.getHttpServer()).get('/ok');
    const logs = output.mock.calls.map(
      ([line]) => JSON.parse(String(line)) as Record<string, unknown>,
    );
    expect(logs).toHaveLength(2);
    expect(
      logs.every((log) => log.requestId === result.headers['x-request-id']),
    ).toBe(true);
    output.mockClear();
    await request(app.getHttpServer()).get('/error').expect(500);
    expect(output.mock.calls.join('')).not.toContain('access_token');
    expect(output.mock.calls.join('')).toContain('stackFrames');
  });
});
