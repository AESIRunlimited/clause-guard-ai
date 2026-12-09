import { NextResponse } from "next/server";
import { GROQ_KEYS_URL, ProviderError } from "@/lib/aiProvider";
import { findInsuranceGaps } from "@/lib/insuranceAudit";
import { type ApiErrorResponseBody } from "@/types/audit";
import { type InsuranceScanRequestPayload } from "@/types/insurance";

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
  let body: InsuranceScanRequestPayload;
  try {
    body = (await request.json()) as InsuranceScanRequestPayload;
  } catch {
    return errorResponse(400, {
      error: {
        code: "INVALID_INPUT",
        message: "Request body must be valid JSON.",
      },
    });
  }

  const text =
    typeof body?.policyText === "string" && body.policyText.trim().length > 0
      ? body.policyText
      : undefined;
  const fileName =
    typeof body?.fileName === "string" && body.fileName.length > 0
      ? body.fileName
      : undefined;

  if (typeof body?.pdfBase64 === "string" && body.pdfBase64.length > 0) {
    return errorResponse(400, {
      error: {
        code: "INVALID_INPUT",
        message:
          "PDFs are processed in the browser (text extraction via pdf.js). Send the extracted text as `policyText` instead of `pdfBase64`.",
      },
    });
  }

  if (!text) {
    return errorResponse(400, {
      error: {
        code: "INVALID_INPUT",
        message:
          "Provide policy content as `policyText` — the declarations page is enough.",
      },
    });
  }

  if (text.length > MAX_TEXT_CHARS) {
    return errorResponse(413, {
      error: {
        code: "PAYLOAD_TOO_LARGE",
        message: `Policy text exceeds the ${MAX_TEXT_CHARS.toLocaleString()} character limit (got ${text.length.toLocaleString()}). The declarations page is enough — trim the full policy form and retry.`,
      },
    });
  }

  if (text.trim().length < MIN_TEXT_CHARS) {
    return errorResponse(400, {
      error: {
        code: "INVALID_INPUT",
        message:
          "The pasted policy text is too short to analyze. Paste at least the declarations page (limits, deductibles, exclusions).",
      },
    });
  }

  try {
    const report = await findInsuranceGaps({ policyText: text, fileName });
    return NextResponse.json({ report });
  } catch (error) {
    if (error instanceof ProviderError) {
      if (error.code === "MISSING_API_KEY") {
        return errorResponse(500, {
          error: {
            code: "MISSING_API_KEY",
            message:
              "No AI provider key configured on the server. Add GROQ_API_KEY (free key at console.groq.com/keys) — optionally OPENROUTER_API_KEY (openrouter.ai/keys) as fallback — to .env.local and restart.",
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
            : "Unexpected server error during the insurance gap scan.",
      },
    });
  }
}
