export type ProviderErrorCode =
  | "MISSING_API_KEY"
  | "RATE_LIMITED"
  | "UPSTREAM_ERROR"
  | "INVALID_RESPONSE";

export class ProviderError extends Error {
  readonly code: ProviderErrorCode;
  readonly httpStatus: number;
  readonly retryAfterSeconds?: number;
  readonly setupUrl?: string;

  constructor(
    code: ProviderErrorCode,
    message: string,
    httpStatus: number,
    retryAfterSeconds?: number,
    setupUrl?: string
  ) {
    super(message);
    this.name = "ProviderError";
    this.code = code;
    this.httpStatus = httpStatus;
    this.retryAfterSeconds = retryAfterSeconds;
    this.setupUrl = setupUrl;
  }
}
