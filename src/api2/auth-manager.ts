export interface AuthManager {
  getAccessToken(): string | undefined;
  setAccessToken(token: string | undefined): void;
  getRefreshToken(): string | undefined;
  setRefreshToken(token: string | undefined): void;
  /** Stable across automatic refreshes. Replace it when credentials are explicitly changed. */
  getSessionId?(): symbol;
  onUnauthorized(): Promise<string | null>;
}

export class DefaultAuthManager implements AuthManager {
  private accessToken: string | undefined;
  private refreshToken: string | undefined;
  private readonly refreshFn: () => Promise<string | null>;
  private refreshPromise: Promise<string | null> | null = null;
  private sessionId = Symbol();

  constructor(
    refreshFn: () => Promise<string | null>,
    initialAccessToken?: string,
    initialRefreshToken?: string
  ) {
    this.refreshFn = refreshFn;
    this.accessToken = initialAccessToken;
    this.refreshToken = initialRefreshToken;
  }

  getAccessToken(): string | undefined {
    return this.accessToken;
  }

  setAccessToken(token: string | undefined): void {
    if (this.accessToken !== token) this.invalidateSession();
    this.accessToken = token;
  }

  getRefreshToken(): string | undefined {
    return this.refreshToken;
  }

  setRefreshToken(token: string | undefined): void {
    if (this.refreshToken !== token) this.invalidateSession();
    this.refreshToken = token;
  }

  getSessionId(): symbol {
    return this.sessionId;
  }

  private invalidateSession(): void {
    this.sessionId = Symbol();
    this.refreshPromise = null;
  }

  async onUnauthorized(): Promise<string | null> {
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    const refresh = this.refreshFn()
      .then((newToken) => {
        if (this.refreshPromise !== refresh) return null;
        this.accessToken = newToken ?? undefined;
        return newToken;
      })
      .finally(() => {
        if (this.refreshPromise === refresh) this.refreshPromise = null;
      });

    this.refreshPromise = refresh;
    return refresh;
  }
}
