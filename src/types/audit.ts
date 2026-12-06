export type ContractPreset =
  | "general"
  | "freelancer_msa"
  | "lease"
  | "saas_vendor"
  | "merchant_processing";

export const CONTRACT_PRESETS: ContractPreset[] = [
  "general",
  "freelancer_msa",
  "lease",
  "saas_vendor",
  "merchant_processing",
];

export const PRESET_LABELS: Record<ContractPreset, string> = {
  general: "General Contract",
  freelancer_msa: "Freelancer / Contractor MSA",
  lease: "Residential / Commercial Lease",
  saas_vendor: "SaaS / Vendor Agreement",
  merchant_processing: "Merchant Processing Agreement",
};

export const CLAUSE_CATEGORIES = [
  "Liability & Indemnification",
  "Termination & Lock-In",
  "Auto-Renewal & Pricing",
  "Intellectual Property",
  "Payment & Fees",
  "Confidentiality & Non-Compete",
  "Dispute Resolution",
  "Standard / Balanced",
] as const;

export type ClauseCategory = (typeof CLAUSE_CATEGORIES)[number];

export type Severity = "high" | "moderate" | "safe";

export type Verdict =
  | "DO NOT SIGN AS-IS"
  | "NEGOTIATE BEFORE SIGNING"
  | "GENERALLY SAFE";

export const VERDICTS: Verdict[] = [
  "DO NOT SIGN AS-IS",
  "NEGOTIATE BEFORE SIGNING",
  "GENERALLY SAFE",
];

export interface ClauseFinding {
  id: string;
  clauseTitle: string;
  category: ClauseCategory;
  severity: Severity;
  riskScore: number; // 0-100
  exactQuote: string; // Verbatim substring from extractedFullText
  plainEnglishExplanation: string;
  worstCaseScenario: string;
  counterProposalRedline: string;
  negotiationTip: string;
}

export interface ContractAuditReport {
  contractTitle: string;
  contractType: string;
  presetUsed: ContractPreset;
  overallRiskScore: number; // 0-100
  verdict: Verdict;
  executiveSummary: string;
  topRedFlags: string[];
  missingProtections: string[];
  extractedFullText: string;
  clauses: ClauseFinding[];
  analyzedAt: string;
  modelUsed: string;
}

export type RevisionStatus =
  | "fixed"
  | "partially_fixed"
  | "unresolved"
  | "worsened"
  | "removed";

export interface ClauseRevision {
  originalFindingId: string;
  originalClauseTitle: string;
  status: RevisionStatus;
  severity: Severity;
  riskScore: number; // 0-100
  exactQuote: string; // Verbatim substring from the revised (v2) text
  explanation: string;
  recommendation: string;
}

export type OverallChange = "improved" | "unchanged" | "worsened";

export interface ContractDiffReport {
  overallRiskScore: number; // 0-100, revised document
  verdict: Verdict;
  overallChange: OverallChange;
  summary: string;
  revisions: ClauseRevision[];
  newFindings: ClauseFinding[];
  extractedFullText: string; // Revised (v2) full text
  analyzedAt: string;
  modelUsed: string;
}

export type AuditStatus = "idle" | "hashing" | "analyzing" | "done";

export interface AnalyzeRequestBody {
  text?: string;
  pdfBase64?: string;
  fileName?: string;
  preset: ContractPreset;
}

export interface AnalyzeResponseBody {
  report: ContractAuditReport;
}

export interface DiffRequestBody {
  preset: ContractPreset;
  originalReport: ContractAuditReport;
  revisedText?: string;
  revisedPdfBase64?: string;
  revisedFileName?: string;
}

export interface DiffResponseBody {
  diff: ContractDiffReport;
}

export type ApiErrorCode =
  | "MISSING_API_KEY"
  | "RATE_LIMITED"
  | "UPSTREAM_ERROR"
  | "INVALID_INPUT"
  | "PAYLOAD_TOO_LARGE"
  | "INVALID_RESPONSE";

export interface ApiErrorPayload {
  code: ApiErrorCode;
  message: string;
  retryAfterSeconds?: number;
  setupUrl?: string;
}

export interface ApiErrorResponseBody {
  error: ApiErrorPayload;
}
