import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { appLog, logContext } from './app-log';

/**
 * Correlates all HTTP outcomes, including guards and aborted responses.
 *
 * @param request Incoming request.
 * @param response Outgoing response.
 * @param next Next middleware.
 */
export function requestLogging(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  const requestId = randomUUID();
  logContext.run(
    {
      requestId,
    },
    () => {
      response.setHeader('X-Request-ID', requestId);
      const startedAt = performance.now();
      let logged = false;
      /**
       * Emits exactly one terminal request event.
       */
      const finish = (): void => {
        if (logged) return;
        logged = true;
        const aborted = !response.writableFinished;
        const status = response.statusCode;
        appLog(
          aborted || status >= 500
            ? 'ERROR'
            : status >= 400
              ? 'WARNING'
              : 'INFO',
          aborted ? 'http.request.aborted' : 'http.request.completed',
          {
            method: request.method,
            route:
              (request.route as { path?: string } | undefined)?.path ??
              '<unmatched>',
            status: aborted ? undefined : status,
            durationMs: Math.round(performance.now() - startedAt),
          },
        );
      };
      response.once('finish', finish);
      response.once('close', finish);
      next();
    },
  );
}
