import {
  CLAUSE_CATEGORIES,
  FINDING_PRIORITIES,
  VERDICTS,
  type ClauseCategory,
  type ClauseFinding,
  type ContractAuditReport,
  type ContractDiffReport,
  type ContractPreset,
  type FindingPriority,
  type ClauseRevision,
  type RevisionStatus,
  type Severity,
  type SignerRole,
  type Verdict,
} from "@/types/audit";
import { chatCompletionJson } from "@/lib/aiProvider";
import { ProviderError } from "@/lib/providerError";
import { findQuoteRange } from "@/lib/highlight";

export const MODEL_POOL_LABEL = "OpenRouter models";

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

function getRolePerspectivePrompt(role: SignerRole): string {
  switch (role) {
    case "vendor_consultant":
      return `
SIGNER ROLE: VENDOR / CONSULTANT / SERVICE PROVIDER (delivering services, software, or work product).
- Evaluate every clause from the perspective of the party performing the work and getting paid.
- HIGH RISK (70-100): Forced assignment or forfeiture of pre-existing Background IP, reusable code libraries, templates, or internal tools; mandatory deletion of the provider's own tools/repos; uncapped liability or broad one-sided indemnification; Net-60/90+ payment terms or punitive holdbacks; unilateral termination for convenience with zero payment for work-in-progress or sunk costs; overly broad post-termination non-competes.
- LIABILITY CAPS: A mutual cap tied to fees paid (e.g., 12 months of fees) generally protects the service provider\u2014do NOT flag a mutual fee cap as harmful merely because a third party might claim more unless an uncapped carve-out creates uninsurable exposure.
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

const AUDIT_SCHEMA: Record<string, unknown> = {
  type: "object",
  required: [
    "contractTitle",
    "contractType",
    "overallRiskScore",
    "verdict",
    "executiveSummary",
    "topRedFlags",
    "missingProtections",
    "extractedInsuranceClause",
    "extractedFullText",
    "clauses",
  ],
  properties: {
    contractTitle: { type: "string" },
    contractType: { type: "string" },
    overallRiskScore: { type: "integer", minimum: 0, maximum: 100 },
    verdict: { type: "string", enum: [...VERDICTS] },
    executiveSummary: { type: "string" },
    topRedFlags: { type: "array", items: { type: "string" } },
    missingProtections: { type: "array", items: { type: "string" } },
    extractedInsuranceClause: { type: ["string", "null"] },
    extractedFullText: { type: "string" },
    clauses: {
      type: "array",
      items: {
        type: "object",
        required: [
          "id",
          "clauseTitle",
          "category",
          "priority",
          "riskScore",
          "exactQuote",
          "pageReference",
          "plainEnglishExplanation",
          "whyItMatters",
          "worstCaseScenario",
          "counterProposalRedline",
          "counterProposalSection",
          "negotiationTip",
        ],
        properties: {
          id: { type: "string" },
          clauseTitle: { type: "string" },
          category: { type: "string", enum: [...CLAUSE_CATEGORIES] },
          priority: { type: "string", enum: [...FINDING_PRIORITIES] },
          riskScore: { type: "integer", minimum: 0, maximum: 100 },
          exactQuote: { type: "string" },
          pageReference: { type: "string" },
          plainEnglishExplanation: { type: "string" },
          whyItMatters: { type: "string" },
          worstCaseScenario: { type: "string" },
          counterProposalRedline: { type: "string" },
          counterProposalSection: { type: "string" },
          negotiationTip: { type: "string" },
        },
      },
    },
  },
};

const DIFF_SCHEMA: Record<string, unknown> = {
  type: "object",
  required: [
    "overallRiskScore",
    "verdict",
    "overallChange",
    "summary",
    "revisions",
    "newFindings",
    "extractedFullText",
  ],
  properties: {
    overallRiskScore: { type: "integer", minimum: 0, maximum: 100 },
    verdict: { type: "string", enum: [...VERDICTS] },
    overallChange: {
      type: "string",
      enum: ["improved", "unchanged", "worsened"],
    },
    summary: { type: "string" },
    revisions: {
      type: "array",
      items: {
        type: "object",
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
        properties: {
          originalFindingId: { type: "string" },
          originalClauseTitle: { type: "string" },
          status: {
            type: "string",
            enum: ["fixed", "partially_fixed", "unresolved", "worsened", "removed"],
          },
          severity: { type: "string", enum: ["high", "moderate", "safe"] },
          riskScore: { type: "integer", minimum: 0, maximum: 100 },
          exactQuote: { type: "string" },
          explanation: { type: "string" },
          recommendation: { type: "string" },
        },
      },
    },
    newFindings: {
      type: "array",
      items: (AUDIT_SCHEMA.properties as Record<string, unknown>).clauses
        ? (
            (AUDIT_SCHEMA.properties as Record<string, { items?: unknown }>)
              .clauses as { items?: unknown }
          ).items
        : {},
    },
    extractedFullText: { type: "string" },
  },
};

export function buildSystemInstruction(
  role: SignerRole,
  preset: ContractPreset
): string {
  return `
You are ClauseGuard AI, a precise contract risk-auditing engine. Analyze the provided agreement and return structured JSON matching the response schema.

${getRolePerspectivePrompt(role)}

${getPresetFocusPrompt(preset)}

SCORING RUBRIC (0-100 RISK SCORE \u2014 HIGHER = HIGHER RISK TO THE SIGNER):
1. Each clause's "riskScore" must be an integer from 0 to 100, and "priority" must match it:
   - "consider" (riskScore 0-34): Balanced, mutual, or standard clauses. Set "counterProposalRedline" to "No change requested." when no edit is needed.
   - "important" (riskScore 35-74): Real friction or asymmetry worth negotiating, such as narrow notice windows, Net-45/60 terms, out-of-state venue, or a specific carve-out.
   - "critical" (riskScore 75-100): Severe one-sided traps for the active signer role (e.g., IP confiscation, uncapped exposure, one-sided lock-ins or forfeitures).
2. OVERALL SCORE & VERDICT CALIBRATION (deterministic bands):
   - "overallRiskScore" 75-100 => verdict "HIGH RISK \u2014 DO NOT SIGN AS-IS".
   - "overallRiskScore" 45-74 => verdict "MODERATE RISK \u2014 NEGOTIATE KEY CLAUSES".
   - "overallRiskScore" 0-44 => verdict "LOW RISK \u2014 STANDARD TERMS".
   - Do NOT inflate "overallRiskScore" to 75+ when there is only ONE critical clause in an otherwise balanced contract.
   - If there are 0 critical clauses (riskScore >= 75), keep "overallRiskScore" in 0-44.
   - If there is 1 critical clause in an otherwise balanced contract, keep "overallRiskScore" in 45-74 unless there are multiple critical clauses or pervasive predatory terms.
   - If there are 2 or more distinct critical clauses across separate categories, set "overallRiskScore" in 75-95.
3. GROUNDING, CITATION & ANTI-HALLUCINATION:
   - Set "extractedFullText" to the full contract text provided, copied verbatim \u2014 do not retype, summarize, or reformat it.
   - Every "exactQuote" MUST be an exact, contiguous substring found verbatim inside "extractedFullText", preserving punctuation and casing.
   - Cite ONLY exact Part/Section/Article/Exhibit labels present in the source text for "pageReference" (e.g., "Section 11.1(a)", "Exhibit B"); NEVER invent generic labels. Track page markers ("--- Page X of Y ---") and cite the exact page where the quote appears; if the text has no page markers, use "Unpaged \u2014 <nearest heading>".
   - Zero fabrication: never invent dollar limits, dates, or clauses not explicitly stated in the text.
4. INSURANCE CLAUSE EXTRACTION HOOK:
   - If the contract contains any Insurance, Indemnification, or Coverage Mandate section, set "extractedInsuranceClause" to its verbatim text (character-for-character from the contract). Otherwise set it to exactly null.
5. OUTPUT MECHANICS:
   - Flag between 3 and 12 clause findings; do not invent findings not supported by the text.
   - "id" values must be "clause-1", "clause-2", ... in document order.
   - "counterProposalSection" names the section/heading of THIS document the redline amends (use the exact label from the text).
   - If the contract is too short or malformed to audit, still return the schema with a low clause count and explain why in "executiveSummary".
6. Keep "counterProposalRedline" concise, practical, and ready to paste into a negotiation.

OUTPUT FORMAT \u2014 return ONLY one valid JSON object matching this JSON Schema, with no markdown fences and no commentary:

${JSON.stringify(AUDIT_SCHEMA, null, 2)}`.trim();
}

const DIFF_SYSTEM_INSTRUCTION = `You are ClauseGuard AI's revision verifier. You receive the full text of a REVISED contract (v2) plus the clause findings from a previous audit of the original (v1). Your job is to determine, clause by clause, whether the counterparty actually fixed each flagged clause, left it unresolved, made it worse, or deleted it entirely \u2014 and whether the revision smuggled in NEW predatory language.

OUTPUT RULES:
1. Return ONLY valid JSON matching the JSON Schema at the end of this instruction. No markdown fences, no commentary.
2. "extractedFullText" MUST contain the complete readable text of the revised contract, copied verbatim from the provided text \u2014 do not retype or summarize it.
3. Every revision's "exactQuote" MUST be a verbatim, contiguous substring copied character-for-character from "extractedFullText" (the revised text), preserving punctuation and capitalization exactly. If a clause was removed and no replacement exists, use the closest adjacent sentence and say so in "explanation".
4. Every original finding id must appear exactly once in "revisions". "originalFindingId" must match the provided id values ("clause-1", "clause-2", ...).
5. status values: "fixed" (predatory term genuinely removed or neutralized), "partially_fixed" (improved but residual risk), "unresolved" (substantively unchanged), "worsened" (terms got harsher), "removed" (clause deleted; judge the net effect in "explanation").
6. "newFindings" contains only genuinely NEW predatory or risky clauses introduced in v2 that map to no original finding, using the same clause shape (ids "new-1", "new-2", ... and verbatim exactQuote from the revised text).
7. "overallRiskScore" is the revised document's 0-100 risk score (calibrated the same way as the original audit). Verdict mapping: 75-100 => "HIGH RISK \u2014 DO NOT SIGN AS-IS", 45-74 => "MODERATE RISK \u2014 NEGOTIATE KEY CLAUSES", 0-44 => "LOW RISK \u2014 STANDARD TERMS". "overallChange" compares it against the original overall risk score provided in the prompt.
8. Severity rules: "high" = riskScore 70-100, "moderate" = 35-69, "safe" = 0-34.

OUTPUT FORMAT \u2014 return ONLY one valid JSON object matching this JSON Schema, with no markdown fences and no commentary:

${JSON.stringify(DIFF_SCHEMA, null, 2)}`;

const SEVERITIES: Severity[] = ["high", "moderate", "safe"];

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

function coercePriority(value: unknown, riskScore: number): FindingPriority {
  if (
    typeof value === "string" &&
    FINDING_PRIORITIES.includes(value as FindingPriority)
  ) {
    return value as FindingPriority;
  }
  if (riskScore >= 75) return "critical";
  if (riskScore >= 35) return "important";
  return "consider";
}

function coerceVerdict(value: unknown, overallRiskScore: number): Verdict {
  if (typeof value === "string" && VERDICTS.includes(value as Verdict)) {
    return value as Verdict;
  }
  if (overallRiskScore >= 75) return "HIGH RISK \u2014 DO NOT SIGN AS-IS";
  if (overallRiskScore >= 45) return "MODERATE RISK \u2014 NEGOTIATE KEY CLAUSES";
  return "LOW RISK \u2014 STANDARD TERMS";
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
  payload = payload.replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, "");
  if (payload.startsWith("```")) {
    payload = payload
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/```\s*$/, "");
  }
  const firstBrace = payload.indexOf("{");
  const lastBrace = payload.lastIndexOf("}");
  if (firstBrace > 0 || (lastBrace !== -1 && lastBrace < payload.length - 1)) {
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      payload = payload.slice(firstBrace, lastBrace + 1);
    }
  }
  try {
    const parsed: unknown = JSON.parse(payload);
    if (typeof parsed !== "object" || parsed === null) {
      throw new Error("Response is not a JSON object.");
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    throw new ProviderError(
      "INVALID_RESPONSE",
      `The model returned malformed JSON: ${
        error instanceof Error ? error.message : "unknown parse error"
      }`,
      502
    );
  }
}

function groundClauseQuotes(
  clauses: ClauseFinding[],
  extractedFullText: string
): ClauseFinding[] {
  if (!extractedFullText) return clauses;
  return clauses.map((clause) => {
    if (!clause.exactQuote.trim()) return clause;
    return findQuoteRange(extractedFullText, clause.exactQuote)
      ? clause
      : { ...clause, exactQuote: "" };
  });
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
    extractedInsuranceClause: string | null;
    extractedFullText: string;
  }
): ContractAuditReport {
  const calibratedClauses: ClauseFinding[] = clauses.map((clause, idx) => {
    const score = clampScore(clause.riskScore, 0);
    const severity: Severity =
      score >= 70 ? "high" : score >= 35 ? "moderate" : "safe";
    const priority: FindingPriority =
      severity === "high" ? "critical" : severity === "moderate" ? "important" : "consider";
    return {
      ...clause,
      id: clause.id || `clause-${idx + 1}`,
      riskScore: score,
      severity,
      priority,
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
    overallRiskScore = clamp(Math.min(overallRiskScore, blended), 0, 44);
  } else if (highCount === 1) {
    const blended = Math.round(avgScore * 0.55 + maxClauseScore * 0.45);
    overallRiskScore = clamp(
      Math.min(overallRiskScore, Math.max(45, blended)),
      45,
      74
    );
  } else {
    const blended = Math.round(avgScore * 0.35 + maxClauseScore * 0.65);
    overallRiskScore = clamp(Math.max(75, blended), 75, 96);
  }

  const verdict = coerceVerdict(verdictRaw, overallRiskScore);

  return {
    ...base,
    presetUsed,
    signerRoleUsed: signerRole,
    overallRiskScore,
    verdict,
    clauses: groundClauseQuotes(calibratedClauses, base.extractedFullText),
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
      priority: coercePriority(item.priority, riskScore),
      riskScore,
      exactQuote: typeof item.exactQuote === "string" ? item.exactQuote : "",
      pageReference: requireString(item.pageReference, "Unpaged"),
      plainEnglishExplanation: requireString(
        item.plainEnglishExplanation,
        "No explanation provided."
      ),
      whyItMatters: requireString(
        item.whyItMatters,
        requireString(item.plainEnglishExplanation, "No impact note provided.")
      ),
      worstCaseScenario: requireString(
        item.worstCaseScenario,
        "No worst-case scenario provided."
      ),
      counterProposalRedline: requireString(
        item.counterProposalRedline,
        "No counter-proposal provided."
      ),
      counterProposalSection: requireString(
        item.counterProposalSection,
        "See the flagged clause in the contract"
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
      extractedInsuranceClause:
        typeof data.extractedInsuranceClause === "string" &&
        data.extractedInsuranceClause.trim().length > 0
          ? data.extractedInsuranceClause
          : null,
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
      priority:
        riskScore >= 75 ? "critical" : riskScore >= 35 ? "important" : "consider",
      riskScore,
      exactQuote: typeof item.exactQuote === "string" ? item.exactQuote : "",
      pageReference: requireString(item.pageReference, "Unpaged"),
      plainEnglishExplanation: requireString(
        item.plainEnglishExplanation,
        "No explanation provided."
      ),
      whyItMatters: requireString(
        item.whyItMatters,
        requireString(item.plainEnglishExplanation, "No impact note provided.")
      ),
      worstCaseScenario: requireString(
        item.worstCaseScenario,
        "No worst-case scenario provided."
      ),
      counterProposalRedline: requireString(
        item.counterProposalRedline,
        "No counter-proposal provided."
      ),
      counterProposalSection: requireString(
        item.counterProposalSection,
        "See the flagged clause in the contract"
      ),
      negotiationTip: requireString(item.negotiationTip, "No tip provided."),
    };
  });

  return {
    overallRiskScore,
    verdict: coerceVerdict(data.verdict, overallRiskScore),
    overallChange,
    summary: requireString(data.summary, "No summary returned."),
    revisions: groundClauseQuotes(revisions as unknown as ClauseFinding[], requireString(data.extractedFullText, "")) as unknown as ClauseRevision[],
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
  fileName?: string;
}

export async function analyzeContract(
  input: AnalyzeContractInput
): Promise<ContractAuditReport> {
  const signerRole = normalizeSignerRole(input.signerRole);
  const preset = normalizeContractPreset(input.preset);
  const trimmedText = input.contractText?.trim() ?? "";

  if (!trimmedText) {
    throw new ProviderError(
      "UPSTREAM_ERROR",
      "Provide contract text to analyze.",
      400
    );
  }

  const userPrompt = [
    input.fileName ? `Document Filename: ${input.fileName}` : null,
    `Contract Text:\n${trimmedText}`,
    'Audit this agreement thoroughly from the active signer role\'s perspective and return ONLY the JSON object. Every "exactQuote" must be a verbatim substring of the contract text (and of "extractedFullText").',
  ]
    .filter(Boolean)
    .join("\n\n");

  const { text: rawJsonText, modelUsed } = await chatCompletionJson({
    systemInstruction: buildSystemInstruction(signerRole, preset),
    userPrompt,
  });

  return parseAuditReport(rawJsonText, preset, signerRole, modelUsed);
}

interface DiffInput {
  originalReport: ContractAuditReport;
  revisedText?: string;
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

The REVISED contract (v2) text${input.revisedFileName ? ` (file: ${input.revisedFileName})` : ""}:

<revised-contract>
${input.revisedText ?? ""}
</revised-contract>

Verify every original finding against the revised text. Every revision "exactQuote" must be a verbatim substring of the revised text ("extractedFullText"). Also surface genuinely new predatory clauses in "newFindings". Return ONLY the JSON object.`;

  const { text: rawJsonText, modelUsed } = await chatCompletionJson({
    systemInstruction,
    userPrompt,
  });

  return parseDiffReport(rawJsonText, modelUsed, originalReport.overallRiskScore);
}
