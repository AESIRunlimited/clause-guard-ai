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

export type SignerRole =
  | "vendor_consultant"
  | "client_buyer"
  | "tenant"
  | "general";

export const SIGNER_ROLES: SignerRole[] = [
  "vendor_consultant",
  "client_buyer",
  "tenant",
  "general",
];

export const SIGNER_ROLE_LABELS: Record<SignerRole, string> = {
  vendor_consultant: "Vendor / Consultant (you provide services)",
  client_buyer: "Client / Buyer (you pay & receive)",
  tenant: "Tenant (you rent the space)",
  general: "General / Balanced review",
};

export const SIGNER_ROLE_SHORT_LABELS: Record<SignerRole, string> = {
  vendor_consultant: "Signing as: Vendor / Consultant",
  client_buyer: "Signing as: Client / Buyer",
  tenant: "Signing as: Tenant",
  general: "Signing as: General",
};

export const SUGGESTED_SIGNER_ROLES: Record<ContractPreset, SignerRole> = {
  general: "general",
  freelancer_msa: "vendor_consultant",
  lease: "tenant",
  saas_vendor: "vendor_consultant",
  merchant_processing: "vendor_consultant",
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
  | "HIGH RISK — DO NOT SIGN AS-IS"
  | "MODERATE RISK — NEGOTIATE KEY CLAUSES"
  | "LOW RISK — STANDARD TERMS";

export const VERDICTS: Verdict[] = [
  "HIGH RISK — DO NOT SIGN AS-IS",
  "MODERATE RISK — NEGOTIATE KEY CLAUSES",
  "LOW RISK — STANDARD TERMS",
];

export const FINDING_PRIORITIES = [
  "critical",
  "important",
  "consider",
] as const;

export type FindingPriority = (typeof FINDING_PRIORITIES)[number];

export interface ClauseFinding {
  id: string;
  clauseTitle: string;
  category: ClauseCategory;
  severity: Severity;
  priority: FindingPriority;
  isOmission: boolean; // true when the finding flags an absent standard protection ("OMITTED FROM AGREEMENT")
  riskScore: number; // 0-100
  exactQuote: string; // Verbatim substring from extractedFullText
  pageReference: string; // e.g. "Page 2 — Section 11.1(a)" or "Unpaged — Indemnification"
  plainEnglishExplanation: string;
  whyItMatters: string;
  worstCaseScenario: string;
  counterProposalRedline: string;
  counterProposalSection: string; // Section/heading of THIS document to amend
  negotiationTip: string;
}

export interface ContractAuditReport {
  contractTitle: string;
  contractType: string;
  presetUsed: ContractPreset;
  signerRoleUsed: SignerRole;
  overallRiskScore: number; // 0-100
  verdict: Verdict;
  executiveSummary: string;
  topRedFlags: string[];
  missingProtections: string[];
  extractedInsuranceClause: string | null; // Verbatim insurance/indemnity mandate text for crosscheck mode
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
  signerRoleUsed?: SignerRole;
  revisions: ClauseRevision[];
  newFindings: ClauseFinding[];
  extractedFullText: string; // Revised (v2) full text
  analyzedAt: string;
  modelUsed: string;
}

export type AuditStatus = "idle" | "hashing" | "analyzing" | "done";

export interface AnalyzeRequestPayload {
  signerRole?: SignerRole;
  preset: ContractPreset;
  contractText?: string;
  pdfBase64?: string;
  fileName?: string;
  sha256Hash?: string;
}

export interface AnalyzeResponseBody {
  report: ContractAuditReport;
}

export interface DiffRequestBody {
  preset: ContractPreset;
  signerRole?: SignerRole;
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
