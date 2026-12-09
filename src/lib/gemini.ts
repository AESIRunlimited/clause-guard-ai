import { GoogleGenAI, Type, type Part, type Schema } from "@google/genai";
import {
  CLAUSE_CATEGORIES,
  VERDICTS,
  type ClauseCategory,
  type ClauseFinding,
  type ContractAuditReport,
  type ContractDiffReport,
  type ContractPreset,
  type ClauseRevision,
  type RevisionStatus,
  type Severity,
  type SignerRole,
  type Verdict,
} from "@/types/audit";

export const PRIMARY_MODEL = "gemini-3.8-flash";
export const FALLBACK_MODEL = "gemini-3.1-flash-lite";

export const MAX_OUTPUT_TOKENS = 8192;

export const UPSTREAM_TIMEOUT_MS = 45_000;

export type GeminiErrorCode =
  | "MISSING_API_KEY"
  | "RATE_LIMITED"
  | "UPSTREAM_ERROR"
  | "INVALID_RESPONSE";

export class GeminiError extends Error {
  readonly code: GeminiErrorCode;
  readonly httpStatus: number;
  readonly retryAfterSeconds?: number;
  readonly setupUrl?: string;

  constructor(
    code: GeminiErrorCode,
    message: string,
    httpStatus: number,
    retryAfterSeconds?: number,
    setupUrl?: string
  ) {
    super(message);
    this.name = "GeminiError";
    this.code = code;
    this.httpStatus = httpStatus;
    this.retryAfterSeconds = retryAfterSeconds;
    this.setupUrl = setupUrl;
  }
}

const VALID_ROLES: SignerRole[] = [
  "vendor_consultant",
  "client_buyer",
  "tenant",
  "general",
];

const VALID_PRESETS: ContractPreset[] = [
  "general",
  "freelancer_msa",
  "lease",
  "saas_vendor",
  "merchant_processing",
];

export function normalizeSignerRole(role?: string): SignerRole {
  if (role && (VALID_ROLES as string[]).includes(role)) {
    return role as SignerRole;
  }
  return "vendor_consultant";
}

export function normalizeContractPreset(preset?: string): ContractPreset {
  if (preset && (VALID_PRESETS as string[]).includes(preset)) {
    return preset as ContractPreset;
  }
  return "general";
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new GeminiError(
      "MISSING_API_KEY",
      "GEMINI_API_KEY is not configured on the server. Add it to .env.local and restart the dev server.",
      500,
      undefined,
      "https://aistudio.google.com/apikey"
    );
  }
  return new GoogleGenAI({ apiKey });
}

function getRolePerspectivePrompt(role: SignerRole): string {
  switch (role) {
    case "vendor_consultant":
      return `
SIGNER ROLE: VENDOR / CONSULTANT / SERVICE PROVIDER (delivering services, software, or work product).
- Evaluate every clause from the perspective of the party performing the work and getting paid.
- HIGH RISK (70-100): Forced assignment or forfeiture of pre-existing Background IP, reusable code libraries, templates, or internal tools; mandatory deletion of the provider's own tools/repos; uncapped liability or broad one-sided indemnification; Net-60/90+ payment terms or punitive holdbacks; unilateral termination for convenience with zero payment for work-in-progress or sunk costs; overly broad post-termination non-competes.
- LIABILITY CAPS: A mutual cap tied to fees paid (e.g., 12 months of fees) generally protects the service provider—do NOT flag a mutual fee cap as harmful merely because a third party might claim more unless an uncapped carve-out creates uninsurable exposure.
- SAFE (0-30): Mutual confidentiality, mutual 15-30 day termination for convenience with payment for completed/prorated work, objective acceptance criteria (e.g., deemed acceptance after a review window), Net-15/30 payment terms, and fair mutual terms.`.trim();

    case "client_buyer":
      return `
SIGNER ROLE: CLIENT / BUYER / CUSTOMER (paying for services, software, or goods).
- Evaluate every clause from the perspective of the party paying for deliverables or subscriptions.
- HIGH RISK (70-100): Ambiguous or missing ownership of custom deliverables paid for; no IP infringement protection from the vendor; weak or non-existent SLA/uptime/refund remedies; multi-year auto-renewals with narrow cancellation windows or steep early termination fees; vendor liability caps so low that major breaches or failed deliveries go uncompensated.
- SAFE (0-30): Clear rights to paid custom work, reasonable cure periods, fair renewal notice, and balanced mutual protections.`.trim();

    case "tenant":
      return `
SIGNER ROLE: TENANT / RENTER (occupying residential or commercial space).
- Evaluate every clause from the perspective of the occupant.
- HIGH RISK (70-100): Long auto-renewal notice traps (60-90+ days), steep early termination penalties or liquidated damages, non-refundable fees disguised as security deposits, shifting major structural/system repairs onto the tenant, or unrestricted entry without notice.
- SAFE (0-30): Clear rent/deposit terms, reasonable notice windows, and balanced maintenance duties.`.trim();

    default:
      return `
SIGNER ROLE: GENERAL / NEUTRAL REVIEW.
- Evaluate fairness, reciprocity, and commercial balance across both parties without bias toward either side.`.trim();
  }
}

function getPresetFocusPrompt(preset: ContractPreset): string {
  switch (preset) {
    case "freelancer_msa":
      return "PRESET LENS: Freelancer / Contractor MSA. Pay close attention to work-made-for-hire scope, Background IP carve-outs, kill fees, revision limits, payment timelines, and non-compete restrictions.";
    case "lease":
      return "PRESET LENS: Residential / Commercial Lease. Pay close attention to renewal notice windows, deposit deductions, repair obligations, entry rules, and early-exit penalties.";
    case "saas_vendor":
      return "PRESET LENS: SaaS / Vendor Agreement. Pay close attention to auto-renewal windows, price escalation clauses, customer data/AI training rights, uptime SLAs, and liability caps.";
    case "merchant_processing":
      return "PRESET LENS: Merchant Processing Agreement. Pay close attention to multi-year lock-ins, early termination / liquidated damages fees, rate/fee adjustment rights, reserve holdbacks, and personal guarantees.";
    default:
      return "PRESET LENS: General Contract. Perform a balanced review of liability, IP, termination, payment, confidentiality, and dispute clauses.";
  }
}

export function buildSystemInstruction(
  role: SignerRole,
  preset: ContractPreset
): string {
  return `
You are ClauseGuard AI, a precise contract risk-auditing engine. Analyze the provided agreement and return structured JSON matching the response schema.

${getRolePerspectivePrompt(role)}

${getPresetFocusPrompt(preset)}

SCORING & SEVERITY RULES:
1. Each clause's "riskScore" must be an integer from 0 to 100 matching "severity":
   - "safe" (0-30): Balanced, mutual, or standard clauses. Set "counterProposalRedline" to "No change requested." when no edit is needed.
   - "moderate" (35-65): Real friction or asymmetry worth negotiating, such as narrow notice windows, Net-45/60 terms, out-of-state venue, or a specific carve-out.
   - "high" (70-100): Severe one-sided traps for the active signer role (e.g., IP confiscation, uncapped exposure, one-sided lock-ins or forfeitures).
2. OVERALL SCORE & VERDICT CALIBRATION:
   - Do NOT inflate "overallRiskScore" to 80+ when there is only ONE high-risk clause in an otherwise balanced contract.
   - If there are 0 high-risk clauses (riskScore >= 70), keep "overallRiskScore" in 0-34 ("GENERALLY SAFE").
   - If there is 1 high-risk clause in an otherwise balanced contract, keep "overallRiskScore" in 45-66 ("NEGOTIATE BEFORE SIGNING") unless there are multiple high-risk clauses or pervasive predatory terms.
   - If there are 2 or more distinct high-risk clauses across separate categories, set "overallRiskScore" in 70-95 ("DO NOT SIGN AS-IS").
3. VERBATIM QUOTE GROUNDING:
   - Set "extractedFullText" to the full contract text (if a PDF is provided, transcribe/extract its full text cleanly, preserving original section numbering).
   - Every "exactQuote" MUST be an exact, contiguous substring found verbatim inside "extractedFullText", preserving punctuation and casing.
4. OUTPUT MECHANICS:
   - Flag between 3 and 12 clause findings; do not invent findings not supported by the text.
   - "id" values must be "clause-1", "clause-2", ... in document order.
   - If the contract is too short or malformed to audit, still return the schema with a low clause count and explain why in "executiveSummary".
5. Keep "counterProposalRedline" concise, practical, and ready to paste into a negotiation.`.trim();
}

const DIFF_SYSTEM_INSTRUCTION = `You are ClauseGuard AI's revision verifier. You receive the full text of a REVISED contract (v2) plus the clause findings from a previous audit of the original (v1). Your job is to determine, clause by clause, whether the counterparty actually fixed each flagged clause, left it unresolved, made it worse, or deleted it entirely — and whether the revision smuggled in NEW predatory language.

OUTPUT RULES:
1. Return ONLY valid JSON matching the provided response schema. No markdown fences, no commentary.
2. "extractedFullText" MUST contain the complete readable text of the revised contract. If a PDF document part is supplied, transcribe its full text.
3. Every revision's "exactQuote" MUST be a verbatim, contiguous substring copied character-for-character from "extractedFullText" (the revised text), preserving punctuation and capitalization exactly. If a clause was removed and no replacement exists, use the closest adjacent sentence and say so in "explanation".
4. Every original finding id must appear exactly once in "revisions". "originalFindingId" must match the provided id values ("clause-1", "clause-2", ...).
5. status values: "fixed" (predatory term genuinely removed or neutralized), "partially_fixed" (improved but residual risk), "unresolved" (substantively unchanged), "worsened" (terms got harsher), "removed" (clause deleted; judge the net effect in "explanation").
6. "newFindings" contains only genuinely NEW predatory or risky clauses introduced in v2 that map to no original finding, using the same ClauseFinding shape (ids "new-1", "new-2", ... and verbatim exactQuote from the revised text).
7. "overallRiskScore" is the revised document's 0-100 risk score. Verdict mapping: 69-100 => "DO NOT SIGN AS-IS", 35-69 => "NEGOTIATE BEFORE SIGNING", 0-34 => "GENERALLY SAFE". "overallChange" compares it against the original overall risk score provided in the prompt.
8. Severity rules: "high" = riskScore 70-100, "moderate" = 35-69, "safe" = 0-34.`;

const SEVERITIES: Severity[] = ["high", "moderate", "safe"];

const severitySchema: Schema = {
  type: Type.STRING,
  enum: SEVERITIES,
};

const verdictSchema: Schema = {
  type: Type.STRING,
  enum: VERDICTS,
};

const categorySchema: Schema = {
  type: Type.STRING,
  enum: [...CLAUSE_CATEGORIES],
};

const clauseFindingSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    id: { type: Type.STRING },
    clauseTitle: { type: Type.STRING },
    category: categorySchema,
    severity: severitySchema,
    riskScore: { type: Type.INTEGER },
    exactQuote: { type: Type.STRING },
    plainEnglishExplanation: { type: Type.STRING },
    worstCaseScenario: { type: Type.STRING },
    counterProposalRedline: { type: Type.STRING },
    negotiationTip: { type: Type.STRING },
  },
  required: [
    "id",
    "clauseTitle",
    "category",
    "severity",
    "riskScore",
    "exactQuote",
    "plainEnglishExplanation",
    "worstCaseScenario",
    "counterProposalRedline",
    "negotiationTip",
  ],
};

export const CONTRACT_AUDIT_SCHEMA: Schema = {
  type: Type.OBJECT,
  required: [
    "contractTitle",
    "contractType",
    "overallRiskScore",
    "verdict",
    "executiveSummary",
    "topRedFlags",
    "missingProtections",
    "extractedFullText",
    "clauses",
  ],
  properties: {
    contractTitle: { type: Type.STRING },
    contractType: { type: Type.STRING },
    overallRiskScore: { type: Type.INTEGER },
    verdict: verdictSchema,
    executiveSummary: { type: Type.STRING },
    topRedFlags: { type: Type.ARRAY, items: { type: Type.STRING } },
    missingProtections: { type: Type.ARRAY, items: { type: Type.STRING } },
    extractedFullText: { type: Type.STRING },
    clauses: { type: Type.ARRAY, items: clauseFindingSchema },
  },
};

const revisionSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    originalFindingId: { type: Type.STRING },
    originalClauseTitle: { type: Type.STRING },
    status: {
      type: Type.STRING,
      enum: ["fixed", "partially_fixed", "unresolved", "worsened", "removed"],
    },
    severity: severitySchema,
    riskScore: { type: Type.INTEGER },
    exactQuote: { type: Type.STRING },
    explanation: { type: Type.STRING },
    recommendation: { type: Type.STRING },
  },
  required: [
    "originalFindingId",
    "originalClauseTitle",
    "status",
    "severity",
    "riskScore",
    "exactQuote",
    "explanation",
    "recommendation",
  ],
};

const diffResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    overallRiskScore: { type: Type.INTEGER },
    verdict: verdictSchema,
    overallChange: {
      type: Type.STRING,
      enum: ["improved", "unchanged", "worsened"],
    },
    summary: { type: Type.STRING },
    revisions: { type: Type.ARRAY, items: revisionSchema },
    newFindings: { type: Type.ARRAY, items: clauseFindingSchema },
    extractedFullText: { type: Type.STRING },
  },
  required: [
    "overallRiskScore",
    "verdict",
    "overallChange",
    "summary",
    "revisions",
    "newFindings",
    "extractedFullText",
  ],
};

function extractHttpStatus(error: unknown): number | null {
  if (typeof error !== "object" || error === null) return null;
  const candidate = error as { status?: unknown; code?: unknown; message?: unknown };
  if (typeof candidate.status === "number") return candidate.status;
  if (
    typeof candidate.code === "number" &&
    candidate.code >= 400 &&
    candidate.code < 600
  ) {
    return candidate.code;
  }
  if (typeof candidate.message === "string") {
    const match = candidate.message.match(/\b([45]\d{2})\b/);
    if (match) return Number(match[1]);
  }
  return null;
}

function extractRetryAfterSeconds(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const message = (error as { message?: unknown }).message;
  if (typeof message !== "string") return undefined;
  const delayMatch = message.match(
    /retry(?:[-_ ]?delay)?["'\s:]*?(\d+(?:\.\d+)?)\s*s/i
  );
  if (delayMatch) {
    const seconds = Math.ceil(Number(delayMatch[1]));
    if (Number.isFinite(seconds) && seconds > 0) return seconds;
  }
  return undefined;
}

export function toGeminiError(error: unknown): GeminiError {
  if (error instanceof GeminiError) return error;
  const status = extractHttpStatus(error);
  const rawMessage =
    error instanceof Error
      ? error.message
      : "Unknown error calling the Gemini API.";
  if (status === 429 || status === 503) {
    return new GeminiError(
      "RATE_LIMITED",
      status === 429
        ? "Gemini free-tier rate limit hit. Both the primary and fallback models are cooling down."
        : "Gemini is temporarily unavailable (503). Please retry in a moment.",
      429,
      extractRetryAfterSeconds(error) ?? 60
    );
  }
  return new GeminiError(
    "UPSTREAM_ERROR",
    `Gemini API request failed: ${rawMessage}`,
    502
  );
}

export function isRetriableError(error: unknown): boolean {
  if (isTimeoutError(error)) return false;
  const msg = error instanceof Error ? error.message : String(error);
  const status = extractHttpStatus(error);
  return (
    status === 429 ||
    status === 503 ||
    /\b(429|503|RESOURCE_EXHAUSTED|UNAVAILABLE|rate limit|quota)\b/i.test(msg)
  );
}

export function isTimeoutError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as { name?: unknown; message?: unknown };
  if (candidate.name === "TimeoutError" || candidate.name === "AbortError") {
    return true;
  }
  return (
    typeof candidate.message === "string" &&
    /operation was aborted|signal is aborted|timed? ?out/i.test(candidate.message)
  );
}

export function upstreamTimeoutError(): GeminiError {
  return new GeminiError(
    "UPSTREAM_ERROR",
    `Gemini did not respond within ${Math.round(
      UPSTREAM_TIMEOUT_MS / 1000
    )}s. Retry with a smaller document \u2014 for insurance policies, the declarations page alone is enough.`,
    504
  );
}

export function clampScore(value: unknown, fallback: number): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(100, Math.max(0, Math.round(num)));
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function coerceCategory(value: unknown): ClauseCategory {
  if (
    typeof value === "string" &&
    CLAUSE_CATEGORIES.includes(value as ClauseCategory)
  ) {
    return value as ClauseCategory;
  }
  return "Standard / Balanced";
}

function coerceVerdict(value: unknown, overallRiskScore: number): Verdict {
  if (typeof value === "string" && VERDICTS.includes(value as Verdict)) {
    return value as Verdict;
  }
  if (overallRiskScore >= 69) return "DO NOT SIGN AS-IS";
  if (overallRiskScore >= 35) return "NEGOTIATE BEFORE SIGNING";
  return "GENERALLY SAFE";
}

function coerceRevisionStatus(value: unknown): RevisionStatus {
  const allowed: RevisionStatus[] = [
    "fixed",
    "partially_fixed",
    "unresolved",
    "worsened",
    "removed",
  ];
  if (typeof value === "string" && allowed.includes(value as RevisionStatus)) {
    return value as RevisionStatus;
  }
  return "unresolved";
}

export function requireString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim().length > 0
    ? value
    : fallback;
}

export function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

export function parseJson(raw: string): Record<string, unknown> {
  let payload = raw.trim();
  if (payload.startsWith("```")) {
    payload = payload
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/```\s*$/, "");
  }
  try {
    const parsed: unknown = JSON.parse(payload);
    if (typeof parsed !== "object" || parsed === null) {
      throw new Error("Response is not a JSON object.");
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    throw new GeminiError(
      "INVALID_RESPONSE",
      `Gemini returned malformed JSON: ${
        error instanceof Error ? error.message : "unknown parse error"
      }`,
      502
    );
  }
}

function calibrateReportScores(
  clauses: ClauseFinding[],
  modelOverallRiskScore: number,
  verdictRaw: unknown,
  presetUsed: ContractPreset,
  signerRole: SignerRole,
  modelUsed: string,
  base: {
    contractTitle: string;
    contractType: string;
    executiveSummary: string;
    topRedFlags: string[];
    missingProtections: string[];
    extractedFullText: string;
  }
): ContractAuditReport {
  const calibratedClauses: ClauseFinding[] = clauses.map((clause, idx) => {
    const score = clampScore(clause.riskScore, 0);
    const severity: Severity =
      score >= 70 ? "high" : score >= 35 ? "moderate" : "safe";
    return {
      ...clause,
      id: clause.id || `clause-${idx + 1}`,
      riskScore: score,
      severity,
    };
  });

  const highCount = calibratedClauses.filter((c) => c.severity === "high").length;
  const maxClauseScore = calibratedClauses.reduce(
    (max, c) => Math.max(max, c.riskScore),
    0
  );
  const avgScore =
    calibratedClauses.length > 0
      ? calibratedClauses.reduce((sum, c) => sum + c.riskScore, 0) /
        calibratedClauses.length
      : modelOverallRiskScore;

  let overallRiskScore = clampScore(modelOverallRiskScore, 50);

  if (highCount === 0) {
    const blended = Math.round(avgScore * 0.6 + maxClauseScore * 0.4);
    overallRiskScore = clamp(Math.min(overallRiskScore, blended), 0, 34);
  } else if (highCount === 1) {
    const blended = Math.round(avgScore * 0.55 + maxClauseScore * 0.45);
    overallRiskScore = clamp(
      Math.min(overallRiskScore, Math.max(45, blended)),
      45,
      66
    );
  } else {
    const blended = Math.round(avgScore * 0.35 + maxClauseScore * 0.65);
    overallRiskScore = clamp(Math.max(70, blended), 70, 96);
  }

  const verdict = coerceVerdict(verdictRaw, overallRiskScore);

  return {
    ...base,
    presetUsed,
    signerRoleUsed: signerRole,
    overallRiskScore,
    verdict,
    clauses: calibratedClauses,
    analyzedAt: new Date().toISOString(),
    modelUsed,
  };
}

function parseAuditReport(
  raw: string,
  preset: ContractPreset,
  signerRole: SignerRole,
  modelUsed: string
): ContractAuditReport {
  const data = parseJson(raw);
  const clausesRaw = Array.isArray(data.clauses) ? data.clauses : [];
  const clauses: ClauseFinding[] = clausesRaw.map((entry, index) => {
    const item = (entry ?? {}) as Record<string, unknown>;
    const riskScore = clampScore(item.riskScore, 50);
    return {
      id: requireString(item.id, `clause-${index + 1}`),
      clauseTitle: requireString(item.clauseTitle, `Clause ${index + 1}`),
      category: coerceCategory(item.category),
      severity:
        typeof item.severity === "string" &&
        SEVERITIES.includes(item.severity as Severity)
          ? (item.severity as Severity)
          : riskScore >= 70
            ? "high"
            : riskScore >= 35
              ? "moderate"
              : "safe",
      riskScore,
      exactQuote: typeof item.exactQuote === "string" ? item.exactQuote : "",
      plainEnglishExplanation: requireString(
        item.plainEnglishExplanation,
        "No explanation provided."
      ),
      worstCaseScenario: requireString(
        item.worstCaseScenario,
        "No worst-case scenario provided."
      ),
      counterProposalRedline: requireString(
        item.counterProposalRedline,
        "No counter-proposal provided."
      ),
      negotiationTip: requireString(item.negotiationTip, "No tip provided."),
    };
  });

  return calibrateReportScores(
    clauses,
    clampScore(data.overallRiskScore, 50),
    data.verdict,
    preset,
    signerRole,
    modelUsed,
    {
      contractTitle: requireString(data.contractTitle, "Untitled Contract"),
      contractType: requireString(data.contractType, "Contract"),
      executiveSummary: requireString(
        data.executiveSummary,
        "No executive summary was returned."
      ),
      topRedFlags: stringArray(data.topRedFlags),
      missingProtections: stringArray(data.missingProtections),
      extractedFullText: requireString(data.extractedFullText, ""),
    }
  );
}

function parseDiffReport(
  raw: string,
  modelUsed: string,
  originalScore: number
): ContractDiffReport {
  const data = parseJson(raw);
  const overallRiskScore = clampScore(data.overallRiskScore, originalScore);
  const changesAllowed = ["improved", "unchanged", "worsened"] as const;
  const changeRaw = data.overallChange;
  const overallChange =
    typeof changeRaw === "string" &&
    changesAllowed.includes(changeRaw as (typeof changesAllowed)[number])
      ? (changeRaw as ContractDiffReport["overallChange"])
      : overallRiskScore < originalScore
        ? "improved"
        : overallRiskScore > originalScore
          ? "worsened"
          : "unchanged";

  const revisionsRaw = Array.isArray(data.revisions) ? data.revisions : [];
  const revisions: ClauseRevision[] = revisionsRaw.map((entry) => {
    const item = (entry ?? {}) as Record<string, unknown>;
    const riskScore = clampScore(item.riskScore, 50);
    const severity: Severity =
      riskScore >= 70 ? "high" : riskScore >= 35 ? "moderate" : "safe";
    return {
      originalFindingId: requireString(item.originalFindingId, "clause-0"),
      originalClauseTitle: requireString(
        item.originalClauseTitle,
        "Original clause"
      ),
      status: coerceRevisionStatus(item.status),
      severity,
      riskScore,
      exactQuote: typeof item.exactQuote === "string" ? item.exactQuote : "",
      explanation: requireString(item.explanation, "No explanation provided."),
      recommendation: requireString(
        item.recommendation,
        "No recommendation provided."
      ),
    };
  });

  const newFindingsRaw = Array.isArray(data.newFindings)
    ? data.newFindings
    : [];
  const newFindings: ClauseFinding[] = newFindingsRaw.map((entry, index) => {
    const item = (entry ?? {}) as Record<string, unknown>;
    const riskScore = clampScore(item.riskScore, 50);
    return {
      id: requireString(item.id, `new-${index + 1}`),
      clauseTitle: requireString(item.clauseTitle, `New clause ${index + 1}`),
      category: coerceCategory(item.category),
      severity:
        riskScore >= 70 ? "high" : riskScore >= 35 ? "moderate" : "safe",
      riskScore,
      exactQuote: typeof item.exactQuote === "string" ? item.exactQuote : "",
      plainEnglishExplanation: requireString(
        item.plainEnglishExplanation,
        "No explanation provided."
      ),
      worstCaseScenario: requireString(
        item.worstCaseScenario,
        "No worst-case scenario provided."
      ),
      counterProposalRedline: requireString(
        item.counterProposalRedline,
        "No counter-proposal provided."
      ),
      negotiationTip: requireString(item.negotiationTip, "No tip provided."),
    };
  });

  return {
    overallRiskScore,
    verdict: coerceVerdict(data.verdict, overallRiskScore),
    overallChange,
    summary: requireString(data.summary, "No summary returned."),
    revisions,
    newFindings,
    extractedFullText: requireString(data.extractedFullText, ""),
    analyzedAt: new Date().toISOString(),
    modelUsed,
  };
}

interface AnalyzeContractInput {
  signerRole: SignerRole;
  preset: ContractPreset;
  contractText?: string;
  pdfBase64?: string;
  fileName?: string;
}

export async function analyzeContract(
  input: AnalyzeContractInput
): Promise<ContractAuditReport> {
  const signerRole = normalizeSignerRole(input.signerRole);
  const preset = normalizeContractPreset(input.preset);
  const trimmedText = input.contractText?.trim() ?? "";
  const pdfBase64 = input.pdfBase64?.trim() ?? "";

  if (!trimmedText && !pdfBase64) {
    throw new GeminiError(
      "UPSTREAM_ERROR",
      "Provide either contract text or a PDF file to analyze.",
      400
    );
  }

  const ai = getGeminiClient();
  const parts: Part[] = [];

  if (pdfBase64) {
    parts.push({
      inlineData: {
        data: pdfBase64,
        mimeType: "application/pdf",
      },
    });
  }

  const promptBody = [
    input.fileName ? `Document Filename: ${input.fileName}` : null,
    trimmedText ? `Contract Text:\n${trimmedText}` : null,
    "Audit this agreement thoroughly from the active signer role's perspective and return valid JSON matching the schema. Every \"exactQuote\" must be a verbatim substring of the contract text (and of \"extractedFullText\").",
  ]
    .filter(Boolean)
    .join("\n\n");

  parts.push({ text: promptBody });

  const systemInstruction = buildSystemInstruction(signerRole, preset);
  const config = {
    systemInstruction,
    responseMimeType: "application/json",
    responseSchema: CONTRACT_AUDIT_SCHEMA,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    temperature: 0.2,
    abortSignal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  };

  let modelUsed = PRIMARY_MODEL;
  let rawJsonText: string | undefined;

  try {
    const response = await ai.models.generateContent({
      model: PRIMARY_MODEL,
      contents: parts,
      config,
    });
    rawJsonText = response.text;
  } catch (error) {
    if (isTimeoutError(error)) {
      throw upstreamTimeoutError();
    }
    if (!isRetriableError(error)) {
      throw toGeminiError(error);
    }
    modelUsed = FALLBACK_MODEL;
    try {
      const fallbackResponse = await ai.models.generateContent({
        model: FALLBACK_MODEL,
        contents: parts,
        config,
      });
      rawJsonText = fallbackResponse.text;
    } catch (fallbackError) {
      throw toGeminiError(fallbackError);
    }
  }

  if (!rawJsonText || rawJsonText.trim().length === 0) {
    throw new GeminiError(
      "INVALID_RESPONSE",
      "Gemini returned an empty response.",
      502
    );
  }

  return parseAuditReport(rawJsonText, preset, signerRole, modelUsed);
}

interface DiffInput {
  originalReport: ContractAuditReport;
  revisedText?: string;
  revisedPdfBase64?: string;
  revisedFileName?: string;
  preset: ContractPreset;
  signerRole?: SignerRole;
}

function buildOriginalFindingsSummary(
  findings: {
    id: string;
    clauseTitle: string;
    severity: string;
    exactQuote: string;
    riskScore: number;
  }[],
  originalOverallRiskScore: number
): string {
  const lines = findings.map(
    (finding) =>
      `- id: ${finding.id} | title: ${finding.clauseTitle} | severity: ${finding.severity} | riskScore: ${finding.riskScore} | v1 quote: "${finding.exactQuote.replace(/\s+/g, " ").slice(0, 300)}"`
  );
  return `Original audit (v1) overallRiskScore: ${originalOverallRiskScore}
Original flagged clauses:
${lines.join("\n")}`;
}

export async function diffContract(
  input: DiffInput
): Promise<ContractDiffReport> {
  const ai = getGeminiClient();
  const { originalReport } = input;
  const findingsSummary = buildOriginalFindingsSummary(
    originalReport.clauses.map((clause) => ({
      id: clause.id,
      clauseTitle: clause.clauseTitle,
      severity: clause.severity,
      exactQuote: clause.exactQuote,
      riskScore: clause.riskScore,
    })),
    originalReport.overallRiskScore
  );
  const presetFocus = getPresetFocusPrompt(input.preset);

  const systemInstruction =
    input.signerRole !== undefined
      ? `${DIFF_SYSTEM_INSTRUCTION}\n${getRolePerspectivePrompt(input.signerRole)}`
      : DIFF_SYSTEM_INSTRUCTION;

  const userPrompt = `${findingsSummary}

${presetFocus}

${
  input.revisedPdfBase64
    ? `The REVISED contract (v2) is attached as a PDF (${input.revisedFileName ?? "revised file"}). Transcribe its full text into "extractedFullText".`
    : `The REVISED contract (v2) text:

<revised-contract>
${input.revisedText ?? ""}
</revised-contract>`
}

Verify every original finding against the revised text. Every revision "exactQuote" must be a verbatim substring of the revised text ("extractedFullText"). Also surface genuinely new predatory clauses in "newFindings".`;

  const contents: string | Part[] = input.revisedPdfBase64
    ? [
        {
          inlineData: {
            data: input.revisedPdfBase64,
            mimeType: "application/pdf",
          },
        },
        { text: userPrompt },
      ]
    : userPrompt;

  let lastError: GeminiError | null = null;
  for (const model of [PRIMARY_MODEL, FALLBACK_MODEL]) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction,
          responseMimeType: "application/json",
          responseSchema: diffResponseSchema,
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          temperature: 0.2,
          abortSignal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        },
      });
      const raw = response.text;
      if (!raw || raw.trim().length === 0) {
        throw new GeminiError(
          "INVALID_RESPONSE",
          "Gemini returned an empty response.",
          502
        );
      }
      return parseDiffReport(raw, model, originalReport.overallRiskScore);
    } catch (error) {
      if (isTimeoutError(error)) {
        throw upstreamTimeoutError();
      }
      const geminiError = toGeminiError(error);
      if (geminiError.code === "RATE_LIMITED") {
        lastError = geminiError;
        continue;
      }
      throw geminiError;
    }
  }
  throw (
    lastError ??
    new GeminiError(
      "RATE_LIMITED",
      "Both Gemini models hit rate limits. Please retry shortly.",
      429,
      60
    )
  );
}
