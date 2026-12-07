import { GoogleGenAI, Type, type Schema, type Part } from "@google/genai";
import {
  CLAUSE_CATEGORIES,
  VERDICTS,
  type ClauseCategory,
  type ClauseFinding,
  type ContractAuditReport,
  type ContractDiffReport,
  type ContractPreset,
  type RevisionStatus,
  type Severity,
  type SignerRole,
  type Verdict,
} from "@/types/audit";

export const PRIMARY_MODEL = "gemini-3.8-flash";
export const FALLBACK_MODEL = "gemini-3.1-flash-lite";

export const MAX_OUTPUT_TOKENS = 8192;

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

const SEVERITIES: Severity[] = ["high", "moderate", "safe"];

const PRESET_FOCUS_RULES: Record<ContractPreset, string> = {
  general:
    "- General Contract lens: run a balanced audit across liability, IP, termination, payment, and dispute resolution. Flag anything materially one-sided against the non-drafting party.",
  freelancer_msa:
    "- Freelancer / Contractor MSA lens: scrutinize work-for-hire IP overreach (claims on pre-existing tools, code, libraries, and portfolios), missing kill-fee provisions, Net-60 or slower payment terms, unlimited revision loops, and broad or indefinite non-compete / non-solicit clauses.",
  lease:
    "- Residential / Commercial Lease lens: scrutinize automatic renewal notice windows that are easy to miss, non-refundable or disguised deposit fees, unilateral landlord entry rights, maintenance cost pass-throughs, and joint-and-several liability wording.",
  saas_vendor:
    "- SaaS / Vendor Agreement lens: scrutinize auto-renewal notice deadlines 60-90 days prior, unilateral price increases on renewal, customer data ownership and AI-training rights, and uptime SLA exclusions or cure-period loopholes.",
  merchant_processing:
    "- Merchant Processing Agreement lens: scrutinize 3-year (or longer) auto-renewing terms, liquidated damages and early termination fees (ETFs), tiered-pricing rate-hike clauses, and personal guarantees signed by owners.",
};

export function getRolePerspectiveInstruction(role: SignerRole): string {
  switch (role) {
    case "vendor_consultant":
      return `
ACTIVE SIGNER ROLE: VENDOR / CONSULTANT / SERVICE PROVIDER.
Evaluate every clause from the perspective of the party delivering services, software, or goods:
- HIGH RISK for this role: Forced assignment or forfeiture of pre-existing Background IP/tools/libraries, uncapped liability or broad one-sided indemnification, Net-60/90+ payment terms or heavy retention holdbacks, unilateral termination for convenience with zero payment for work-in-progress or sunk costs, and sweeping post-termination non-competes.
- LIABILITY CAP DIRECTION: A mutual limitation of liability tied to fees paid (e.g., 12 months of fees) generally protects a Vendor/Consultant; do NOT treat a mutual fee cap as harmful to the Vendor unless an uncapped carve-out exposes them to massive uninsurable damages.
- COUNTER-PROPOSALS: Protect Background IP ownership (granting only a license to embedded deliverables), secure payment for completed/in-progress work, and keep liability proportional to fees.`;
    case "client_buyer":
      return `
ACTIVE SIGNER ROLE: CLIENT / BUYER / CUSTOMER.
Evaluate every clause from the perspective of the party paying for services, software, or goods:
- HIGH RISK for this role: Unclear or incomplete ownership of custom deliverables paid for, missing IP infringement indemnification from the vendor, weak or absent SLA/uptime/refund remedies, long auto-renewal lock-ins with narrow cancellation windows, or low vendor liability caps that leave the buyer absorbing breach/security costs.
- LIABILITY CAP DIRECTION: Very low vendor liability caps or broad disclaimers of consequential damages/data loss can under-protect a Client/Buyer if the vendor causes a major outage, security breach, or failed delivery.
- COUNTER-PROPOSALS: Ensure clear rights to paid deliverables, meaningful remedies/refunds for missed SLAs or breaches, fair notice before auto-renewal, and reasonable vendor accountability.`;
    case "tenant":
      return `
ACTIVE SIGNER ROLE: TENANT / RENTER.
Evaluate every clause from the perspective of the occupant:
- HIGH RISK for this role: Long auto-renewal notice windows (60-90+ days), steep early-termination or liquidated-damage penalties, non-refundable fees disguised as deposits, shifting structural/major appliance repairs onto the tenant, or unrestricted landlord entry without notice.
- COUNTER-PROPOSALS: Add reasonable notice windows, clarify deposit return conditions, keep major repairs on the landlord, and require advance notice for entry.`;
    default:
      return `
ACTIVE SIGNER ROLE: GENERAL / BALANCED REVIEW.
Evaluate fairness, reciprocity, and commercial reasonableness from a neutral standpoint across both parties.`;
  }
}

export function buildClauseGuardSystemPrompt(
  role: SignerRole,
  preset: ContractPreset
): string {
  return `
# ROLE & OBJECTIVE
You are ClauseGuard AI, a contract risk-auditing and fine-print intelligence engine. Analyze the agreement accurately from the selected signer's perspective and output calibrated risk scores, exact verbatim quotes, and practical counter-proposals.

${getRolePerspectiveInstruction(role)}

# SELECTED CONTRACT PRESET LENS: ${preset.toUpperCase()}
Apply domain-appropriate scrutiny for "${preset}" without inventing issues not supported by the text.
${PRESET_FOCUS_RULES[preset]}

# CALIBRATED SCORING RUBRIC (0-100)
- **SAFE (0-30 | severity: "safe"):** Reciprocal/mutual terms, standard Net-15/30 payments, objective acceptance criteria, reasonable cure periods (15-30 days), and balanced risk allocation for the active signer role. Set counterProposalRedline to "No change requested."
- **MODERATE (35-65 | severity: "moderate"):** Asymmetric notice windows, Net-45/60 terms, out-of-state venue, or minor friction worth negotiating without blocking the deal.
- **HIGH RISK (70-100 | severity: "high"):** Severe one-sided traps for the active signer role - such as IP forfeiture, uncapped exposure, one-sided termination with lost work/fees, punitive auto-renewals, or overbroad restrictions.

# OVERALL SCORE & VERDICT RULES
- **0-34 ("GENERALLY SAFE"):** No high-risk clauses (>= 70) and at most 1-2 minor moderate items.
- **35-68 ("NEGOTIATE BEFORE SIGNING"):** One (1) isolated high-risk trap in an otherwise balanced contract, or 3+ moderate friction points.
- **69-100 ("DO NOT SIGN AS-IS"):** Two (2) or more distinct high-risk traps across separate categories, or pervasive one-sided predatory terms.

# GROUNDING & SCHEMA RULES
- \`exactQuote\` MUST be a verbatim, contiguous substring copied character-for-character from \`extractedFullText\` (preserving punctuation and casing) so the UI can highlight it accurately.
- Return strictly valid JSON matching the provided \`responseSchema\`.

# OUTPUT MECHANICS
- \`extractedFullText\` MUST contain the complete, readable text of the contract. If a PDF document part is supplied, transcribe its full text into \`extractedFullText\`, preserving original section numbering.
- Flag between 3 and 12 clause findings; do not invent findings not supported by the text.
- \`id\` values must be "clause-1", "clause-2", ... in document order.
- If the contract is too short or malformed to audit, still return the schema with a low clause count and explain why in \`executiveSummary\`.`.trim();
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
    riskScore: { type: Type.NUMBER },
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

const auditResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    contractTitle: { type: Type.STRING },
    contractType: { type: Type.STRING },
    overallRiskScore: { type: Type.NUMBER },
    verdict: verdictSchema,
    executiveSummary: { type: Type.STRING },
    topRedFlags: { type: Type.ARRAY, items: { type: Type.STRING } },
    missingProtections: { type: Type.ARRAY, items: { type: Type.STRING } },
    extractedFullText: { type: Type.STRING },
    clauses: { type: Type.ARRAY, items: clauseFindingSchema },
  },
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
    riskScore: { type: Type.NUMBER },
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
    overallRiskScore: { type: Type.NUMBER },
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

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim().length === 0) {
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

function toGeminiError(error: unknown): GeminiError {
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

function clampScore(value: unknown, fallback: number): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(100, Math.max(0, Math.round(num)));
}

function coerceSeverity(value: unknown, riskScore: number): Severity {
  if (typeof value === "string" && SEVERITIES.includes(value as Severity)) {
    return value as Severity;
  }
  if (riskScore >= 70) return "high";
  if (riskScore >= 35) return "moderate";
  return "safe";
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

function requireString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim().length > 0
    ? value
    : fallback;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function parseJson(raw: string): Record<string, unknown> {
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

function parseAuditReport(
  raw: string,
  preset: ContractPreset,
  signerRole: SignerRole,
  modelUsed: string
): ContractAuditReport {
  const data = parseJson(raw);
  const overallRiskScore = clampScore(data.overallRiskScore, 50);
  const clausesRaw = Array.isArray(data.clauses) ? data.clauses : [];
  const clauses: ClauseFinding[] = clausesRaw.map((entry, index) => {
    const item = (entry ?? {}) as Record<string, unknown>;
    const riskScore = clampScore(item.riskScore, 50);
    return {
      id: requireString(item.id, `clause-${index + 1}`),
      clauseTitle: requireString(item.clauseTitle, `Clause ${index + 1}`),
      category: coerceCategory(item.category),
      severity: coerceSeverity(item.severity, riskScore),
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
    contractTitle: requireString(data.contractTitle, "Untitled Contract"),
    contractType: requireString(data.contractType, "Contract"),
    presetUsed: preset,
    signerRoleUsed: signerRole,
    overallRiskScore,
    verdict: coerceVerdict(data.verdict, overallRiskScore),
    executiveSummary: requireString(
      data.executiveSummary,
      "No executive summary was returned."
    ),
    topRedFlags: stringArray(data.topRedFlags),
    missingProtections: stringArray(data.missingProtections),
    extractedFullText: requireString(data.extractedFullText, ""),
    clauses,
    analyzedAt: new Date().toISOString(),
    modelUsed,
  };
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
  const revisions = revisionsRaw.map((entry) => {
    const item = (entry ?? {}) as Record<string, unknown>;
    const riskScore = clampScore(item.riskScore, 50);
    return {
      originalFindingId: requireString(item.originalFindingId, "clause-0"),
      originalClauseTitle: requireString(
        item.originalClauseTitle,
        "Original clause"
      ),
      status: coerceRevisionStatus(item.status),
      severity: coerceSeverity(item.severity, riskScore),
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
      severity: coerceSeverity(item.severity, riskScore),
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

interface AnalyzeInput {
  text?: string;
  pdfBase64?: string;
  fileName?: string;
  preset: ContractPreset;
  signerRole: SignerRole;
}

function buildAuditUserPrompt(input: AnalyzeInput): string {
  if (input.pdfBase64) {
    return `Audit the attached contract PDF (${input.fileName ?? "uploaded file"}) from the active signer role's perspective.

Transcribe the complete contract text into "extractedFullText", then perform the full clause audit against it. Remember: every "exactQuote" must be a verbatim substring of "extractedFullText".`;
  }
  return `Audit the following contract text from the active signer role's perspective.

<contract>
${input.text ?? ""}
</contract>

Remember: every "exactQuote" must be a verbatim substring of the contract text above (and of "extractedFullText").`;
}

export async function analyzeContract(
  input: AnalyzeInput
): Promise<ContractAuditReport> {
  const ai = getClient();
  const userPrompt = buildAuditUserPrompt(input);
  const contents: string | Part[] = input.pdfBase64
    ? [
        {
          inlineData: { data: input.pdfBase64, mimeType: "application/pdf" },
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
          systemInstruction: buildClauseGuardSystemPrompt(
            input.signerRole,
            input.preset
          ),
          responseMimeType: "application/json",
          responseSchema: auditResponseSchema,
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          temperature: 0.2,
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
      return parseAuditReport(raw, input.preset, input.signerRole, model);
    } catch (error) {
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
  const ai = getClient();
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
  const presetRule = PRESET_FOCUS_RULES[input.preset];

  const systemInstruction =
    input.signerRole !== undefined
      ? `${DIFF_SYSTEM_INSTRUCTION}\n${getRolePerspectiveInstruction(input.signerRole)}`
      : DIFF_SYSTEM_INSTRUCTION;

  const userPrompt = `${findingsSummary}

Contract preset lens: ${input.preset}
${presetRule}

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
