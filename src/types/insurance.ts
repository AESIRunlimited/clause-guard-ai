export const COVERAGE_AREAS = ["liability", "protections", "extras"] as const;

export type CoverageArea = (typeof COVERAGE_AREAS)[number];

export const COVERAGE_AREA_LABELS: Record<CoverageArea, string> = {
  liability: "Liability",
  protections: "Protections",
  extras: "Extras",
};

export const COVERAGE_AREA_DESCRIPTIONS: Record<CoverageArea, string> = {
  liability: "Bodily injury, property damage, lawsuits, and legal defense.",
  protections: "Core property/asset coverage, perils, and loss settlement.",
  extras: "Endorsements and add-ons: umbrella, identity theft, water backup, scheduling.",
};

export const GAP_PRIORITIES = ["critical", "important", "consider"] as const;

export type GapPriority = (typeof GAP_PRIORITIES)[number];

export const GAP_PRIORITY_LABELS: Record<GapPriority, string> = {
  critical: "Critical",
  important: "Important",
  consider: "Consider",
};

export const GAP_VERDICTS = [
  "STRONG COVERAGE",
  "MODERATE GAPS",
  "SIGNIFICANT GAPS",
  "CRITICAL EXPOSURE",
] as const;

export type GapVerdict = (typeof GAP_VERDICTS)[number];

export const COVERAGE_STATUS_LABELS = [
  "Rejected",
  "Excluded",
  "Below standard",
  "High deductible",
  "Uninsured gap",
] as const;

export type CoverageStatusLabel = (typeof COVERAGE_STATUS_LABELS)[number];

export interface CoverageAreaScore {
  area: CoverageArea;
  score: number; // 0-100, higher = better coverage
  summary: string;
}

export interface GapFinding {
  id: string; // "gap-1", "gap-2", ... in report order
  gapTitle: string;
  priority: GapPriority;
  coverageArea: CoverageArea;
  exactQuote: string; // Verbatim substring from extractedFullText
  pageReference: string; // e.g. "Page 2 — Section II, Deductibles"
  plainEnglishExplanation: string;
  whyItMatters: string;
  agentQuestion: string;
  industryBenchmark: string; // Typical recommended ranges / industry standards
  isRejectedCoverage: boolean;
  coverageStatusLabel: CoverageStatusLabel | string; // Prefer the COVERAGE_STATUS_LABELS enum values
  counterProposal: string;
  counterProposalSection: string; // Policy section / endorsement to amend
}

export interface InsuranceGapReport {
  policyTitle: string;
  policyType: string;
  insurer: string;
  overallCoverageScore: number; // 0-100, higher = better protected
  verdict: GapVerdict;
  executiveSummary: string;
  coverageScores: CoverageAreaScore[]; // Exactly 3: liability, protections, extras
  rejectedCoverages: string[];
  missingRecommendedCoverages: string[]; // Major perils/layers omitted entirely (Flood, Earthquake, Umbrella, Scheduled Jewelry, ...)
  extractedFullText: string;
  findings: GapFinding[];
  analyzedAt: string;
  modelUsed: string;
}

export interface InsuranceScanRequestPayload {
  policyText?: string;
  pdfBase64?: string;
  fileName?: string;
  sha256Hash?: string;
}

export interface InsuranceScanResponseBody {
  report: InsuranceGapReport;
}
