import { NextResponse } from "next/server";
import { FALLBACK_MODEL, GeminiError, PRIMARY_MODEL } from "@/lib/gemini";
import { findInsuranceGaps } from "@/lib/geminiInsurance";
import { type ApiErrorResponseBody } from "@/types/audit";
import { type InsuranceScanRequestPayload } from "@/types/insurance";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_TEXT_CHARS = 120_000;
const MAX_PDF_BYTES = 10 * 1024 * 1024;
const SETUP_URL = "https://aistudio.google.com/apikey";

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

  const pdfBase64 =
    typeof body?.pdfBase64 === "string" && body.pdfBase64.length > 0
      ? body.pdfBase64
      : undefined;
  const text =
    typeof body?.policyText === "string" && body.policyText.trim().length > 0
      ? body.policyText
      : undefined;
  const fileName =
    typeof body?.fileName === "string" && body.fileName.length > 0
      ? body.fileName
      : undefined;

  if (!pdfBase64 && !text) {
    return errorResponse(400, {
      error: {
        code: "INVALID_INPUT",
        message:
          "Provide policy content: either `policyText` (pasted policy) or `pdfBase64` (uploaded PDF). The declarations page is enough.",
      },
    });
  }

  if (pdfBase64) {
    const approxBytes = Math.floor((pdfBase64.length * 3) / 4);
    if (approxBytes > MAX_PDF_BYTES) {
      return errorResponse(413, {
        error: {
          code: "PAYLOAD_TOO_LARGE",
          message: `PDF exceeds the ${MAX_PDF_BYTES / (1024 * 1024)} MB limit. Upload just the declarations page and retry.`,
        },
      });
    }
  }

  if (text && text.length > MAX_TEXT_CHARS) {
    return errorResponse(413, {
      error: {
        code: "PAYLOAD_TOO_LARGE",
        message: `Policy text exceeds the ${MAX_TEXT_CHARS.toLocaleString()} character limit (got ${text.length.toLocaleString()}). The declarations page is enough — trim the full policy form and retry.`,
      },
    });
  }

  if (text && text.trim().length < 120) {
    return errorResponse(400, {
      error: {
        code: "INVALID_INPUT",
        message:
          "The pasted policy text is too short to analyze. Paste at least the declarations page (limits, deductibles, exclusions).",
      },
    });
  }

  const input = pdfBase64
    ? { pdfBase64, fileName }
    : { policyText: text };

  try {
    const report = await findInsuranceGaps(input);
    return NextResponse.json({ report });
  } catch (error) {
    if (error instanceof GeminiError) {
      if (error.code === "MISSING_API_KEY") {
        return errorResponse(500, {
          error: {
            code: "MISSING_API_KEY",
            message:
              "No Gemini API key configured on the server. Create a free key in Google AI Studio, then add GEMINI_API_KEY to .env.local and restart.",
            setupUrl: error.setupUrl ?? SETUP_URL,
          },
        });
      }
      if (error.code === "RATE_LIMITED") {
        return errorResponse(429, {
          error: {
            code: "RATE_LIMITED",
            message: `${PRIMARY_MODEL} and ${FALLBACK_MODEL} both hit free-tier rate limits. Wait for the cooldown and scan again.`,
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
