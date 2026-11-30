import { appLog, safeError } from '../../src/common/logging/app-log';

describe('safe provider diagnostics', () => {
  it('shows readable messages without changing searchable event names', () => {
    const output = jest
      .spyOn(process.stdout, 'write')
      .mockImplementation(() => true);
    try {
      appLog('INFO', 'chatgpt.connection.lookup');
      appLog('INFO', 'ai.request.completed');
      appLog('INFO', 'http.request.completed');
      const logs = output.mock.calls.map(
        ([line]) =>
          JSON.parse(String(line)) as { message: string; event: string },
      );
      expect(logs).toEqual([
        expect.objectContaining({
          message: 'ChatGPT Connection Lookup',
          event: 'chatgpt.connection.lookup',
        }),
        expect.objectContaining({
          message: 'AI Request Completed',
          event: 'ai.request.completed',
        }),
        expect.objectContaining({
          message: 'HTTP Request Completed',
          event: 'http.request.completed',
        }),
      ]);
    } finally {
      output.mockRestore();
    }
  });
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
