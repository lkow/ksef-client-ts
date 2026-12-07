import { describe, expect, it } from 'vitest';
import { KsefApiV2Client, TestDataService, type HttpClient } from '../../src/index.js';
import { createMockHttpClient } from '../helpers/mock-http-client.js';

describe('expireTokenApproval', () => {
  it('sends an authenticated POST with an encoded reference and no retries on TEST', async () => {
    const mockHttpClient = createMockHttpClient();
    mockHttpClient.mockResponse(undefined, { status: 204 });
    const client = new KsefApiV2Client({
      environment: 'test',
      httpClient: mockHttpClient as unknown as HttpClient
    });

    await expect(client.testData!.expireTokenApproval('access-token', 'token/ref'))
      .resolves.toBeUndefined();
    expect(mockHttpClient.getLastRequest()).toEqual({
      method: 'POST',
      url: 'https://api-test.ksef.mf.gov.pl/v2/testdata/tokens/token%2Fref/expire-approval',
      headers: { Authorization: 'Bearer access-token' },
      maxRetries: 0,
      skipAuthRetry: true
    });
  });

  it.each(['demo', 'prod'] as const)('rejects calls on %s before sending a request', async (environment) => {
    const mockHttpClient = createMockHttpClient();
    const httpClient = mockHttpClient as unknown as HttpClient;
    const client = new KsefApiV2Client({ environment, httpClient });
    const service = new TestDataService(httpClient, environment);

    expect(client.testData).toBeUndefined();
    await expect(service.expireTokenApproval('access-token', 'token/ref'))
      .rejects.toThrow('Test data APIs are available only on the TE environment.');
    expect(mockHttpClient.request).not.toHaveBeenCalled();
  });
});
