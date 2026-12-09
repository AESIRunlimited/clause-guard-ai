import { ProviderError } from "@/lib/providerError";

export const GROQ_BASE_URL = "https://api.groq.com/openai/v1";
export const GROQ_KEYS_URL = "https://console.groq.com/keys";

export const GROQ_UPSTREAM_TIMEOUT_MS = 20_000;
export const GROQ_TOTAL_DEADLINE_MS = 28_000;
export const GROQ_MODEL_LIST_CACHE_MS = 10 * 60 * 1000;
export const GROQ_MAX_MODEL_ATTEMPTS = 5;

const GROQ_PREFERRED_FAMILIES = [
  "llama-3.3",
  "gpt-oss",
  "kimi",
  "qwen",
  "llama",
  "deepseek",
  "gemma",
  "mistral",
];

const GROQ_EXCLUDED_PATTERNS = [
  "whisper",
  "tts",
  "guard",
  "playai",
  "distil",
  "embed",
];

const GROQ_FALLBACK_MODEL_IDS = [
  "llama-3.3-70b-versatile",
  "openai/gpt-oss-120b",
  "moonshotai/kimi-k2-instruct",
  "llama-3.1-8b-instant",
  "openai/gpt-oss-20b",
];

interface GroqModelInfo {
  id: string;
  contextWindow: number;
  maxCompletionTokens: number | null;
  supportsResponseFormat: boolean;
}

interface GroqChatChoice {
  message?: { content?: string | null };
}

interface GroqChatResponse {
  choices?: GroqChatChoice[];
  error?: { message?: string; code?: number | string };
}

function getGroqApiKey(): string {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    throw new ProviderError(
      "MISSING_API_KEY",
      "GROQ_API_KEY is not configured on the server. Create a free key at console.groq.com/keys, add it to .env.local, and restart the dev server.",
      500,
      undefined,
      GROQ_KEYS_URL
    );
  }
  return apiKey;
}

function groqFamilyPriority(modelId: string): number {
  const lower = modelId.toLowerCase();
  const index = GROQ_PREFERRED_FAMILIES.findIndex((family) =>
    lower.includes(family)
  );
  return index === -1 ? GROQ_PREFERRED_FAMILIES.length : index;
}

let groqModelCache: { ids: string[]; fetchedAt: number } | null = null;

async function fetchGroqModelIds(apiKey: string): Promise<string[]> {
  if (
    groqModelCache &&
    Date.now() - groqModelCache.fetchedAt < GROQ_MODEL_LIST_CACHE_MS &&
    groqModelCache.ids.length > 0
  ) {
    return groqModelCache.ids;
  }

  const response = await fetch(`${GROQ_BASE_URL}/models`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`Model listing failed with HTTP ${response.status}`);
  }
  const payload = (await response.json()) as {
    data?: {
      id?: string;
      active?: boolean;
      context_window?: number;
      max_completion_tokens?: number | null;
      supported_parameters?: string[];
    }[];
  };

  const now = Date.now();
  const eligible: GroqModelInfo[] = [];
  for (const model of payload.data ?? []) {
    const id = model.id ?? "";
    if (!id) continue;
    if (model.active === false) continue;
    const lower = id.toLowerCase();
    if (GROQ_EXCLUDED_PATTERNS.some((pattern) => lower.includes(pattern))) {
      continue;
    }
    const contextWindow = model.context_window ?? 0;
    if (contextWindow < 32_768) continue;
    const maxCompletionTokens = model.max_completion_tokens ?? null;
    if (maxCompletionTokens !== null && maxCompletionTokens < 4_096) continue;
    eligible.push({
      id,
      contextWindow,
      maxCompletionTokens,
      supportsResponseFormat:
        model.supported_parameters?.includes("response_format") === true,
    });
  }

  eligible.sort((a, b) => {
    if (a.supportsResponseFormat !== b.supportsResponseFormat) {
      return a.supportsResponseFormat ? -1 : 1;
    }
    const familyDiff = groqFamilyPriority(a.id) - groqFamilyPriority(b.id);
    if (familyDiff !== 0) return familyDiff;
    return b.contextWindow - a.contextWindow;
  });

  const ids = eligible.slice(0, GROQ_MAX_MODEL_ATTEMPTS).map((model) => model.id);
  groqModelCache = { ids, fetchedAt: now };
  return ids;
}

async function resolveGroqModelCycle(apiKey: string): Promise<string[]> {
  try {
    const ids = await fetchGroqModelIds(apiKey);
    if (ids.length > 0) return ids;
  } catch {
    groqModelCache = null;
  }
  return GROQ_FALLBACK_MODEL_IDS.slice(0, GROQ_MAX_MODEL_ATTEMPTS);
}

interface GroqAttemptOptions {
  apiKey: string;
  model: string;
  systemInstruction: string;
  userPrompt: string;
  maxTokens: number;
  temperature: number;
  useResponseFormat: boolean;
  timeoutMs: number;
}

async function attemptGroqCompletion(
  options: GroqAttemptOptions
): Promise<string> {
  const body: Record<string, unknown> = {
    model: options.model,
    messages: [
      { role: "system", content: options.systemInstruction },
      { role: "user", content: options.userPrompt },
    ],
    max_tokens: options.maxTokens,
    temperature: options.temperature,
  };
  if (options.useResponseFormat) {
    body.response_format = { type: "json_object" };
  }

  const response = await fetch(`${GROQ_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${options.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(options.timeoutMs),
  });

  const raw = await response.text();
  let parsed: GroqChatResponse | null = null;
  try {
    parsed = JSON.parse(raw) as GroqChatResponse;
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
      throw new ProviderError(
        "RATE_LIMITED",
        `Groq model ${options.model} is rate limited or unavailable (HTTP ${status}): ${detail}`,
        status,
        retryAfterSeconds
      );
    }
    throw new ProviderError(
      "UPSTREAM_ERROR",
      `Groq model ${options.model} rejected the request (HTTP ${status}): ${detail}`,
      status
    );
  }

  const content = parsed?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || content.trim().length === 0) {
    throw new ProviderError(
      "INVALID_RESPONSE",
      `Groq model ${options.model} returned an empty response. Retrying with another model.`,
      502
    );
  }
  return content;
}

function looksLikeGroqFormatError(error: unknown): boolean {
  if (!(error instanceof ProviderError)) return false;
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

function isModelGoneError(error: unknown): boolean {
  return (
    error instanceof ProviderError &&
    error.code === "UPSTREAM_ERROR" &&
    (error.httpStatus === 404 || error.httpStatus === 410)
  );
}

export interface GroqChatJsonOptions {
  systemInstruction: string;
  userPrompt: string;
  temperature?: number;
  deadlineMs?: number;
}

export async function groqChatCompletionJson(options: GroqChatJsonOptions): Promise<{
  text: string;
  modelUsed: string;
}> {
  const apiKey = getGroqApiKey();
  const startedAt = Date.now();
  const totalDeadlineMs = options.deadlineMs ?? GROQ_TOTAL_DEADLINE_MS;
  const modelIds = await resolveGroqModelCycle(apiKey);

  let sawRateLimit = false;
  let sawTimeout = false;
  let worstRetryAfter = 60;
  let lastError: ProviderError | null = null;

  for (const model of modelIds) {
    const remainingMs = totalDeadlineMs - (Date.now() - startedAt);
    if (remainingMs < 5_000) break;
    const timeoutMs = Math.min(remainingMs, GROQ_UPSTREAM_TIMEOUT_MS);

    let useResponseFormat = true;
    for (let formatAttempt = 0; formatAttempt < 2; formatAttempt++) {
      try {
        const text = await attemptGroqCompletion({
          apiKey,
          model,
          systemInstruction: options.systemInstruction,
          userPrompt: options.userPrompt,
          maxTokens: 8192,
          temperature: options.temperature ?? 0.2,
          useResponseFormat,
          timeoutMs,
        });
        return { text, modelUsed: model };
      } catch (error) {
        if (error instanceof ProviderError) {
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
          if (useResponseFormat && looksLikeGroqFormatError(error)) {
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
          sawTimeout = true;
          lastError = new ProviderError(
            "UPSTREAM_ERROR",
            `Groq model ${model} timed out after ${Math.round(timeoutMs / 1000)}s.`,
            504,
            30
          );
          break;
        }
        lastError = new ProviderError(
          "UPSTREAM_ERROR",
          `Groq model ${model} request failed: ${
            error instanceof Error ? error.message : "unknown error"
          }`,
          502
        );
        break;
      }
    }
  }

  if (sawRateLimit) {
    throw new ProviderError(
      "RATE_LIMITED",
      "Every Groq model in the pool is rate limited right now.",
      429,
      worstRetryAfter,
      GROQ_KEYS_URL
    );
  }

  if (sawTimeout) {
    throw new ProviderError(
      "UPSTREAM_ERROR",
      "The Groq models kept timing out under load.",
      504,
      30,
      GROQ_KEYS_URL
    );
  }

  throw (
    lastError ??
    new ProviderError(
      "UPSTREAM_ERROR",
      "No Groq models were available to complete the request.",
      502,
      30,
      GROQ_KEYS_URL
    )
  );
}
