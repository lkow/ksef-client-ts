import { ValidationError } from '@/types/common.js';
import type { HttpClient } from '@/utils/http.js';
import { buildQueryString, createRequestBody } from '@/utils/http.js';
import { validateInternalId } from '@/utils/validation.js';
import { Routes } from '../routes.js';
import { API_V2_BASE_URLS, type ApiV2Environment } from '../types/common.js';
import type {
  CreateInternalIdRequest,
  InternalIdPaginationOptions,
  QueryInternalIdsRequest,
  QueryInternalIdsResponse,
  UpdateInternalIdRequest
} from '../types/internal-ids.js';

/** Manages internal identifiers in the current NIP context (API 2.11.0+). */
export class InternalIdsService {
  private readonly baseUrl: string;

  constructor(
    private readonly httpClient: HttpClient,
    environment: ApiV2Environment
  ) {
    this.baseUrl = API_V2_BASE_URLS[environment];
  }

  /** Registers a unit. Check its current state before retrying an uncertain result. */
  async create(accessToken: string, request: CreateInternalIdRequest): Promise<void> {
    await this.httpClient.request({
      method: 'POST',
      url: `${this.baseUrl}${Routes.InternalIds.root}`,
      headers: { Authorization: `Bearer ${accessToken}` },
      body: createRequestBody(request),
      maxRetries: 0,
      skipAuthRetry: true
    });
  }

  /** Changes the unit's display name for the given identifier. */
  async updateName(
    accessToken: string,
    internalId: string,
    request: UpdateInternalIdRequest
  ): Promise<void> {
    if (!validateInternalId(internalId)) {
      throw new ValidationError('Invalid internal identifier');
    }

    await this.httpClient.request({
      method: 'POST',
      url: `${this.baseUrl}${Routes.InternalIds.byId(internalId)}`,
      headers: { Authorization: `Bearer ${accessToken}` },
      body: createRequestBody(request),
      maxRetries: 0,
      skipAuthRetry: true
    });
  }

  /** Returns one page of internal identifiers, sorted by ID. */
  async query(
    accessToken: string,
    request: QueryInternalIdsRequest = {},
    options: InternalIdPaginationOptions = {}
  ): Promise<QueryInternalIdsResponse> {
    const query = buildQueryString({ pageSize: options.pageSize });
    const headers: Record<string, string> = { Authorization: `Bearer ${accessToken}` };
    if (options.continuationToken) {
      headers['x-continuation-token'] = options.continuationToken;
    }

    const response = await this.httpClient.request<QueryInternalIdsResponse>({
      method: 'POST',
      url: `${this.baseUrl}${Routes.InternalIds.query}${query}`,
      headers,
      body: createRequestBody(request)
    });

    return response.data;
  }
}
