import { AsyncLocalStorage } from 'node:async_hooks';
import { HttpException } from '@nestjs/common';

interface LogContext {
  requestId: string;
  trace?: string;
  spanId?: string;
  sampled?: boolean;
}

export const logContext = new AsyncLocalStorage<LogContext>();

/**
 * Writes a structured operational event without request payloads.
 *
 * @param severity Cloud Logging severity.
 * @param event Stable event name.
 * @param fields Explicitly allowlisted diagnostic fields.
 */
export function appLog(
  severity: 'INFO' | 'WARNING' | 'ERROR',
  event: string,
  fields: Record<string, unknown> = {},
): void {
  const context = logContext.getStore();
  process.stdout.write(
    JSON.stringify({
      ...fields,
      severity,
      message: event.split('.').map(eventWord).join(' '),
      event,
      timestamp: new Date().toISOString(),
      requestId: context?.requestId,
      'logging.googleapis.com/trace': context?.trace,
      'logging.googleapis.com/spanId': context?.spanId,
      'logging.googleapis.com/trace_sampled': context?.sampled,
    }) + '\n',
  );
}

/**
 * Formats event words for readable Cloud Logging messages.
 *
 * @param word One segment of a structured event name.
 * @returns Display label preserving product names and acronyms.
 */
function eventWord(word: string): string {
  const labels: Record<string, string> = {
    chatgpt: 'ChatGPT',
    ai: 'AI',
    http: 'HTTP',
  };
  return labels[word] ?? word.charAt(0).toUpperCase() + word.slice(1);
}

/**
 * Extracts diagnostic identifiers without logging exception messages or bodies.
 *
 * @param error Upstream or application failure.
 * @returns Safe status, code, request ID, and stack frames.
 */
export function safeError(error: unknown): Record<string, unknown> {
  const value = error as {
    status?: unknown;
    code?: unknown;
    request_id?: unknown;
  } | null;
  return {
    upstreamStatus:
      !(error instanceof HttpException) && typeof value?.status === 'number'
        ? value.status
        : undefined,
    errorCode: identifier(value?.code),
    providerRequestId: identifier(value?.request_id),
    errorType: error instanceof Error ? identifier(error.name) : undefined,
    stackFrames:
      error instanceof Error
        ? error.stack
            ?.split('\n')
            .filter((line) => /^\s+at /.test(line))
            .slice(0, 15)
        : undefined,
  };
}

/**
 * Restricts provider identifiers to short tokens without URL or body content.
 *
 * @param input Untrusted diagnostic identifier.
 * @returns Valid identifier, or undefined.
 */
function identifier(input: unknown): string | undefined {
  return typeof input === 'string' && /^[a-zA-Z0-9_.:-]{1,160}$/.test(input)
    ? input
    : undefined;
}
