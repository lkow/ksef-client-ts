import { describe, it, expect, vi } from 'vitest';
import { HttpClient, type HttpRequestOptions, type HttpResponse } from '../../src/utils/http.js';
import { AuthenticationError, KsefApiError } from '../../src/types/common.js';
import { RateLimitError } from '../../src/types/limits.js';
import { DefaultAuthManager, type AuthManager } from '../../src/api2/auth-manager.js';
import type { HttpClientOptions } from '../../src/types/config.js';
import { AuthenticationV2Service } from '../../src/api2/services/authentication.js';
import { AuthSessionService } from '../../src/api2/services/auth-sessions.js';
import { TokenService } from '../../src/api2/services/token.js';

function createStubAuthManager(overrides: Partial<AuthManager> = {}): AuthManager {
  let accessToken = 'managed-access-token';
  let refreshToken = 'managed-refresh-token';

  return {
    getAccessToken: () => accessToken,
    setAccessToken: (token) => {
      accessToken = token;
    },
    getRefreshToken: () => refreshToken,
    setRefreshToken: (token) => {
      refreshToken = token;
    },
    onUnauthorized: async () => null,
    ...overrides
  };
}

class TestHttpClient extends HttpClient {
  constructor(
    private readonly run: (options: HttpRequestOptions) => Promise<HttpResponse<unknown>>,
    options: HttpClientOptions = {}
  ) {
    super({ maxRetries: 3, ...options });
  }

  protected override async executeRequest<T>(requestOptions: HttpRequestOptions, _url: URL): Promise<HttpResponse<T>> {
    return await this.run(requestOptions) as HttpResponse<T>;
  }
}

describe('HttpClient rate-limit retries', () => {
  const serverLimit = Object.assign(
    new KsefApiError('Too many requests', { statusCode: 429 }),
    { headers: { 'retry-after': '60' } }
  );
  const url = 'https://example.com/tokens/rev2';

  it.each([
    ['server 429', serverLimit],
    ['local rate limit', new RateLimitError('Limit exceeded', 60_000)]
  ])('propagates %s immediately when retries are disabled', async (_source, error) => {
    vi.useFakeTimers();
    try {
      const run = vi.fn().mockRejectedValue(error);
      const rejected = vi.fn();
      const client = new TestHttpClient(run);
      void client.request({ method: 'POST', url, maxRetries: 0 }).catch(rejected);

      await vi.advanceTimersByTimeAsync(0);

      expect(rejected).toHaveBeenCalledWith(error);
      expect(run).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('honors Retry-After while another attempt is available', async () => {
    vi.useFakeTimers();
    try {
      const response = { status: 200, statusText: 'OK', headers: {}, data: {} };
      const run = vi.fn().mockRejectedValueOnce(serverLimit).mockResolvedValueOnce(response);
      const client = new TestHttpClient(run);
      const result = client.request({ method: 'GET', url, maxRetries: 1 });

      await vi.advanceTimersByTimeAsync(59_999);
      expect(run).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);

      await expect(result).resolves.toEqual(response);
      expect(run).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('HttpClient AuthManager integration', () => {
  it('injects managed access token when Authorization header is absent', async () => {
    const authManager = createStubAuthManager();
    const run = vi.fn(async (options: HttpRequestOptions) => ({
      status: 200,
      statusText: 'OK',
      headers: {},
      data: { ok: true, authorization: options.headers?.Authorization }
    }));
    const client = new TestHttpClient(run, { authManager });

    const response = await client.request({
      method: 'GET',
      url: 'https://example.com/test'
    });

    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]?.[0].headers?.Authorization).toBe('Bearer managed-access-token');
    expect((response.data as { authorization?: string }).authorization).toBe('Bearer managed-access-token');
  });

  it.each([undefined, { authorization: 'bearer managed-access-token' }])('refreshes the managed session after 401 with headers %j', async (headers) => {
    const onUnauthorized = vi.fn(async () => 'refreshed-access-token');
    const authManager = createStubAuthManager({ onUnauthorized });
    const run = vi.fn()
      .mockRejectedValueOnce(new AuthenticationError('Unauthorized', { statusCode: 401 }))
      .mockResolvedValueOnce({
        status: 200,
        statusText: 'OK',
        headers: {},
        data: { ok: true }
      });
    const client = new TestHttpClient(run, { authManager });

    const response = await client.request({
      method: 'GET',
      url: 'https://example.com/secure',
      ...(headers ? { headers } : {})
    });

    expect(response.data).toEqual({ ok: true });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.calls[1]?.[0].headers?.Authorization).toBe('Bearer refreshed-access-token');
  });

  it('preserves a caller credential on 401 from a legacy service', async () => {
    const onUnauthorized = vi.fn(async () => 'refreshed-access-token');
    const error = new AuthenticationError('Expired', { statusCode: 401 });
    const run = vi.fn().mockRejectedValue(error);
    const client = new TestHttpClient(run, { authManager: createStubAuthManager({ onUnauthorized }) });

    await expect(new AuthenticationV2Service(client, 'test').redeemTokens('caller-credential')).rejects.toBe(error);

    expect(run).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      headers: { Authorization: 'Bearer caller-credential' }
    }));
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('reuses a token refreshed by another request before the second 401 arrives', async () => {
    const refresh = vi.fn(async () => 'refreshed-access-token');
    const authManager = new DefaultAuthManager(refresh, 'expired-access-token', 'refresh-token');
    const error = new AuthenticationError('Expired', { statusCode: 401 });
    let rejectSecond!: (error: Error) => void;
    const secondResponse = new Promise<HttpResponse>((_resolve, reject) => { rejectSecond = reject; });
    const ok = { status: 200, statusText: 'OK', headers: {}, data: null };
    const run = vi.fn()
      .mockRejectedValueOnce(error)
      .mockReturnValueOnce(secondResponse)
      .mockResolvedValue(ok);
    const client = new TestHttpClient(run, { authManager });
    const options = { method: 'GET', url: 'https://example.com/secure' } as const;

    const first = client.request(options);
    const second = client.request(options);
    await expect(first).resolves.toEqual(ok);
    rejectSecond(error);
    await expect(second).resolves.toEqual(ok);

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(run.mock.calls.map(([request]) => request.headers?.Authorization)).toEqual([
      'Bearer expired-access-token', 'Bearer expired-access-token',
      'Bearer refreshed-access-token', 'Bearer refreshed-access-token'
    ]);
  });

  it('does not reuse an explicitly replaced token even when the refresh token is unchanged', async () => {
    const refresh = vi.fn(async () => 'refreshed-access-token');
    const authManager = new DefaultAuthManager(refresh, 'expired-access-token', 'refresh-token');
    const error = new AuthenticationError('Expired', { statusCode: 401 });
    const run = vi.fn(async () => {
      authManager.setAccessToken('replacement-access-token');
      throw error;
    });
    const client = new TestHttpClient(run, { authManager });

    await expect(client.request({ method: 'GET', url: 'https://example.com/secure' })).rejects.toBe(error);

    expect(run).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, 'Basic fixture'],
    [{ authorization: 'Bearer caller-credential' }, 'Bearer caller-credential']
  ] as const)('respects explicit authorization across default and request headers %j', async (headers, expected) => {
    const onUnauthorized = vi.fn();
    const error = new AuthenticationError('Expired', { statusCode: 401 });
    const run = vi.fn().mockRejectedValue(error);
    const client = new TestHttpClient(run, {
      authManager: createStubAuthManager({ onUnauthorized }),
      headers: { Authorization: 'Basic fixture' }
    });

    await expect(client.request({
      method: 'GET', url: 'https://example.com/secure', ...(headers ? { headers } : {})
    })).rejects.toBe(error);

    expect(run).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ headers: { Authorization: expected } }));
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('does not refresh an in-flight request after its managed session changes', async () => {
    const onUnauthorized = vi.fn();
    const authManager = createStubAuthManager({ onUnauthorized });
    const error = new AuthenticationError('Expired', { statusCode: 401 });
    const run = vi.fn(async () => {
      authManager.setAccessToken('another-access-token');
      authManager.setRefreshToken('another-refresh-token');
      throw error;
    });
    const client = new TestHttpClient(run, { authManager });

    await expect(client.request({ method: 'GET', url: 'https://example.com/secure' })).rejects.toBe(error);

    expect(run).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('does not replay a request when its credentials change during refresh', async () => {
    const authManager = createStubAuthManager();
    authManager.onUnauthorized = async () => {
      authManager.setAccessToken('another-access-token');
      authManager.setRefreshToken('another-refresh-token');
      return 'new-access-token';
    };
    const error = new AuthenticationError('Expired', { statusCode: 401 });
    const run = vi.fn().mockRejectedValue(error);
    const client = new TestHttpClient(run, { authManager });

    await expect(client.request({ method: 'GET', url: 'https://example.com/secure' })).rejects.toBe(error);

    expect(run).toHaveBeenCalledTimes(1);
  });

  it('does not refresh if a 401 arrives on the final attempt', async () => {
    const onUnauthorized = vi.fn(async () => 'refreshed-access-token');
    const error = new AuthenticationError('Expired', { statusCode: 401 });
    const run = vi.fn().mockRejectedValue(error);
    const client = new TestHttpClient(run, { authManager: createStubAuthManager({ onUnauthorized }) });

    await expect(client.request({
      method: 'GET',
      url: 'https://example.com/secure',
      maxRetries: 0
    })).rejects.toBe(error);

    expect(run).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('does not trigger refresh when skipAuthRetry is true', async () => {
    const onUnauthorized = vi.fn(async () => 'refreshed-access-token');
    const authManager = createStubAuthManager({ onUnauthorized });
    const run = vi.fn().mockRejectedValueOnce(new AuthenticationError('Unauthorized', { statusCode: 401 }));
    const client = new TestHttpClient(run, { authManager });

    await expect(client.request({
      method: 'POST',
      url: 'https://example.com/auth/token/refresh',
      headers: {
        Authorization: 'Bearer refresh-token'
      },
      skipAuthRetry: true
    })).rejects.toBeInstanceOf(AuthenticationError);

    expect(onUnauthorized).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe('rev2 operations through HttpClient', () => {
  const credential = 'caller-credential';
  const readAuth = (http: HttpClient) =>
    new AuthenticationV2Service(http, 'test').getAuthenticationStatusRev2('auth-ref', credential);
  const issue = (http: HttpClient) =>
    new TokenService(http, 'test').generateTokenRev2(credential, {
      permissions: ['InvoiceRead'],
      description: 'Test integration'
    });
  const approve = (http: HttpClient) =>
    new TokenService(http, 'test').approveToken(credential, 'token-ref');

  it.each([
    ['/auth/rev2/auth-ref', readAuth],
    ['/auth/sessions/rev2', (http: HttpClient) => new AuthSessionService(http, 'test').listSessionsRev2(credential)],
    ['/tokens/rev2', issue],
    ['/tokens/rev2', (http: HttpClient) => new TokenService(http, 'test').queryTokensRev2(credential)],
    ['/tokens/rev2/token-ref', (http: HttpClient) => new TokenService(http, 'test').getTokenRev2(credential, 'token-ref')],
    ['/tokens/token-ref/approve', approve]
  ] as const)('preserves the caller credential on 401 from %s', async (path, call) => {
    const onUnauthorized = vi.fn(async () => 'other-session-access-token');
    const error = new AuthenticationError('Expired', { statusCode: 401 });
    const run = vi.fn().mockRejectedValue(error);
    const client = new TestHttpClient(run, { authManager: createStubAuthManager({ onUnauthorized }) });

    await expect(call(client)).rejects.toBe(error);

    expect(run).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      url: `https://api-test.ksef.mf.gov.pl/v2${path}`,
      headers: { Authorization: `Bearer ${credential}` }
    }));
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it.each([
    ['issue', issue, new KsefApiError('Connection lost')],
    ['approve', approve, new KsefApiError('Server error', { statusCode: 500 })],
    ['read authentication status', readAuth, new KsefApiError('Gone', { statusCode: 410 })]
  ] as const)('propagates an error from %s after one attempt', async (_operation, call, error) => {
    const run = vi.fn().mockRejectedValue(error);
    const client = new TestHttpClient(run);

    await expect(call(client)).rejects.toBe(error);
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe('HttpClient X-System-Warning integration', () => {
  it('calls onSystemWarning when a successful response contains X-System-Warning', async () => {
    const onSystemWarning = vi.fn();
    const run = vi.fn(async () => ({
      status: 200,
      statusText: 'OK',
      headers: {
        'X-System-Warning': '[WARN_1]: First warning'
      },
      data: { ok: true }
    }));
    const client = new TestHttpClient(run, { onSystemWarning });

    await client.request({
      method: 'GET',
      url: 'https://example.com/test?value=1'
    });

    expect(onSystemWarning).toHaveBeenCalledTimes(1);
    expect(onSystemWarning).toHaveBeenCalledWith({
      code: 'WARN_1',
      message: 'First warning',
      raw: '[WARN_1]: First warning',
      method: 'GET',
      url: 'https://example.com/test?value=1',
      status: 200
    });
  });

  it('parses multiple system warnings from a case-insensitive header', async () => {
    const onSystemWarning = vi.fn();
    const run = vi.fn(async () => ({
      status: 202,
      statusText: 'Accepted',
      headers: {
        'x-system-warning': '[WARN_1]: First warning | [WARN_2]: Second warning'
      },
      data: null
    }));
    const client = new TestHttpClient(run, { onSystemWarning });

    await client.request({
      method: 'POST',
      url: 'https://example.com/process'
    });

    expect(onSystemWarning).toHaveBeenCalledTimes(2);
    expect(onSystemWarning.mock.calls.map(([warning]) => warning)).toEqual([
      {
        code: 'WARN_1',
        message: 'First warning',
        raw: '[WARN_1]: First warning | [WARN_2]: Second warning',
        method: 'POST',
        url: 'https://example.com/process',
        status: 202
      },
      {
        code: 'WARN_2',
        message: 'Second warning',
        raw: '[WARN_1]: First warning | [WARN_2]: Second warning',
        method: 'POST',
        url: 'https://example.com/process',
        status: 202
      }
    ]);
  });

  it('passes unparsed system warning headers as UNKNOWN', async () => {
    const onSystemWarning = vi.fn();
    const run = vi.fn(async () => ({
      status: 200,
      statusText: 'OK',
      headers: {
        'X-System-Warning': 'unexpected warning format'
      },
      data: { ok: true }
    }));
    const client = new TestHttpClient(run, { onSystemWarning });

    await client.request({
      method: 'GET',
      url: 'https://example.com/test'
    });

    expect(onSystemWarning).toHaveBeenCalledWith({
      code: 'UNKNOWN',
      message: 'unexpected warning format',
      raw: 'unexpected warning format',
      method: 'GET',
      url: 'https://example.com/test',
      status: 200
    });
  });

  it('does not let onSystemWarning errors change a successful response', async () => {
    const onSystemWarning = vi.fn(() => {
      throw new Error('observer failed');
    });
    const run = vi.fn(async () => ({
      status: 200,
      statusText: 'OK',
      headers: {
        'X-System-Warning': '[WARN_1]: First warning'
      },
      data: { ok: true }
    }));
    const client = new TestHttpClient(run, { onSystemWarning });

    await expect(client.request({
      method: 'GET',
      url: 'https://example.com/test'
    })).resolves.toMatchObject({
      status: 200,
      data: { ok: true }
    });

    expect(onSystemWarning).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
