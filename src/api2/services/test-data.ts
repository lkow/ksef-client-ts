import type { HttpClient } from '@/utils/http.js';
import { createRequestBody } from '@/utils/http.js';
import {
  API_V2_BASE_URLS,
  type ApiV2Environment,
  type TokenReferenceNumber
} from '../types/common.js';
import { Routes } from '../routes.js';
import type {
  TestDataPermissionsGrantRequest,
  TestDataPermissionsRevokeRequest,
  AttachmentPermissionGrantRequest,
  AttachmentPermissionRevokeRequest,
  SubjectCreateRequest,
  SubjectRemoveRequest,
  PersonCreateRequest,
  PersonRemoveRequest,
  SetSessionLimitsRequest,
  SetSubjectLimitsRequest,
  SetRateLimitsRequest
} from '../types/test-data.js';

/**
 * Thin wrapper for `/api/v2/testdata/**` endpoints described in
 * https://github.com/CIRFMF/ksef-docs/blob/main/dane-testowe-scenariusze.md .
 * Calls to these endpoints are allowed only on TE.
 */
export class TestDataService {
  private readonly baseUrl: string;
  private readonly isTestEnvironment: boolean;

  constructor(
    private readonly httpClient: HttpClient,
    environment: ApiV2Environment
  ) {
    this.baseUrl = API_V2_BASE_URLS[environment];
    this.isTestEnvironment = environment === 'test';
  }

  private ensureTestEnvironment(): void {
    if (!this.isTestEnvironment) {
      throw new Error('Test data APIs are available only on the TE environment.');
    }
  }

  async grantPermissions(request: TestDataPermissionsGrantRequest): Promise<void> {
    this.ensureTestEnvironment();
    await this.httpClient.request({
      method: 'POST',
      url: `${this.baseUrl}${Routes.TestData.grantPermissions}`,
      body: createRequestBody(request)
    });
  }

  async revokePermissions(request: TestDataPermissionsRevokeRequest): Promise<void> {
    this.ensureTestEnvironment();
    await this.httpClient.request({
      method: 'POST',
      url: `${this.baseUrl}${Routes.TestData.revokePermissions}`,
      body: createRequestBody(request)
    });
  }

  async enableAttachments(request: AttachmentPermissionGrantRequest): Promise<void> {
    this.ensureTestEnvironment();
    await this.httpClient.request({
      method: 'POST',
      url: `${this.baseUrl}${Routes.TestData.enableAttachments}`,
      body: createRequestBody(request)
    });
  }

  async disableAttachments(request: AttachmentPermissionRevokeRequest): Promise<void> {
    this.ensureTestEnvironment();
    await this.httpClient.request({
      method: 'POST',
      url: `${this.baseUrl}${Routes.TestData.disableAttachments}`,
      body: createRequestBody(request)
    });
  }

  async createSubject(request: SubjectCreateRequest): Promise<void> {
    this.ensureTestEnvironment();
    await this.httpClient.request({
      method: 'POST',
      url: `${this.baseUrl}${Routes.TestData.createSubject}`,
      body: createRequestBody(request)
    });
  }

  async removeSubject(request: SubjectRemoveRequest): Promise<void> {
    this.ensureTestEnvironment();
    await this.httpClient.request({
      method: 'POST',
      url: `${this.baseUrl}${Routes.TestData.removeSubject}`,
      body: createRequestBody(request)
    });
  }

  async createPerson(request: PersonCreateRequest): Promise<void> {
    this.ensureTestEnvironment();
    await this.httpClient.request({
      method: 'POST',
      url: `${this.baseUrl}${Routes.TestData.createPerson}`,
      body: createRequestBody(request)
    });
  }

  async removePerson(request: PersonRemoveRequest): Promise<void> {
    this.ensureTestEnvironment();
    await this.httpClient.request({
      method: 'POST',
      url: `${this.baseUrl}${Routes.TestData.removePerson}`,
      body: createRequestBody(request)
    });
  }

  async setSessionLimits(accessToken: string, request: SetSessionLimitsRequest): Promise<void> {
    this.ensureTestEnvironment();
    await this.httpClient.request({
      method: 'POST',
      url: `${this.baseUrl}${Routes.TestData.sessionLimits}`,
      headers: {
        'Authorization': `Bearer ${accessToken}`
      },
      body: createRequestBody(request)
    });
  }

  async resetSessionLimits(accessToken: string): Promise<void> {
    this.ensureTestEnvironment();
    await this.httpClient.request({
      method: 'DELETE',
      url: `${this.baseUrl}${Routes.TestData.sessionLimits}`,
      headers: {
        'Authorization': `Bearer ${accessToken}`
      }
    });
  }

  async setSubjectLimits(accessToken: string, request: SetSubjectLimitsRequest): Promise<void> {
    this.ensureTestEnvironment();
    await this.httpClient.request({
      method: 'POST',
      url: `${this.baseUrl}${Routes.TestData.subjectLimits}`,
      headers: {
        'Authorization': `Bearer ${accessToken}`
      },
      body: createRequestBody(request)
    });
  }

  async resetSubjectLimits(accessToken: string): Promise<void> {
    this.ensureTestEnvironment();
    await this.httpClient.request({
      method: 'DELETE',
      url: `${this.baseUrl}${Routes.TestData.subjectLimits}`,
      headers: {
        'Authorization': `Bearer ${accessToken}`
      }
    });
  }

  async setRateLimits(accessToken: string, request: SetRateLimitsRequest): Promise<void> {
    this.ensureTestEnvironment();
    await this.httpClient.request({
      method: 'POST',
      url: `${this.baseUrl}${Routes.TestData.rateLimits}`,
      headers: {
        'Authorization': `Bearer ${accessToken}`
      },
      body: createRequestBody(request)
    });
  }

  async resetRateLimits(accessToken: string): Promise<void> {
    this.ensureTestEnvironment();
    await this.httpClient.request({
      method: 'DELETE',
      url: `${this.baseUrl}${Routes.TestData.rateLimits}`,
      headers: {
        'Authorization': `Bearer ${accessToken}`
      }
    });
  }

  /** Simulates the transition from AwaitingApproval to ApprovalExpired on TE. */
  async expireTokenApproval(accessToken: string, referenceNumber: TokenReferenceNumber): Promise<void> {
    this.ensureTestEnvironment();
    await this.httpClient.request({
      method: 'POST',
      url: `${this.baseUrl}${Routes.TestData.expireTokenApproval(referenceNumber)}`,
      headers: {
        'Authorization': `Bearer ${accessToken}`
      },
      maxRetries: 0,
      skipAuthRetry: true
    });
  }

  async setProductionRateLimits(accessToken: string): Promise<void> {
    this.ensureTestEnvironment();
    await this.httpClient.request({
      method: 'POST',
      url: `${this.baseUrl}${Routes.TestData.productionRateLimits}`,
      headers: {
        'Authorization': `Bearer ${accessToken}`
      }
    });
  }
}
