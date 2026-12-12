export const COMPLIANCE_STATUSES = [
  "PASS",
  "FAIL_LIMIT_SHORTFALL",
  "FAIL_MISSING_OR_EXCLUDED",
  "WARN_UNVERIFIED",
] as const;

export type ComplianceStatus = (typeof COMPLIANCE_STATUSES)[number];

export const COMPLIANCE_STATUS_LABELS: Record<ComplianceStatus, string> = {
  PASS: "PASS",
  FAIL_LIMIT_SHORTFALL: "FAIL — LIMIT SHORTFALL",
  FAIL_MISSING_OR_EXCLUDED: "FAIL — MISSING OR EXCLUDED",
  WARN_UNVERIFIED: "WARN — UNVERIFIED",
};

export const COMPLIANCE_WEIGHTS: Record<ComplianceStatus, number> = {
  PASS: 1,
  WARN_UNVERIFIED: 0.25,
  FAIL_LIMIT_SHORTFALL: 0.25,
  FAIL_MISSING_OR_EXCLUDED: 0,
};

export const CROSSCHECK_VERDICTS = [
  "COMPLIANT — READY TO SIGN",
  "MINOR ENDORSEMENTS NEEDED",
  "NON-COMPLIANT — COVERAGE GAPS",
  "NON-COMPLIANT — DO NOT SIGN AS-IS",
] as const;

export type CrosscheckVerdict = (typeof CROSSCHECK_VERDICTS)[number];

export interface ComplianceRequirement {
  id: string; // "req-1", "req-2", ... in report order
  coverageType: string; // e.g. "CGL", "Tech E&O", "Cyber", "Workers' Comp", "HNOA", "Umbrella", endorsement name
  status: ComplianceStatus;
  severity: "critical" | "important" | "consider";
  contractRequirement: string;
  contractQuote: string; // Verbatim substring from contractText
  contractSection: string;
  policyActual: string;
  policyQuote: string; // Verbatim substring from policyText
  policyPageReference: string;
  remediationOptions: {
    fixPolicyWithBroker: string;
    redlineContractClause: string;
  };
}

export interface CrosscheckReport {
  contractTitle: string;
  policyTitle: string;
  policyType: string;
  complianceScore: number; // 0-100, deterministic: round(sum(weights)/total * 100)
  verdict: CrosscheckVerdict;
  summary: string;
  extractedContractText: string;
  extractedPolicyText: string;
  requirementsMatrix: ComplianceRequirement[];
  analyzedAt: string;
  modelUsed: string;
}

export interface CrosscheckRequestPayload {
  contractText?: string;
  policyText?: string;
  contractFileName?: string;
  policyFileName?: string;
}

export interface CrosscheckResponseBody {
  report: CrosscheckReport;
}
