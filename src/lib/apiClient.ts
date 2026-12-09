export interface ApiClientError {
  code: string;
  message: string;
  retryAfterSeconds?: number;
  setupUrl?: string;
  httpStatus?: number;
}

const DEFAULT_TIMEOUT_MS = 90_000;

function statusFallbackMessage(status: number): string {
  switch (status) {
    case 404:
      return "The API endpoint was not found (404). If you are running a local dev server, restart it (Ctrl+C, then `npm run dev`) so the new /api routes are picked up.";
    case 413:
      return "The request was too large for the server (413). Upload a smaller file — for insurance policies, the declarations page alone is enough.";
    case 502:
      return "The server could not complete the AI request (502). Retry in a moment.";
    case 504:
      return "The AI request timed out on the server (504). Retry with a smaller document and check your connection.";
    default:
      if (status >= 500) {
        return `The server returned an error (HTTP ${status}). Retry in a moment.`;
      }
      return `The request failed with HTTP ${status}.`;
  }
}

interface ApiErrorPayloadShape {
  code?: unknown;
  message?: unknown;
  retryAfterSeconds?: unknown;
  setupUrl?: unknown;
}

export async function postJsonApi<T>(
  url: string,
  body: unknown,
  timeoutMs: number = DEFAULT_TIMEOUT_MS
): Promise<{ ok: true; data: T } | { ok: false; error: ApiClientError }> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const raw = await response.text();
    let parsed: unknown = null;
    if (raw) {
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = null;
      }
    }

    if (!response.ok) {
      const payload = parsed as { error?: ApiErrorPayloadShape } | null;
      const apiError = payload?.error;
      if (
        apiError &&
        typeof apiError === "object" &&
        typeof apiError.code === "string"
      ) {
        return {
          ok: false,
          error: {
            code: apiError.code,
            message:
              typeof apiError.message === "string"
                ? apiError.message
                : statusFallbackMessage(response.status),
            retryAfterSeconds:
              typeof apiError.retryAfterSeconds === "number"
                ? apiError.retryAfterSeconds
                : undefined,
            setupUrl:
              typeof apiError.setupUrl === "string"
                ? apiError.setupUrl
                : undefined,
            httpStatus: response.status,
          },
        };
      }
      return {
        ok: false,
        error: {
          code: `HTTP_${response.status}`,
          message: statusFallbackMessage(response.status),
          httpStatus: response.status,
        },
      };
    }

    if (parsed === null || typeof parsed !== "object") {
      return {
        ok: false,
        error: {
          code: "INVALID_RESPONSE",
          message:
            "The server returned a response that was not valid JSON. Retry the scan.",
        },
      };
    }

    return { ok: true, data: parsed as T };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return {
        ok: false,
        error: {
          code: "TIMEOUT",
          message: `The request timed out after ${Math.round(
            timeoutMs / 1000
          )}s. Check your connection and retry; large PDFs may need a retry or a smaller upload.`,
        },
      };
    }
    return {
      ok: false,
      error: {
        code: "NETWORK",
        message:
          "Could not reach the server. Check that the app is running and your connection is up, then retry.",
      },
    };
  } finally {
    window.clearTimeout(timer);
  }
}
