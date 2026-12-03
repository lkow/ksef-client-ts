export interface CreateInternalIdRequest {
  /** The current context's NIP followed by a hyphen and five digits. */
  id: string;
  /** Unit name, 1–256 characters. */
  name: string;
}

export interface UpdateInternalIdRequest {
  /** New unit name, 1–256 characters. */
  name: string;
}

export interface QueryInternalIdsRequest {
  id?: string | null;
  name?: string | null;
}

export interface InternalIdPaginationOptions {
  /** 10–100. The API default is 10. */
  pageSize?: number;
  /** Pass the previous response's nonempty continuationToken unchanged. */
  continuationToken?: string;
}

export interface InternalId {
  id: string;
  name: string;
  /** ISO 8601 date-time. */
  dateCreated: string;
}

export interface QueryInternalIdsResponse {
  internalIds: InternalId[];
  /** An empty string marks the last page. */
  continuationToken: string;
}
