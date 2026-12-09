import {
  GROQ_KEYS_URL,
  groqChatCompletionJson,
} from "@/lib/groq";
import {
  OPENROUTER_KEYS_URL,
  openRouterChatCompletionJson,
} from "@/lib/openrouter";
import { ProviderError } from "@/lib/providerError";

export { ProviderError } from "@/lib/providerError";
export { GROQ_KEYS_URL, OPENROUTER_KEYS_URL };

export interface ChatJsonOptions {
  systemInstruction: string;
  userPrompt: string;
  temperature?: number;
}

export async function chatCompletionJson(
  options: ChatJsonOptions
): Promise<{ text: string; modelUsed: string; provider: "groq" | "openrouter" }> {
  const groqKey = process.env.GROQ_API_KEY?.trim();
  const openrouterKey = process.env.OPENROUTER_API_KEY?.trim();

  if (!groqKey && !openrouterKey) {
    throw new ProviderError(
      "MISSING_API_KEY",
      "No AI provider key configured on the server. Add GROQ_API_KEY (free key at console.groq.com/keys) \u2014 optionally also OPENROUTER_API_KEY (free key at openrouter.ai/keys) as a fallback \u2014 to .env.local and restart.",
      500,
      undefined,
      GROQ_KEYS_URL
    );
  }

  const startedAt = Date.now();
  const wallBudgetMs = 55_000;
  let groqError: ProviderError | null = null;

  if (groqKey) {
    try {
      const result = await groqChatCompletionJson({
        systemInstruction: options.systemInstruction,
        userPrompt: options.userPrompt,
        temperature: options.temperature,
        deadlineMs: Math.min(28_000, wallBudgetMs - (Date.now() - startedAt)),
      });
      return { ...result, provider: "groq" };
    } catch (error) {
      if (error instanceof ProviderError && error.code === "INVALID_RESPONSE") {
        groqError = error;
      } else if (error instanceof ProviderError) {
        groqError = error;
      } else {
        groqError = new ProviderError(
          "UPSTREAM_ERROR",
          error instanceof Error ? error.message : "Unknown Groq error.",
          502
        );
      }
    }
  }

  if (openrouterKey) {
    const remainingMs = wallBudgetMs - (Date.now() - startedAt);
    if (remainingMs > 5_000) {
      try {
        const result = await openRouterChatCompletionJson({
          systemInstruction: options.systemInstruction,
          userPrompt: options.userPrompt,
          temperature: options.temperature,
          deadlineMs: remainingMs,
        });
        return { ...result, provider: "openrouter" };
      } catch (error) {
        const openrouterError =
          error instanceof ProviderError
            ? error
            : new ProviderError(
                "UPSTREAM_ERROR",
                error instanceof Error ? error.message : "Unknown OpenRouter error.",
                502
              );
        throw combineErrors(groqError, openrouterError);
      }
    }
  }

  throw (
    groqError ??
    new ProviderError(
      "UPSTREAM_ERROR",
      "No AI provider was available to complete the request. Please retry.",
      502,
      30,
      GROQ_KEYS_URL
    )
  );
}

function combineErrors(
  groqError: ProviderError | null,
  openrouterError: ProviderError
): ProviderError {
  if (!groqError) return openrouterError;

  if (
    groqError.code === "RATE_LIMITED" &&
    openrouterError.code === "RATE_LIMITED"
  ) {
    return new ProviderError(
      "RATE_LIMITED",
      "Every Groq and OpenRouter model is rate limited right now. Wait for the cooldown and scan again.",
      429,
      Math.max(
        groqError.retryAfterSeconds ?? 60,
        openrouterError.retryAfterSeconds ?? 60
      ),
      GROQ_KEYS_URL
    );
  }

  if (
    groqError.code === "UPSTREAM_ERROR" &&
    groqError.httpStatus === 504 &&
    openrouterError.code === "UPSTREAM_ERROR" &&
    openrouterError.httpStatus === 504
  ) {
    return new ProviderError(
      "UPSTREAM_ERROR",
      "The AI models kept timing out under load on both Groq and OpenRouter. Tap scan again \u2014 a different model pool is usually picked on retry.",
      504,
      30,
      GROQ_KEYS_URL
    );
  }

  return groqError.code === "MISSING_API_KEY" ? openrouterError : groqError;
}
