import { beforeEach, describe, expect, it } from 'vitest';
import {
  KsefApiV2Client,
  type HttpClient,
  type QueryInternalIdsResponse
} from '../../src/index.js';
import { ValidationError } from '../../src/types/common.js';
import { createMockHttpClient } from '../helpers/mock-http-client.js';

describe('client.internalIds', () => {
  const mock = createMockHttpClient();
  const service = new KsefApiV2Client({
    environment: 'test',
    httpClient: mock as unknown as HttpClient
  }).internalIds;
  const id = '9876543210-12345';

  beforeEach(() => mock.reset());

  it('creates a unit with an explicit bearer token and without retrying', async () => {
    mock.mockResponse(undefined, { status: 204 });
    const request = { id, name: 'Oddział Północ' };

    await expect(service.create('access-token', request)).resolves.toBeUndefined();
    expect(mock.getLastRequest()).toEqual({
      method: 'POST',
      url: 'https://api-test.ksef.mf.gov.pl/v2/internal-ids',
      headers: { Authorization: 'Bearer access-token' },
      body: JSON.stringify(request),
      maxRetries: 0,
      skipAuthRetry: true
    });
  });

  it('updates only the unit name for an internal identifier', async () => {
    mock.mockResponse(undefined, { status: 204 });
    const request = { name: 'Magazyn' };

    await expect(service.updateName('access-token', id, request)).resolves.toBeUndefined();
    expect(mock.getLastRequest()).toEqual({
      method: 'POST',
      url: `https://api-test.ksef.mf.gov.pl/v2/internal-ids/${id}`,
      headers: { Authorization: 'Bearer access-token' },
      body: JSON.stringify(request),
      maxRetries: 0,
      skipAuthRetry: true
    });
  });

  it.each(['', ' ', '.', '..', 'query', 'Query', 'test/id'])(
    'rejects invalid identifier %j before sending a rename request',
    async (invalidId) => {
      await expect(service.updateName('access-token', invalidId, { name: 'Magazyn' }))
        .rejects.toBeInstanceOf(ValidationError);
      expect(mock.request).not.toHaveBeenCalled();
    }
  );

  it('sends filters in the body and carries the next page cursor in the header', async () => {
    const request = { id, name: 'Oddział' };
    const firstPage: QueryInternalIdsResponse = {
      internalIds: [{ id, name: 'Oddział Północ', dateCreated: '2026-12-02T09:00:00Z' }],
      continuationToken: 'next+/='
    };
    const lastPage: QueryInternalIdsResponse = { internalIds: [], continuationToken: '' };
    mock.mockResponseOnce(firstPage);
    mock.mockResponseOnce(lastPage);

    const page = await service.query('access-token', request, { pageSize: 100 });
    expect(page).toEqual(firstPage);
    expect(mock.getLastRequest()).toEqual({
      method: 'POST',
      url: 'https://api-test.ksef.mf.gov.pl/v2/internal-ids/query?pageSize=100',
      headers: { Authorization: 'Bearer access-token' },
      body: JSON.stringify(request)
    });

    await expect(service.query('access-token', request, {
      pageSize: 100,
      continuationToken: page.continuationToken
    })).resolves.toEqual(lastPage);
    expect(mock.getLastRequest()?.headers).toEqual({
      Authorization: 'Bearer access-token',
      'x-continuation-token': 'next+/='
    });
  });

  it('uses the server default page size and omits the continuation header for an empty cursor', async () => {
    mock.mockResponse({ internalIds: [], continuationToken: '' });

    await service.query('access-token', undefined, { continuationToken: '' });
    expect(mock.getLastRequest()).toEqual({
      method: 'POST',
      url: 'https://api-test.ksef.mf.gov.pl/v2/internal-ids/query',
      headers: { Authorization: 'Bearer access-token' },
      body: '{}'
    });
  });
});
