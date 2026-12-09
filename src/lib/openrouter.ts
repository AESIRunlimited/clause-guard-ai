export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
export const OPENROUTER_KEYS_URL = "https://openrouter.ai/keys";

export const MAX_OUTPUT_TOKENS = 8192;
export const UPSTREAM_TIMEOUT_MS = 25_000;
export const TOTAL_DEADLINE_MS = 55_000;
export const MODEL_LIST_CACHE_MS = 10 * 60 * 1000;
export const MAX_MODEL_ATTEMPTS = 10;

const PREFERRED_FAMILIES = [
  "deepseek",
  "qwen",
  "llama",
  "mistral",
  "gemini",
  "glm",
  "kimi",
  "gpt",
  "phi",
  "solar",
  "muse",
  "flint",
];

interface OpenRouterModelInfo {
  id: string;
  contextLength: number;
  maxCompletionTokens: number | null;
  supportsResponseFormat: boolean;
  mandatoryReasoning: boolean;
}

interface OpenRouterChatChoice {
  message?: { content?: string | null };
}

interface OpenRouterChatResponse {
  choices?: OpenRouterChatChoice[];
  error?: { message?: string; code?: number | string };
}

export type OpenRouterErrorCode =
  | "MISSING_API_KEY"
  | "RATE_LIMITED"
  | "UPSTREAM_ERROR"
  | "INVALID_RESPONSE";

export class OpenRouterError extends Error {
  readonly code: OpenRouterErrorCode;
  readonly httpStatus: number;
  readonly retryAfterSeconds?: number;
  readonly setupUrl?: string;

  constructor(
    code: OpenRouterErrorCode,
    message: string,
    httpStatus: number,
    retryAfterSeconds?: number,
    setupUrl?: string
  ) {
    super(message);
    this.name = "OpenRouterError";
    this.code = code;
    this.httpStatus = httpStatus;
    this.retryAfterSeconds = retryAfterSeconds;
    this.setupUrl = setupUrl;
  }
}

function getApiKey(): string {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    throw new OpenRouterError(
      "MISSING_API_KEY",
      "OPENROUTER_API_KEY is not configured on the server. Create a free key at openrouter.ai/keys, add it to .env.local, and restart the dev server.",
      500,
      undefined,
      OPENROUTER_KEYS_URL
    );
  }
  return apiKey;
}

function familyPriority(modelId: string): number {
  const index = PREFERRED_FAMILIES.findIndex((family) =>
    modelId.toLowerCase().includes(family)
  );
  return index === -1 ? PREFERRED_FAMILIES.length : index;
}

const FALLBACK_MODEL_IDS = [
  "deepseek/deepseek-chat-v3-0324:free",
  "meta-llama/llama-3.3-70b-instruct:free",
  "qwen/qwen-2.5-72b-instruct:free",
  "mistralai/mistral-small-3.1-24b-instruct:free",
  "meta/muse-ember-1.1:free",
  "recursive/flint-v1.1:free",
];

let modelCache: { ids: string[]; fetchedAt: number } | null = null;

async function fetchFreeModelIds(apiKey: string): Promise<string[]> {
  if (
    modelCache &&
    Date.now() - modelCache.fetchedAt < MODEL_LIST_CACHE_MS &&
    modelCache.ids.length > 0
  ) {
    return modelCache.ids;
  }

  const response = await fetch(`${OPENROUTER_BASE_URL}/models`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`Model listing failed with HTTP ${response.status}`);
  }
  const payload = (await response.json()) as {
    data?: {
      id?: string;
      context_length?: number;
      architecture?: { output_modalities?: string[] };
      pricing?: { prompt?: string; completion?: string };
      top_provider?: { max_completion_tokens?: number | null };
      supported_parameters?: string[];
      reasoning?: { mandatory?: boolean };
    }[];
  };

  const now = Date.now();
  const eligible: OpenRouterModelInfo[] = [];
  for (const model of payload.data ?? []) {
    const id = model.id ?? "";
    if (!id.endsWith(":free")) continue;
    if (model.pricing?.prompt !== "0" || model.pricing?.completion !== "0") {
      continue;
    }
    const output = model.architecture?.output_modalities ?? [];
    if (output.length > 0 && !(output.length === 1 && output[0] === "text")) {
      continue;
    }
    const contextLength = model.context_length ?? 0;
    if (contextLength < 32_768) continue;
    const maxCompletionTokens = model.top_provider?.max_completion_tokens ?? null;
    if (maxCompletionTokens !== null && maxCompletionTokens < 4_096) continue;
    eligible.push({
      id,
      contextLength,
      maxCompletionTokens,
      supportsResponseFormat:
        model.supported_parameters?.includes("response_format") === true,
      mandatoryReasoning: model.reasoning?.mandatory === true,
    });
  }

  eligible.sort((a, b) => {
    if (a.mandatoryReasoning !== b.mandatoryReasoning) {
      return a.mandatoryReasoning ? 1 : -1;
    }
    if (a.supportsResponseFormat !== b.supportsResponseFormat) {
      return a.supportsResponseFormat ? -1 : 1;
    }
    const familyDiff = familyPriority(a.id) - familyPriority(b.id);
    if (familyDiff !== 0) return familyDiff;
    return b.contextLength - a.contextLength;
  });

  const ids = eligible.slice(0, MAX_MODEL_ATTEMPTS).map((model) => model.id);
  modelCache = { ids, fetchedAt: now };
  return ids;
}

async function resolveModelCycle(apiKey: string): Promise<string[]> {
  try {
    const ids = await fetchFreeModelIds(apiKey);
    if (ids.length > 0) return ids;
  } catch {
    modelCache = null;
  }
  return FALLBACK_MODEL_IDS.slice(0, MAX_MODEL_ATTEMPTS);
}

interface ChatAttemptOptions {
  apiKey: string;
  model: string;
  systemInstruction: string;
  userPrompt: string;
  maxTokens: number;
  temperature: number;
  useResponseFormat: boolean;
  timeoutMs: number;
}

async function attemptChatCompletion(
  options: ChatAttemptOptions
): Promise<string> {
  const body: Record<string, unknown> = {
    model: options.model,
    messages: [
      { role: "system", content: options.systemInstruction },
      { role: "user", content: options.userPrompt },
    ],
    max_tokens: options.maxTokens,
    temperature: options.temperature,
    reasoning: { effort: "low" },
  };
  if (options.useResponseFormat) {
    body.response_format = { type: "json_object" };
  }

  const response = await fetch(`${OPENROUTER_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${options.apiKey}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "https://clauseguard.ai",
      "X-Title": "ClauseGuard AI",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(options.timeoutMs),
  });

  const raw = await response.text();
  let parsed: OpenRouterChatResponse | null = null;
  try {
    parsed = JSON.parse(raw) as OpenRouterChatResponse;
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    const detail = parsed?.error?.message ?? raw.slice(0, 300);
    const status = response.status;
    if (status === 429 || status === 502 || status === 503) {
      const retryAfterHeader = response.headers.get("retry-after");
      const retryAfterSeconds = retryAfterHeader
        ? Math.max(1, Math.ceil(Number(retryAfterHeader)) || 60)
        : 60;
      throw new OpenRouterError(
        "RATE_LIMITED",
        `OpenRouter model ${options.model} is rate limited or unavailable (HTTP ${status}): ${detail}`,
        status,
        retryAfterSeconds
      );
    }
    throw new OpenRouterError(
      "UPSTREAM_ERROR",
      `OpenRouter model ${options.model} rejected the request (HTTP ${status}): ${detail}`,
      status
    );
  }

  const content = parsed?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || content.trim().length === 0) {
    throw new OpenRouterError(
      "INVALID_RESPONSE",
      `OpenRouter model ${options.model} returned an empty response (it may have spent its whole token budget on hidden reasoning). Retrying with another model.`,
      502
    );
  }
  return content;
}

function looksLikeFormatError(error: unknown): boolean {
  if (!(error instanceof OpenRouterError)) return false;
  return (
    error.code === "UPSTREAM_ERROR" &&
    (error.httpStatus === 400 ||
      error.httpStatus === 404 ||
      error.httpStatus === 422) &&
    /response_format|json_object|json mode|not support|unsupported/i.test(
      error.message
    )
  );
}

export interface ChatJsonOptions {
  systemInstruction: string;
  userPrompt: string;
  temperature?: number;
}

export async function chatCompletionJson(options: ChatJsonOptions): Promise<{
  text: string;
  modelUsed: string;
  rateLimited: boolean;
  retryAfterSeconds?: number;
}> {
  const apiKey = getApiKey();
  const startedAt = Date.now();
  const modelIds = await resolveModelCycle(apiKey);

  let sawRateLimit = false;
  let sawTimeout = false;
  let worstRetryAfter = 60;
  let lastError: OpenRouterError | null = null;

  for (const model of modelIds) {
    const remainingMs = TOTAL_DEADLINE_MS - (Date.now() - startedAt);
    if (remainingMs < 5_000) break;
    const timeoutMs = Math.min(remainingMs, UPSTREAM_TIMEOUT_MS);

    let useResponseFormat = true;
    for (let formatAttempt = 0; formatAttempt < 2; formatAttempt++) {
      try {
        const text = await attemptChatCompletion({
          apiKey,
          model,
          systemInstruction: options.systemInstruction,
          userPrompt: options.userPrompt,
          maxTokens: MAX_OUTPUT_TOKENS,
          temperature: options.temperature ?? 0.2,
          useResponseFormat,
          timeoutMs,
        });
        return { text, modelUsed: model, rateLimited: false };
      } catch (error) {
        if (error instanceof OpenRouterError) {
          if (error.code === "RATE_LIMITED") {
            sawRateLimit = true;
            worstRetryAfter = Math.max(
              worstRetryAfter,
              error.retryAfterSeconds ?? 60
            );
            lastError = error;
            break;
          }
          if (error.code === "INVALID_RESPONSE") {
            lastError = error;
            break;
          }
          if (useResponseFormat && looksLikeFormatError(error)) {
            useResponseFormat = false;
            continue;
          }
          lastError = error;
          break;
        }
        if (
          error instanceof Error &&
          (error.name === "TimeoutError" || error.name === "AbortError")
        ) {
          lastError = new OpenRouterError(
            "UPSTREAM_ERROR",
            `OpenRouter model ${model} timed out after ${Math.round(timeoutMs / 1000)}s.`,
            504,
            30
          );
          sawTimeout = true;
          break;
        }
        lastError = new OpenRouterError(
          "UPSTREAM_ERROR",
          `OpenRouter model ${model} request failed: ${
            error instanceof Error ? error.message : "unknown error"
          }`,
          502
        );
        break;
      }
    }
  }

  if (sawRateLimit) {
    throw new OpenRouterError(
      "RATE_LIMITED",
      "Every OpenRouter model in the pool is rate limited right now. Wait for the cooldown and scan again — the pool refreshes continuously.",
      429,
      worstRetryAfter,
      OPENROUTER_KEYS_URL
    );
  }

  if (sawTimeout) {
    throw new OpenRouterError(
      "UPSTREAM_ERROR",
      "The OpenRouter models kept timing out under load. Tap scan again — a different model pool is usually picked on retry.",
      504,
      30,
      OPENROUTER_KEYS_URL
    );
  }

  throw (
    lastError ??
    new OpenRouterError(
      "UPSTREAM_ERROR",
      "No OpenRouter models were available to complete the request. Please retry.",
      502,
      30,
      OPENROUTER_KEYS_URL
    )
  );
}
