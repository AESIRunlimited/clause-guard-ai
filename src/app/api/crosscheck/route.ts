import { NextResponse } from "next/server";
import { GROQ_KEYS_URL, ProviderError } from "@/lib/aiProvider";
import { crosscheckContractAgainstPolicy } from "@/lib/crosscheckAudit";
import type { ApiErrorResponseBody } from "@/types/audit";
import type { CrosscheckRequestPayload } from "@/types/crosscheck";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_TEXT_CHARS = 120_000;
const MIN_TEXT_CHARS = 120;

function errorResponse(
  status: number,
  body: ApiErrorResponseBody
): NextResponse<ApiErrorResponseBody> {
  return NextResponse.json(body, { status });
}

export async function POST(request: Request): Promise<NextResponse> {
  let body: CrosscheckRequestPayload;
  try {
    body = (await request.json()) as CrosscheckRequestPayload;
  } catch {
    return errorResponse(400, {
      error: {
        code: "INVALID_INPUT",
        message: "Request body must be valid JSON.",
      },
    });
  }

  const contractText =
    typeof body?.contractText === "string" && body.contractText.trim().length > 0
      ? body.contractText
      : undefined;
  const policyText =
    typeof body?.policyText === "string" && body.policyText.trim().length > 0
      ? body.policyText
      : undefined;
  const contractFileName =
    typeof body?.contractFileName === "string" && body.contractFileName.length > 0
      ? body.contractFileName
      : undefined;
  const policyFileName =
    typeof body?.policyFileName === "string" && body.policyFileName.length > 0
      ? body.policyFileName
      : undefined;

  if (!contractText || !policyText) {
    return errorResponse(400, {
      error: {
        code: "INVALID_INPUT",
        message:
          "Provide both `contractText` (containing the insurance requirements) and `policyText` (declarations page is enough).",
      },
    });
  }

  if (contractText.length < MIN_TEXT_CHARS || policyText.length < MIN_TEXT_CHARS) {
    return errorResponse(400, {
      error: {
        code: "INVALID_INPUT",
        message: `Both documents need at least ${MIN_TEXT_CHARS} characters of real content to crosscheck (contract: ${contractText.length}, policy: ${policyText.length}).`,
      },
    });
  }

  if (contractText.length > MAX_TEXT_CHARS || policyText.length > MAX_TEXT_CHARS) {
    return errorResponse(413, {
      error: {
        code: "PAYLOAD_TOO_LARGE",
        message: `Each document is limited to ${MAX_TEXT_CHARS.toLocaleString()} characters.`,
      },
    });
  }

  try {
    const report = await crosscheckContractAgainstPolicy({
      contractText,
      policyText,
      contractFileName,
      policyFileName,
    });
    return NextResponse.json({ report });
  } catch (error) {
    if (error instanceof ProviderError) {
      if (error.code === "MISSING_API_KEY") {
        return errorResponse(500, {
          error: {
            code: "MISSING_API_KEY",
            message:
              "No AI provider key configured on the server. Add GROQ_API_KEY (free key at console.groq.com/keys) \u2014 optionally OPENROUTER_API_KEY (openrouter.ai/keys) as fallback \u2014 to .env.local and restart.",
            setupUrl: error.setupUrl ?? GROQ_KEYS_URL,
          },
        });
      }
      if (error.code === "RATE_LIMITED") {
        return errorResponse(429, {
          error: {
            code: "RATE_LIMITED",
            message:
              "Every Groq and OpenRouter model is rate limited right now. Wait for the cooldown and scan again.",
            retryAfterSeconds: error.retryAfterSeconds ?? 60,
          },
        });
      }
      if (error.code === "INVALID_RESPONSE") {
        return errorResponse(502, {
          error: { code: "INVALID_RESPONSE", message: error.message },
        });
      }
      return errorResponse(
        error.httpStatus === 504 ? 504 : 502,
        {
          error: {
            code: "UPSTREAM_ERROR",
            message: error.message,
            retryAfterSeconds: error.httpStatus === 504 ? 30 : undefined,
          },
        }
      );
    }
    return errorResponse(500, {
      error: {
        code: "UPSTREAM_ERROR",
        message:
          error instanceof Error
            ? error.message
            : "Unexpected server error during crosscheck.",
      },
    });
  }
}
