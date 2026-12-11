import { chatCompletionJson } from "@/lib/aiProvider";
import { ProviderError } from "@/lib/providerError";
import { findQuoteRange } from "@/lib/highlight";
import {
  COMPLIANCE_STATUSES,
  COMPLIANCE_WEIGHTS,
  type ComplianceRequirement,
  type ComplianceStatus,
  type CrosscheckReport,
  type CrosscheckVerdict,
} from "@/types/crosscheck";

const CROSSCHECK_SCHEMA: Record<string, unknown> = {
  type: "object",
  required: [
    "contractTitle",
    "policyTitle",
    "policyType",
    "summary",
    "extractedContractText",
    "extractedPolicyText",
    "requirementsMatrix",
  ],
  properties: {
    contractTitle: { type: "string" },
    policyTitle: { type: "string" },
    policyType: { type: "string" },
    summary: { type: "string" },
    extractedContractText: { type: "string" },
    extractedPolicyText: { type: "string" },
    requirementsMatrix: {
      type: "array",
      items: {
        type: "object",
        required: [
          "id",
          "coverageType",
          "status",
          "severity",
          "contractRequirement",
          "contractQuote",
          "contractSection",
          "policyActual",
          "policyQuote",
          "policyPageReference",
          "remediationOptions",
        ],
        properties: {
          id: { type: "string" },
          coverageType: { type: "string" },
          status: { type: "string", enum: [...COMPLIANCE_STATUSES] },
          severity: { type: "string", enum: ["critical", "important", "consider"] },
          contractRequirement: { type: "string" },
          contractQuote: { type: "string" },
          contractSection: { type: "string" },
          policyActual: { type: "string" },
          policyQuote: { type: "string" },
          policyPageReference: { type: "string" },
          remediationOptions: {
            type: "object",
            required: ["fixPolicyWithBroker", "redlineContractClause"],
            properties: {
              fixPolicyWithBroker: { type: "string" },
              redlineContractClause: { type: "string" },
            },
          },
        },
      },
    },
  },
};

function buildCrosscheckSystemInstruction(): string {
  return `You are ClauseGuard AI's Contract-to-Policy Compliance Auditor. You receive a CONTRACT (containing mandatory insurance requirements) and an INSURANCE POLICY (declarations page and/or full text). Compare the contract's insurance mandates against the policy's actual coverages and limits, and return structured JSON matching the response schema.

EVALUATION & SCORING RULES:
1. Decompose every mandate: break the contract's insurance clause into discrete line-item requirements: policy types (CGL, Tech E&O, Cyber, Workers' Comp, HNOA, Umbrella), dollar limits (Each Occurrence, General Aggregate, Per Claim, Combined Single Limit), required endorsements (Additional Insured, Primary and Non-Contributory, Waiver of Subrogation, Notice of Cancellation), and deductible caps.
2. Strict status assignment:
   - "PASS": policy limit meets or exceeds the contract requirement AND the coverage/endorsement is active.
   - "FAIL_LIMIT_SHORTFALL": coverage exists, but policy dollar limits are below contract minimums.
   - "FAIL_MISSING_OR_EXCLUDED": the policy marks the coverage/endorsement as REJECTED, EXCLUDED, NOT INCLUDED, or NOT PURCHASED, or the policy omits it entirely.
   - "WARN_UNVERIFIED": the requirement cannot be confirmed from a declarations page alone without full endorsement forms.
3. Dual remediation: for every FAIL_* or WARN_* item, provide BOTH:
   - "fixPolicyWithBroker": the exact endorsement or limit increase to request from the insurance broker (name the endorsement form or limit).
   - "redlineContractClause": a fallback contract redline lowering the requirement or waiving the endorsement to match the existing policy.
4. Do NOT compute "complianceScore" yourself; it is derived deterministically from the statuses (PASS = 1.0, WARN_UNVERIFIED = 0.5, FAIL_LIMIT_SHORTFALL = 0.25, FAIL_MISSING_OR_EXCLUDED = 0.0).

GROUNDING, CITATION & ANTI-HALLUCINATION:
- "extractedContractText" and "extractedPolicyText" are the two provided texts copied verbatim (with any "--- Page X of Y ---" markers kept intact) \u2014 do not retype, summarize, or reformat them.
- "contractQuote" MUST be a verbatim, contiguous substring of "extractedContractText"; "policyQuote" MUST be a verbatim, contiguous substring of "extractedPolicyText". Preserve punctuation and casing exactly; keep quotes under 200 characters.
- Cite ONLY exact Part/Section/Coverage/Endorsement labels present in the source documents for "contractSection" and "policyPageReference". NEVER invent generic labels. Track page markers strictly and cite the exact page where each policy quote appears; if the policy text has no page markers, use "Unpaged \u2014 <nearest heading>".
- Zero fabrication: never invent dollar limits, endorsements, or clauses not explicitly stated in the documents. When the policy is silent on a mandated coverage, use status FAIL_MISSING_OR_EXCLUDED with an empty "policyQuote" and a "policyActual" that says the policy does not show the coverage.
- "severity": "critical" for mandated coverages/limits the signer cannot safely proceed without (e.g., missing CGL, missing Additional Insured when the counterparty requires it), "important" for real shortfalls, "consider" for minor or ambiguous items.
- Return between 2 and 15 requirements; "id" values are "req-1", "req-2", ... If either document lacks any insurance mandate or coverage information, return a minimal matrix and explain in "summary".

OUTPUT FORMAT \u2014 return ONLY one valid JSON object matching this JSON Schema, with no markdown fences and no commentary:

${JSON.stringify(CROSSCHECK_SCHEMA, null, 2)}`.trim();
}

const SEVERITY_ORDER = ["critical", "important", "consider"] as const;

function coerceStatus(value: unknown): ComplianceStatus {
  if (
    typeof value === "string" &&
    COMPLIANCE_STATUSES.includes(value as ComplianceStatus)
  ) {
    return value as ComplianceStatus;
  }
  return "WARN_UNVERIFIED";
}

function coerceVerdict(score: number): CrosscheckVerdict {
  if (score >= 100) return "COMPLIANT \u2014 READY TO SIGN";
  if (score >= 75) return "MINOR ENDORSEMENTS NEEDED";
  if (score >= 40) return "NON-COMPLIANT \u2014 COVERAGE GAPS";
  return "NON-COMPLIANT \u2014 DO NOT SIGN AS-IS";
}

function requireString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim().length > 0
    ? value
    : fallback;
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

function groundQuote(quote: string, sourceText: string): string {
  if (!quote.trim() || !sourceText) return quote;
  return findQuoteRange(sourceText, quote) ? quote : "";
}

function parseCrosscheckReport(
  raw: string,
  contractText: string,
  policyText: string,
  modelUsed: string
): CrosscheckReport {
  const data = parseJson(raw);

  const matrixRaw = Array.isArray(data.requirementsMatrix)
    ? data.requirementsMatrix
    : [];
  const requirementsMatrix: ComplianceRequirement[] = matrixRaw.map(
    (entry, index) => {
      const item = (entry ?? {}) as Record<string, unknown>;
      const remediation = (item.remediationOptions ?? {}) as Record<
        string,
        unknown
      >;
      const severityRaw = item.severity;
      const status = coerceStatus(item.status);
      return {
        id: requireString(item.id, `req-${index + 1}`),
        coverageType: requireString(item.coverageType, "Coverage requirement"),
        status,
        severity:
          typeof severityRaw === "string" &&
          (SEVERITY_ORDER as readonly string[]).includes(severityRaw)
            ? (severityRaw as ComplianceRequirement["severity"])
            : status === "PASS"
              ? "consider"
              : "important",
        contractRequirement: requireString(
          item.contractRequirement,
          "Unspecified requirement"
        ),
        contractQuote:
          typeof item.contractQuote === "string" ? item.contractQuote : "",
        contractSection: requireString(item.contractSection, "Unpaged"),
        policyActual: requireString(item.policyActual, "Not shown in policy"),
        policyQuote: typeof item.policyQuote === "string" ? item.policyQuote : "",
        policyPageReference: requireString(
          item.policyPageReference,
          "Unpaged"
        ),
        remediationOptions: {
          fixPolicyWithBroker: requireString(
            remediation.fixPolicyWithBroker,
            status === "PASS"
              ? "No action needed."
              : "Ask your broker which endorsement or limit increase applies."
          ),
          redlineContractClause: requireString(
            remediation.redlineContractClause,
            status === "PASS"
              ? "No redline needed."
              : "Negotiate the clause to match existing coverage."
          ),
        },
      };
    }
  );

  for (const requirement of requirementsMatrix) {
    requirement.contractQuote = groundQuote(
      requirement.contractQuote,
      contractText
    );
    requirement.policyQuote = groundQuote(requirement.policyQuote, policyText);
  }

  requirementsMatrix.sort((a, b) => {
    const statusWeight = (status: ComplianceStatus) =>
      status === "PASS"
        ? 3
        : status === "WARN_UNVERIFIED"
          ? 2
          : status === "FAIL_LIMIT_SHORTFALL"
            ? 1
            : 0;
    const statusDiff = statusWeight(a.status) - statusWeight(b.status);
    if (statusDiff !== 0) return statusDiff;
    return (
      SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity)
    );
  });

  const total = requirementsMatrix.length;
  const weightSum = requirementsMatrix.reduce(
    (sum, requirement) => sum + COMPLIANCE_WEIGHTS[requirement.status],
    0
  );
  const complianceScore =
    total > 0
      ? Math.min(100, Math.max(0, Math.round((weightSum / total) * 100)))
      : 0;

  return {
    contractTitle: requireString(data.contractTitle, "Untitled Contract"),
    policyTitle: requireString(data.policyTitle, "Untitled Policy"),
    policyType: requireString(data.policyType, "Insurance Policy"),
    complianceScore,
    verdict: coerceVerdict(complianceScore),
    summary: requireString(data.summary, "No summary was returned."),
    extractedContractText: requireString(data.extractedContractText, contractText),
    extractedPolicyText: requireString(data.extractedPolicyText, policyText),
    requirementsMatrix,
    analyzedAt: new Date().toISOString(),
    modelUsed,
  };
}

interface CrosscheckInput {
  contractText?: string;
  policyText?: string;
  contractFileName?: string;
  policyFileName?: string;
}

export async function crosscheckContractAgainstPolicy(
  input: CrosscheckInput
): Promise<CrosscheckReport> {
  const contractText = input.contractText?.trim() ?? "";
  const policyText = input.policyText?.trim() ?? "";

  if (!contractText) {
    throw new ProviderError(
      "UPSTREAM_ERROR",
      "Provide contract text containing the insurance requirements to check.",
      400
    );
  }
  if (!policyText) {
    throw new ProviderError(
      "UPSTREAM_ERROR",
      "Provide policy text (the declarations page is enough) to check against.",
      400
    );
  }

  const userPrompt = [
    input.contractFileName
      ? `Contract Filename: ${input.contractFileName}`
      : null,
    `Contract Text:\n${contractText}`,
    input.policyFileName ? `Policy Filename: ${input.policyFileName}` : null,
    `Policy Text:\n${policyText}`,
    "Crosscheck the contract's insurance requirements against this policy and return ONLY the JSON object. Every contractQuote must be a verbatim substring of the contract text, and every policyQuote must be a verbatim substring of the policy text.",
  ]
    .filter(Boolean)
    .join("\n\n");

  const { text: rawJsonText, modelUsed } = await chatCompletionJson({
    systemInstruction: buildCrosscheckSystemInstruction(),
    userPrompt,
  });

  return parseCrosscheckReport(
    rawJsonText,
    contractText,
    policyText,
    modelUsed
  );
}
