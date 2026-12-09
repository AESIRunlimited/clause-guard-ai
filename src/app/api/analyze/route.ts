import { NextResponse } from "next/server";
import {
  GeminiError,
  analyzeContract,
  PRIMARY_MODEL,
  FALLBACK_MODEL,
} from "@/lib/gemini";
import {
  CONTRACT_PRESETS,
  SIGNER_ROLES,
  type AnalyzeRequestPayload,
  type ApiErrorResponseBody,
  type ContractPreset,
  type SignerRole,
} from "@/types/audit";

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
  let body: AnalyzeRequestPayload;
  try {
    body = (await request.json()) as AnalyzeRequestPayload;
  } catch {
    return errorResponse(400, {
      error: {
        code: "INVALID_INPUT",
        message: "Request body must be valid JSON.",
      },
    });
  }

  const preset = body?.preset;
  if (typeof preset !== "string" || !CONTRACT_PRESETS.includes(preset)) {
    return errorResponse(400, {
      error: {
        code: "INVALID_INPUT",
        message: `preset must be one of: ${CONTRACT_PRESETS.join(", ")}.`,
      },
    });
  }

  const signerRole =
    body?.signerRole === undefined ? "vendor_consultant" : body.signerRole;
  if (typeof signerRole !== "string" || !SIGNER_ROLES.includes(signerRole)) {
    return errorResponse(400, {
      error: {
        code: "INVALID_INPUT",
        message: `signerRole must be one of: ${SIGNER_ROLES.join(", ")}.`,
      },
    });
  }

  const pdfBase64 =
    typeof body.pdfBase64 === "string" && body.pdfBase64.length > 0
      ? body.pdfBase64
      : undefined;
  const text =
    typeof body.contractText === "string" &&
    body.contractText.trim().length > 0
      ? body.contractText
      : undefined;
  const fileName =
    typeof body.fileName === "string" && body.fileName.length > 0
      ? body.fileName
      : undefined;

  if (!pdfBase64 && !text) {
    return errorResponse(400, {
      error: {
        code: "INVALID_INPUT",
        message:
          "Provide contract content: either `contractText` (pasted contract) or `pdfBase64` (uploaded PDF).",
      },
    });
  }

  if (pdfBase64) {
    const approxBytes = Math.floor((pdfBase64.length * 3) / 4);
    if (approxBytes > MAX_PDF_BYTES) {
      return errorResponse(413, {
        error: {
          code: "PAYLOAD_TOO_LARGE",
          message: `PDF exceeds the ${MAX_PDF_BYTES / (1024 * 1024)} MB limit. Split the document or remove scanned appendices and retry.`,
        },
      });
    }
  }

  if (text && text.length > MAX_TEXT_CHARS) {
    return errorResponse(413, {
      error: {
        code: "PAYLOAD_TOO_LARGE",
        message: `Contract text exceeds the ${MAX_TEXT_CHARS.toLocaleString()} character limit (got ${text.length.toLocaleString()}). Trim boilerplate appendices and retry.`,
      },
    });
  }

  const input = pdfBase64
    ? {
        pdfBase64,
        fileName,
        preset: preset as ContractPreset,
        signerRole: signerRole as SignerRole,
      }
    : {
        contractText: text,
        preset: preset as ContractPreset,
        signerRole: signerRole as SignerRole,
      };

  try {
    const report = await analyzeContract(input);
    return NextResponse.json({
      report: { ...report, presetUsed: preset, signerRoleUsed: signerRole },
    });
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
            : "Unexpected server error during analysis.",
      },
    });
  }
}
