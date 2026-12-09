import { NextResponse } from "next/server";
import { GROQ_KEYS_URL, ProviderError } from "@/lib/aiProvider";
import { analyzeContract } from "@/lib/contractAudit";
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
const SETUP_URL = GROQ_KEYS_URL;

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

  if (typeof body?.pdfBase64 === "string" && body.pdfBase64.length > 0) {
    return errorResponse(400, {
      error: {
        code: "INVALID_INPUT",
        message:
          "PDFs are processed in the browser (text extraction via pdf.js). Send the extracted text as `contractText` instead of `pdfBase64`.",
      },
    });
  }

  const text =
    typeof body?.contractText === "string" &&
    body.contractText.trim().length > 0
      ? body.contractText
      : undefined;
  const fileName =
    typeof body?.fileName === "string" && body.fileName.length > 0
      ? body.fileName
      : undefined;

  if (!text) {
    return errorResponse(400, {
      error: {
        code: "INVALID_INPUT",
        message:
          "Provide contract content as `contractText` (pasted contract or PDF-extracted text).",
      },
    });
  }

  if (text.length > MAX_TEXT_CHARS) {
    return errorResponse(413, {
      error: {
        code: "PAYLOAD_TOO_LARGE",
        message: `Contract text exceeds the ${MAX_TEXT_CHARS.toLocaleString()} character limit (got ${text.length.toLocaleString()}). Trim boilerplate appendices and retry.`,
      },
    });
  }

  try {
    const report = await analyzeContract({
      contractText: text,
      fileName,
      preset: preset as ContractPreset,
      signerRole: signerRole as SignerRole,
    });
    return NextResponse.json({
      report: { ...report, presetUsed: preset, signerRoleUsed: signerRole },
    });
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
            : "Unexpected server error during analysis.",
      },
    });
  }
}
