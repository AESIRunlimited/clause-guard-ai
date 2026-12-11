import { chatCompletionJson } from "@/lib/aiProvider";
import { ProviderError } from "@/lib/providerError";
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

DOMAIN GUARDRAILS (enforce strict domain separation; mislabeling a coverage's function is a failure):
1. Personal Auto:
   - Part A (Liability): standard benchmark is $100,000/$300,000/$100,000 (100/300/100). Flag state-minimum limits (e.g., 15/30/5 or 25/50/15) as "critical".
   - Part B (Medical Payments / MedPay) & PIP: covers THE NAMED INSURED AND THEIR PASSENGERS regardless of fault. NEVER describe Auto MedPay as covering "injuries to others" (that is Homeowners Coverage F). Benchmark: $5,000-$10,000 per person.
   - Part C (UM/UIM): protects the insured when hit by an uninsured/underinsured driver. Recommended UM/UIM limits MUST match recommended Part A liability limits ($100,000/$300,000) \u2014 never recommend $25k UM/UIM alongside $100k/$300k liability.
   - Part D & cross-field traps: standard deductible benchmark is $500-$1,000; flag deductibles of $1,500+ as "important" (or "critical" if paired with low liability or no UM property damage). LIENHOLDER + NO GAP TRAP: if a Lienholder/Loss Payee is listed AND Gap/Loan-Lease Payoff is NOT PURCHASED or REJECTED, flag as "important" under "protections" (ACV payout risk on a financed vehicle). Flag permissive-user/unlisted-resident step-down clauses (e.g., household residents age 15+ reduced to state minimums) and rideshare/delivery exclusions.
2. Homeowners / Property:
   - Valuation traps: flag Actual Cash Value (ACV) on Roof Surfacing or Coverage C Personal Property as "critical" or "important" vs the industry standard of Replacement Cost Value (RCV). Calculate roof-age depreciation exposure if the roof year is listed.
   - Coverage E (Personal Liability): benchmark $300,000-$500,000; flag $100,000 as "important" or "critical".
   - Exclusions & sub-limits: flag REJECTED/EXCLUDED Water Backup & Sump Discharge, Ordinance or Law (standard: 10%-25% of Coverage A), low jewelry/theft sub-limits ($1,500-$2,500), percentage wind/hail deductibles (2%+), and home-business exclusions.
3. Commercial / Businessowners (BOP):
   - General Liability: benchmark $1,000,000 Each Occurrence / $2,000,000 General Aggregate, plus Blanket Additional Insured and Waiver of Subrogation.
   - Professional & cyber gaps: for tech, consulting, or service businesses, flag excluded Errors & Omissions (E&O/Professional Liability), rejected Cyber Liability, and rejected Hired & Non-Owned Auto (HNOA) as "critical".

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
2. "overallCoverageScore" is an integer 0-100 (higher = better) computed as the exact average of the three area scores, rounded: Math.round((liability + protections + extras) / 3). Verdict mapping:
   - 80-100 => "STRONG COVERAGE"
   - 60-79 => "MODERATE GAPS"
   - 40-59 => "SIGNIFICANT GAPS"
   - 0-39 => "CRITICAL EXPOSURE"
   Calibrate honestly: a policy with 2-3 critical gaps should land in the 40s, not near zero.
3. "policyType" MUST be one of: "Personal Auto", "Homeowners", "Renters", "Commercial BOP / General Liability", "Umbrella", or "Other" \u2014 detect it from the declarations page before applying the domain guardrails.
4. "rejectedCoverages" must list EVERY coverage marked REJECTED, DECLINED, or EXCLUDED on the declarations page (do not silently omit any); note NOT PURCHASED / NOT INCLUDED items in "findings" when material.

FINDINGS RULES:
1. Return between 3 and 8 findings, ranked by importance: "critical" (likely to cause serious uncovered loss soon), "important" (real exposure worth fixing at renewal), "consider" (optimization or optional endorsement).
2. "priority" must match real impact — do not inflate everything to "critical".
3. "exactQuote" MUST be a verbatim, contiguous substring copied character-for-character from "extractedFullText", preserving punctuation and capitalization. Keep quotes under 200 characters and quote the exact limit, deductible, exclusion, or election sentence — never paraphrase, and never splice non-adjacent sentences.
4. "extractedFullText" is the complete readable text of the policy, copied verbatim from the provided text — do not retype, summarize, or reformat it. Keep any page markers (e.g., "--- Page 1 of 3 ---") intact.
5. "pageReference" names where the quote lives, e.g. "Page 2 — Section II, Liability Coverages". Use page numbers that actually appear in the document. If the text has no page numbers (pasted text), use "Unpaged — <nearest section or heading>".
6. "isRejectedCoverage" is true only when the text shows the coverage was explicitly rejected, declined, refused, or "elected not to purchase". "coverageStatusLabel" is a short tag: "Excluded", "Rejected", "Capped", "Below standard", "Sub-limited", "ACV only", etc.
7. "industryBenchmark" states the typical recommended range or standard for this coverage, using the REFERENCE RANGES above and adjusting to the policy type.
8. "counterProposal" is copy-ready wording the policyholder can send to their agent, and "counterProposalSection" names the policy section or endorsement to amend (e.g., "Section II — add Endorsement HO-0490 water back-up").
9. "rejectedCoverages" lists the names of every explicitly rejected/declined coverage line found (empty array if none).
10. "id" values are "gap-1", "gap-2", ... ordered critical first, then important, then consider.
11. If the document is not an insurance policy or is too short to analyze, still return the schema with a low finding count and explain in "executiveSummary".
12. This is coverage-gap analysis, not contract negotiation coaching: keep advice practical, factual, and non-alarmist.
13. BREVITY: "plainEnglishExplanation" and "whyItMatters" are at most 2 sentences each; "agentQuestion" is a single question; "counterProposal" is at most 4 sentences. Shorter, precise output is faster and more reliable.

OUTPUT FORMAT — return ONLY one valid JSON object matching this JSON Schema, with no markdown fences and no commentary:

__SCHEMA_JSON__`.trim();

const INSURANCE_GAP_SCHEMA: Record<string, unknown> = {
  type: "object",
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
  properties: {
    policyTitle: { type: "string" },
    policyType: { type: "string" },
    insurer: { type: "string" },
    overallCoverageScore: { type: "integer", minimum: 0, maximum: 100 },
    verdict: { type: "string", enum: [...GAP_VERDICTS] },
    executiveSummary: { type: "string" },
    coverageScores: {
      type: "array",
      items: {
        type: "object",
        required: ["area", "score", "summary"],
        properties: {
          area: { type: "string", enum: [...COVERAGE_AREAS] },
          score: { type: "integer", minimum: 0, maximum: 100 },
          summary: { type: "string" },
        },
      },
    },
    rejectedCoverages: { type: "array", items: { type: "string" } },
    extractedFullText: { type: "string" },
    findings: {
      type: "array",
      items: {
        type: "object",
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
        properties: {
          id: { type: "string" },
          gapTitle: { type: "string" },
          priority: { type: "string", enum: [...GAP_PRIORITIES] },
          coverageArea: { type: "string", enum: [...COVERAGE_AREAS] },
          exactQuote: { type: "string" },
          pageReference: { type: "string" },
          plainEnglishExplanation: { type: "string" },
          whyItMatters: { type: "string" },
          agentQuestion: { type: "string" },
          industryBenchmark: { type: "string" },
          isRejectedCoverage: { type: "boolean" },
          coverageStatusLabel: { type: "string" },
          counterProposal: { type: "string" },
          counterProposalSection: { type: "string" },
        },
      },
    },
  },
};

function buildInsuranceSystemInstruction(): string {
  return INSURANCE_SYSTEM_INSTRUCTION.replace(
    "__SCHEMA_JSON__",
    JSON.stringify(INSURANCE_GAP_SCHEMA, null, 2)
  );
}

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
  if (overallCoverageScore >= 80) return "STRONG COVERAGE";
  if (overallCoverageScore >= 60) return "MODERATE GAPS";
  if (overallCoverageScore >= 40) return "SIGNIFICANT GAPS";
  return "CRITICAL EXPOSURE";
}

function clampScore(value: unknown, fallback: number): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(100, Math.max(0, Math.round(num)));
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
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    payload = payload.slice(firstBrace, lastBrace + 1);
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

function groundExactQuotes(
  findings: GapFinding[],
  extractedFullText: string
): GapFinding[] {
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

  const coverageScores = buildCoverageScores(data.coverageScores, overallCoverageScore);
  const areaSum = coverageScores.reduce((sum, area) => sum + area.score, 0);
  const deterministicOverall =
    coverageScores.length > 0
      ? Math.min(100, Math.max(0, Math.round(areaSum / coverageScores.length)))
      : overallCoverageScore;

  return {
    policyTitle: requireString(data.policyTitle, "Untitled Policy"),
    policyType: requireString(data.policyType, "Insurance Policy"),
    insurer: requireString(data.insurer, "Unknown insurer"),
    overallCoverageScore: deterministicOverall,
    verdict: coerceVerdict(data.verdict, deterministicOverall),
    executiveSummary: requireString(
      data.executiveSummary,
      "No executive summary was returned."
    ),
    coverageScores,
    rejectedCoverages: stringArray(data.rejectedCoverages),
    extractedFullText,
    findings: groundExactQuotes(findings, extractedFullText),
    analyzedAt: new Date().toISOString(),
    modelUsed,
  };
}

interface InsuranceScanInput {
  policyText?: string;
  fileName?: string;
}

export async function findInsuranceGaps(
  input: InsuranceScanInput
): Promise<InsuranceGapReport> {
  const trimmedText = input.policyText?.trim() ?? "";

  if (!trimmedText) {
    throw new ProviderError(
      "UPSTREAM_ERROR",
      "Provide policy text to scan.",
      400
    );
  }

  const userPrompt = [
    input.fileName ? `Document Filename: ${input.fileName}` : null,
    `Policy Text:\n${trimmedText}`,
    'Scan this insurance policy for coverage gaps and return ONLY the JSON object. Every "exactQuote" must be a verbatim substring of the policy text (and of "extractedFullText"). Explicitly detect rejected/declined coverage elections and compare each limit against typical recommended ranges.',
  ]
    .filter(Boolean)
    .join("\n\n");

  const { text: rawJsonText, modelUsed } = await chatCompletionJson({
    systemInstruction: buildInsuranceSystemInstruction(),
    userPrompt,
  });

  return parseGapReport(rawJsonText, modelUsed);
}
