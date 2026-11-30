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
  const project =
    process.env.GOOGLE_CLOUD_PROJECT ?? process.env.GCLOUD_PROJECT;
  const match = /^([a-f\d]{32})\/(\d{1,20})(?:;o=([01]))?$/.exec(
    request.get('x-cloud-trace-context') ?? '',
  );
  const span = match ? BigInt(match[2]) : 0n;
  const validTrace =
    match &&
    project &&
    /^[a-zA-Z0-9:._-]+$/.test(project) &&
    span > 0n &&
    span <= 0xffffffffffffffffn;
  logContext.run(
    {
      requestId,
      ...(validTrace && {
        trace: `projects/${project}/traces/${match[1]}`,
        spanId: span.toString(16).padStart(16, '0'),
        sampled: match[3] === '1',
      }),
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
