import { NextResponse } from "next/server";
import { GeminiError, diffContract } from "@/lib/gemini";
import {
  CONTRACT_PRESETS,
  SIGNER_ROLES,
  type ApiErrorResponseBody,
  type ContractAuditReport,
  type ContractPreset,
  type DiffRequestBody,
  type SignerRole,
} from "@/types/audit";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_TEXT_CHARS = 120_000;
const MAX_PDF_BYTES = 10 * 1024 * 1024;

function errorResponse(
  status: number,
  body: ApiErrorResponseBody
): NextResponse<ApiErrorResponseBody> {
  return NextResponse.json(body, { status });
}

function isValidReport(value: unknown): value is ContractAuditReport {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<ContractAuditReport>;
  return (
    typeof candidate.contractTitle === "string" &&
    typeof candidate.overallRiskScore === "number" &&
    Array.isArray(candidate.clauses)
  );
}

export async function POST(request: Request): Promise<NextResponse> {
  let body: DiffRequestBody;
  try {
    body = (await request.json()) as DiffRequestBody;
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

  const signerRole = body?.signerRole;
  if (
    signerRole !== undefined &&
    (typeof signerRole !== "string" || !SIGNER_ROLES.includes(signerRole))
  ) {
    return errorResponse(400, {
      error: {
        code: "INVALID_INPUT",
        message: `signerRole must be one of: ${SIGNER_ROLES.join(", ")}.`,
      },
    });
  }

  if (!isValidReport(body?.originalReport)) {
    return errorResponse(400, {
      error: {
        code: "INVALID_INPUT",
        message:
          "originalReport is required. Run a contract audit first, then diff the revision against it.",
      },
    });
  }

  const revisedPdfBase64 =
    typeof body.revisedPdfBase64 === "string" && body.revisedPdfBase64.length > 0
      ? body.revisedPdfBase64
      : undefined;
  const revisedText =
    typeof body.revisedText === "string" && body.revisedText.trim().length > 0
      ? body.revisedText
      : undefined;
  const revisedFileName =
    typeof body.revisedFileName === "string" && body.revisedFileName.length > 0
      ? body.revisedFileName
      : undefined;

  if (!revisedPdfBase64 && !revisedText) {
    return errorResponse(400, {
      error: {
        code: "INVALID_INPUT",
        message:
          "Provide the revised contract: either `revisedText` or `revisedPdfBase64`.",
      },
    });
  }

  if (revisedPdfBase64) {
    const approxBytes = Math.floor((revisedPdfBase64.length * 3) / 4);
    if (approxBytes > MAX_PDF_BYTES) {
      return errorResponse(413, {
        error: {
          code: "PAYLOAD_TOO_LARGE",
          message: `Revised PDF exceeds the ${MAX_PDF_BYTES / (1024 * 1024)} MB limit.`,
        },
      });
    }
  }

  if (revisedText && revisedText.length > MAX_TEXT_CHARS) {
    return errorResponse(413, {
      error: {
        code: "PAYLOAD_TOO_LARGE",
        message: `Revised contract text exceeds the ${MAX_TEXT_CHARS.toLocaleString()} character limit.`,
      },
    });
  }

  const input = revisedPdfBase64
    ? {
        originalReport: body.originalReport,
        revisedPdfBase64,
        revisedFileName,
        preset: preset as ContractPreset,
        signerRole: signerRole as SignerRole | undefined,
      }
    : {
        originalReport: body.originalReport,
        revisedText,
        preset: preset as ContractPreset,
        signerRole: signerRole as SignerRole | undefined,
      };

  try {
    const diff = await diffContract(input);
    return NextResponse.json({
      diff: { ...diff, signerRoleUsed: signerRole },
    });
  } catch (error) {
    if (error instanceof GeminiError) {
      if (error.code === "MISSING_API_KEY") {
        return errorResponse(500, {
          error: {
            code: "MISSING_API_KEY",
            message:
              "No Gemini API key configured on the server. Create a free key in Google AI Studio, then add GEMINI_API_KEY to .env.local and restart.",
            setupUrl: error.setupUrl ?? "https://aistudio.google.com/apikey",
          },
        });
      }
      if (error.code === "RATE_LIMITED") {
        return errorResponse(429, {
          error: {
            code: "RATE_LIMITED",
            message:
              "Both Gemini models hit free-tier rate limits. Wait for the cooldown and retry the diff.",
            retryAfterSeconds: error.retryAfterSeconds ?? 60,
          },
        });
      }
      if (error.code === "INVALID_RESPONSE") {
        return errorResponse(502, {
          error: { code: "INVALID_RESPONSE", message: error.message },
        });
      }
      return errorResponse(502, {
        error: { code: "UPSTREAM_ERROR", message: error.message },
      });
    }
    return errorResponse(500, {
      error: {
        code: "UPSTREAM_ERROR",
        message:
          error instanceof Error
            ? error.message
            : "Unexpected server error during diff.",
      },
    });
  }
}
