import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from '@nestjs/common';
import type { Response } from 'express';
import { appLog, safeError } from './app-log';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  /**
   * Preserves HTTP errors while recording safe unexpected-failure diagnostics.
   *
   * @param exception Handler, guard, or middleware error.
   * @param host Current HTTP execution context.
   */
  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const status =
      exception instanceof HttpException ? exception.getStatus() : 500;
    if (status >= 500) {
      appLog('ERROR', 'http.request.failed', {
        status,
        ...safeError(exception),
      });
    }
    if (response.headersSent) {
      response.end();
      return;
    }
    const body =
      exception instanceof HttpException
        ? exception.getResponse()
        : { statusCode: 500, message: 'Internal server error' };
    response
      .status(status)
      .json(
        typeof body === 'string' ? { statusCode: status, message: body } : body,
      );
  }
}
