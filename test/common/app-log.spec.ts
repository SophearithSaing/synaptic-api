import { safeError } from '../../src/common/logging/app-log';

describe('safe provider diagnostics', () => {
  it('keeps only safe identifiers, status and stack frames', () => {
    const error = Object.assign(new Error('Authorization: Bearer private'), {
      code: 'quota_exceeded',
      status: 429,
      request_id: 'req_123',
      body: { apiKey: 'secret' },
    });
    const fields = safeError(error);
    expect(fields).toMatchObject({
      errorCode: 'quota_exceeded',
      upstreamStatus: 429,
      providerRequestId: 'req_123',
    });
    expect(JSON.stringify(fields)).not.toMatch(
      /private|Authorization|secret|apiKey/,
    );
    expect(
      safeError({ code: 'https://callback?code=secret' }).errorCode,
    ).toBeUndefined();
  });
});
