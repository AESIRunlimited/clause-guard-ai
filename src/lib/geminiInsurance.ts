import { Type, type Part, type Schema } from "@google/genai";
import {
  FALLBACK_MODEL,
  MAX_OUTPUT_TOKENS,
  PRIMARY_MODEL,
  UPSTREAM_TIMEOUT_MS,
  GeminiError,
  clampScore,
  getGeminiClient,
  isRetriableError,
  isTimeoutError,
  parseJson,
  requireString,
  stringArray,
  toGeminiError,
  upstreamTimeoutError,
} from "@/lib/gemini";
import { findQuoteRange } from "@/lib/highlight";
import {
  COVERAGE_AREAS,
  GAP_PRIORITIES,
  GAP_VERDICTS,
  type CoverageArea,
  type CoverageAreaScore,
  type GapFinding,
  type GapPriority,
  type GapVerdict,
  type InsuranceGapReport,
} from "@/types/insurance";

export const INSURANCE_SYSTEM_INSTRUCTION = `
You are ClauseGuard AI's Insurance Gap Finder, a precise coverage-analysis engine. You receive an insurance policy (often just the declarations/dec page) and return structured JSON matching the response schema, showing where the policyholder may be under-protected in plain language.

MISSION:
- Read the policy carefully: coverage limits, deductibles, exclusions, endorsements, settlement terms (actual cash value vs replacement cost), special sub-limits, and any coverage lines the insured explicitly REJECTED, DECLINED, or ELECTED OUT (common on application forms and dec pages).
- Explain every finding in plain language a non-expert can act on, and compare each limit against typical recommended ranges and industry standards.

REFERENCE RANGES for "industryBenchmark" (tune to the policy type found; adjust for jurisdiction and asset profile, and say so when the standard differs):
- Homeowners personal liability: commonly recommended $300k-$500k; a $1M umbrella is standard once assets exceed liability limits.
- Medical payments to others (homeowners): commonly $5,000-$10,000.
- Deductibles: flat $500-$2,500 or 1%-2% of dwelling coverage is typical; percentage wind/hail deductibles of 2%+ are a known cost-shifter.
- Settlement basis: replacement cost is preferred; actual-cash-value (ACV) roof/contents settlement is a gap worth flagging.
- Water/sewer back-up endorsement: commonly $10,000-$25,000.
- Jewelry/watches/furs: policies commonly sub-limit to $1,500-$2,500 per item; scheduling is recommended above that.
- Loss of use: 20%+ of Coverage A is typical.
- Auto liability: 100/300/100 (bodily injury/property damage) is a commonly recommended minimum.
- Business pursuits at home: needs a separate endorsement or BOP.

SCORING RULES (higher = better protected):
1. "coverageScores" must contain exactly 3 entries, one per area:
   - "liability": bodily injury/property damage limits, medical payments, umbrella, legal defense.
   - "protections": dwelling/property coverage, perils covered, deductibles, settlement basis, loss of use.
   - "extras": endorsements and add-ons (water backup, scheduled items, identity theft, equipment breakdown, etc.).
   - Each score is an integer 0-100 where 100 = fully aligned with recommended standards, 50 = meaningful but fixable gaps, 0 = dangerously exposed.
2. "overallCoverageScore" is an integer 0-100 (higher = better). Verdict mapping:
   - 75-100 => "WELL COVERED"
   - 50-74 => "MODERATE GAPS"
   - 0-49 => "SIGNIFICANT GAPS"
   Calibrate honestly: a policy with 2-3 critical gaps should land in 30-55, not near zero.

FINDINGS RULES:
1. Return between 3 and 8 findings, ranked by importance: "critical" (likely to cause serious uncovered loss soon), "important" (real exposure worth fixing at renewal), "consider" (optimization or optional endorsement).
2. "priority" must match real impact — do not inflate everything to "critical".
3. "exactQuote" MUST be a verbatim, contiguous substring copied character-for-character from "extractedFullText", preserving punctuation and capitalization. Keep quotes under 200 characters and quote the exact limit, deductible, exclusion, or election sentence — never paraphrase, and never splice non-adjacent sentences.
4. "extractedFullText" is the complete readable text of the policy. If a PDF is attached, transcribe its full text, preserving original page order and headings. If page markers (e.g., "Page 1 of 3") appear, keep them in the transcription. If policy text was pasted directly, copy it into "extractedFullText" verbatim instead of retyping it.
5. "pageReference" names where the quote lives, e.g. "Page 2 — Section II, Liability Coverages". Use page numbers that actually appear in the document. If the text has no page numbers (pasted text), use "Unpaged — <nearest section or heading>".
6. "isRejectedCoverage" is true only when the text shows the coverage was explicitly rejected, declined, refused, or "elected not to purchase". "coverageStatusLabel" is a short tag: "Excluded", "Rejected", "Capped", "Below standard", "Sub-limited", "ACV only", etc.
7. "industryBenchmark" states the typical recommended range or standard for this coverage, using the REFERENCE RANGES above and adjusting to the policy type.
8. "counterProposal" is copy-ready wording the policyholder can send to their agent, and "counterProposalSection" names the policy section or endorsement to amend (e.g., "Section II — add Endorsement HO-0490 water back-up").
9. "rejectedCoverages" lists the names of every explicitly rejected/declined coverage line found (empty array if none).
10. "id" values are "gap-1", "gap-2", ... ordered critical first, then important, then consider.
11. If the document is not an insurance policy or is too short to analyze, still return the schema with a low finding count and explain in "executiveSummary".
12. This is coverage-gap analysis, not contract negotiation coaching: keep advice practical, factual, and non-alarmist.
13. BREVITY: "plainEnglishExplanation" and "whyItMatters" are at most 2 sentences each; "agentQuestion" is a single question; "counterProposal" is at most 4 sentences. Shorter, precise output is faster and more reliable.`.trim();

const coverageAreaSchema: Schema = {
  type: Type.STRING,
  enum: [...COVERAGE_AREAS],
};

const gapPrioritySchema: Schema = {
  type: Type.STRING,
  enum: [...GAP_PRIORITIES],
};

const gapVerdictSchema: Schema = {
  type: Type.STRING,
  enum: [...GAP_VERDICTS],
};

const coverageAreaScoreSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    area: coverageAreaSchema,
    score: { type: Type.INTEGER },
    summary: { type: Type.STRING },
  },
  required: ["area", "score", "summary"],
};

const gapFindingSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    id: { type: Type.STRING },
    gapTitle: { type: Type.STRING },
    priority: gapPrioritySchema,
    coverageArea: coverageAreaSchema,
    exactQuote: { type: Type.STRING },
    pageReference: { type: Type.STRING },
    plainEnglishExplanation: { type: Type.STRING },
    whyItMatters: { type: Type.STRING },
    agentQuestion: { type: Type.STRING },
    industryBenchmark: { type: Type.STRING },
    isRejectedCoverage: { type: Type.BOOLEAN },
    coverageStatusLabel: { type: Type.STRING },
    counterProposal: { type: Type.STRING },
    counterProposalSection: { type: Type.STRING },
  },
  required: [
    "id",
    "gapTitle",
    "priority",
    "coverageArea",
    "exactQuote",
    "pageReference",
    "plainEnglishExplanation",
    "whyItMatters",
    "agentQuestion",
    "industryBenchmark",
    "isRejectedCoverage",
    "coverageStatusLabel",
    "counterProposal",
    "counterProposalSection",
  ],
};

export const INSURANCE_GAP_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    policyTitle: { type: Type.STRING },
    policyType: { type: Type.STRING },
    insurer: { type: Type.STRING },
    overallCoverageScore: { type: Type.INTEGER },
    verdict: gapVerdictSchema,
    executiveSummary: { type: Type.STRING },
    coverageScores: {
      type: Type.ARRAY,
      items: coverageAreaScoreSchema,
    },
    rejectedCoverages: { type: Type.ARRAY, items: { type: Type.STRING } },
    extractedFullText: { type: Type.STRING },
    findings: { type: Type.ARRAY, items: gapFindingSchema },
  },
  required: [
    "policyTitle",
    "policyType",
    "insurer",
    "overallCoverageScore",
    "verdict",
    "executiveSummary",
    "coverageScores",
    "rejectedCoverages",
    "extractedFullText",
    "findings",
  ],
};

const PRIORITY_ORDER: GapPriority[] = ["critical", "important", "consider"];

function coerceCoverageArea(value: unknown): CoverageArea {
  if (
    typeof value === "string" &&
    COVERAGE_AREAS.includes(value as CoverageArea)
  ) {
    return value as CoverageArea;
  }
  return "protections";
}

function coercePriority(value: unknown): GapPriority {
  if (
    typeof value === "string" &&
    GAP_PRIORITIES.includes(value as GapPriority)
  ) {
    return value as GapPriority;
  }
  return "consider";
}

function coerceVerdict(value: unknown, overallCoverageScore: number): GapVerdict {
  if (
    typeof value === "string" &&
    GAP_VERDICTS.includes(value as GapVerdict)
  ) {
    return value as GapVerdict;
  }
  if (overallCoverageScore >= 75) return "WELL COVERED";
  if (overallCoverageScore >= 50) return "MODERATE GAPS";
  return "SIGNIFICANT GAPS";
}

function buildCoverageScores(
  raw: unknown,
  overallScore: number
): CoverageAreaScore[] {
  const entries = Array.isArray(raw) ? raw : [];
  const byArea = new Map<CoverageArea, CoverageAreaScore>();
  for (const entry of entries) {
    const item = (entry ?? {}) as Record<string, unknown>;
    const area = coerceCoverageArea(item.area);
    if (byArea.has(area)) continue;
    byArea.set(area, {
      area,
      score: clampScore(item.score, overallScore),
      summary: requireString(item.summary, "No summary provided."),
    });
  }
  for (const area of COVERAGE_AREAS) {
    if (!byArea.has(area)) {
      byArea.set(area, {
        area,
        score: overallScore,
        summary: "No area summary was returned by the model.",
      });
    }
  }
  return COVERAGE_AREAS.map(
    (area) => byArea.get(area) as CoverageAreaScore
  );
}

function groundExactQuotes(findings: GapFinding[], extractedFullText: string): GapFinding[] {
  if (!extractedFullText) return findings;
  return findings.map((finding) => {
    if (!finding.exactQuote.trim()) return finding;
    return findQuoteRange(extractedFullText, finding.exactQuote)
      ? finding
      : { ...finding, exactQuote: "" };
  });
}

function parseGapReport(raw: string, modelUsed: string): InsuranceGapReport {
  const data = parseJson(raw);
  const overallCoverageScore = clampScore(data.overallCoverageScore, 50);

  const findingsRaw = Array.isArray(data.findings) ? data.findings : [];
  const findings: GapFinding[] = findingsRaw.map((entry, index) => {
    const item = (entry ?? {}) as Record<string, unknown>;
    return {
      id: requireString(item.id, `gap-${index + 1}`),
      gapTitle: requireString(item.gapTitle, `Gap ${index + 1}`),
      priority: coercePriority(item.priority),
      coverageArea: coerceCoverageArea(item.coverageArea),
      exactQuote: typeof item.exactQuote === "string" ? item.exactQuote : "",
      pageReference: requireString(item.pageReference, "Unpaged"),
      plainEnglishExplanation: requireString(
        item.plainEnglishExplanation,
        "No explanation provided."
      ),
      whyItMatters: requireString(item.whyItMatters, "No impact note provided."),
      agentQuestion: requireString(
        item.agentQuestion,
        "No agent question provided."
      ),
      industryBenchmark: requireString(
        item.industryBenchmark,
        "No benchmark provided."
      ),
      isRejectedCoverage: item.isRejectedCoverage === true,
      coverageStatusLabel: requireString(
        item.coverageStatusLabel,
        "Gap identified"
      ),
      counterProposal: requireString(
        item.counterProposal,
        "No counter-proposal provided."
      ),
      counterProposalSection: requireString(
        item.counterProposalSection,
        "Ask your agent which endorsement applies"
      ),
    };
  });

  findings.sort((a, b) => {
    const priorityDiff =
      PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority);
    return priorityDiff;
  });

  const extractedFullText = requireString(data.extractedFullText, "");

  return {
    policyTitle: requireString(data.policyTitle, "Untitled Policy"),
    policyType: requireString(data.policyType, "Insurance Policy"),
    insurer: requireString(data.insurer, "Unknown insurer"),
    overallCoverageScore,
    verdict: coerceVerdict(data.verdict, overallCoverageScore),
    executiveSummary: requireString(
      data.executiveSummary,
      "No executive summary was returned."
    ),
    coverageScores: buildCoverageScores(data.coverageScores, overallCoverageScore),
    rejectedCoverages: stringArray(data.rejectedCoverages),
    extractedFullText,
    findings: groundExactQuotes(findings, extractedFullText),
    analyzedAt: new Date().toISOString(),
    modelUsed,
  };
}

interface InsuranceScanInput {
  policyText?: string;
  pdfBase64?: string;
  fileName?: string;
}

export async function findInsuranceGaps(
  input: InsuranceScanInput
): Promise<InsuranceGapReport> {
  const trimmedText = input.policyText?.trim() ?? "";
  const pdfBase64 = input.pdfBase64?.trim() ?? "";

  if (!trimmedText && !pdfBase64) {
    throw new GeminiError(
      "UPSTREAM_ERROR",
      "Provide either policy text or a PDF file to scan.",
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
    trimmedText ? `Policy Text:\n${trimmedText}` : null,
    'Scan this insurance policy for coverage gaps and return valid JSON matching the schema. Every "exactQuote" must be a verbatim substring of the policy text (and of "extractedFullText"). Explicitly detect rejected/declined coverage elections and compare each limit against typical recommended ranges.',
  ]
    .filter(Boolean)
    .join("\n\n");

  parts.push({ text: promptBody });

  const config = {
    systemInstruction: INSURANCE_SYSTEM_INSTRUCTION,
    responseMimeType: "application/json",
    responseSchema: INSURANCE_GAP_SCHEMA,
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
      throw isTimeoutError(fallbackError)
        ? upstreamTimeoutError()
        : toGeminiError(fallbackError);
    }
  }

  if (!rawJsonText || rawJsonText.trim().length === 0) {
    throw new GeminiError(
      "INVALID_RESPONSE",
      "Gemini returned an empty response.",
      502
    );
  }

  return parseGapReport(rawJsonText, modelUsed);
}
