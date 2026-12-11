import type { Severity, Verdict } from "@/types/audit";
import type { GapPriority, GapVerdict } from "@/types/insurance";
import type { ComplianceStatus } from "@/types/crosscheck";

export interface SeverityTheme {
  text: string;
  badge: string;
  border: string;
  dot: string;
  highlight: string;
}

export const SEVERITY_THEMES: Record<Severity, SeverityTheme> = {
  high: {
    text: "text-[#FF2A5F]",
    badge: "bg-[#FF2A5F]/10 border border-[#FF2A5F]/40 text-[#FF2A5F]",
    border: "border-[#FF2A5F]/40",
    dot: "bg-[#FF2A5F]",
    highlight: "bg-[#FF2A5F]/15 outline outline-1 outline-[#FF2A5F]/60",
  },
  moderate: {
    text: "text-[#FFB800]",
    badge: "bg-[#FFB800]/10 border border-[#FFB800]/40 text-[#FFB800]",
    border: "border-[#FFB800]/40",
    dot: "bg-[#FFB800]",
    highlight: "bg-[#FFB800]/15 outline outline-1 outline-[#FFB800]/60",
  },
  safe: {
    text: "text-[#00F5D4]",
    badge: "bg-[#00F5D4]/10 border border-[#00F5D4]/40 text-[#00F5D4]",
    border: "border-[#00F5D4]/40",
    dot: "bg-[#00F5D4]",
    highlight: "bg-[#00F5D4]/15 outline outline-1 outline-[#00F5D4]/60",
  },
};

export function severityBadgeClass(severity: Severity): string {
  return SEVERITY_THEMES[severity].badge;
}

export function severityTextClass(severity: Severity): string {
  return SEVERITY_THEMES[severity].text;
}

export function verdictBadgeClass(verdict: Verdict): string {
  switch (verdict) {
    case "HIGH RISK — DO NOT SIGN AS-IS":
      return "bg-[#FF2A5F]/10 border border-[#FF2A5F]/40 text-[#FF2A5F]";
    case "MODERATE RISK — NEGOTIATE KEY CLAUSES":
      return "bg-[#FFB800]/10 border border-[#FFB800]/40 text-[#FFB800]";
    case "LOW RISK — STANDARD TERMS":
      return "bg-[#00F5D4]/10 border border-[#00F5D4]/40 text-[#00F5D4]";
  }
}

export function priorityToSeverity(priority: GapPriority): Severity {
  if (priority === "critical") return "high";
  if (priority === "important") return "moderate";
  return "safe";
}

export function gapVerdictBadgeClass(verdict: GapVerdict): string {
  switch (verdict) {
    case "CRITICAL EXPOSURE":
      return "bg-[#FF2A5F]/15 border border-[#FF2A5F]/60 text-[#FF2A5F]";
    case "SIGNIFICANT GAPS":
      return "bg-[#FF2A5F]/10 border border-[#FF2A5F]/40 text-[#FF2A5F]";
    case "MODERATE GAPS":
      return "bg-[#FFB800]/10 border border-[#FFB800]/40 text-[#FFB800]";
    case "STRONG COVERAGE":
      return "bg-[#00F5D4]/10 border border-[#00F5D4]/40 text-[#00F5D4]";
  }
}

export function complianceStatusBadgeClass(status: ComplianceStatus): string {
  switch (status) {
    case "PASS":
      return "bg-[#00F5D4]/10 border border-[#00F5D4]/40 text-[#00F5D4]";
    case "WARN_UNVERIFIED":
      return "bg-[#FFB800]/10 border border-[#FFB800]/40 text-[#FFB800]";
    case "FAIL_LIMIT_SHORTFALL":
      return "bg-[#FFB800]/10 border border-[#FFB800]/60 text-[#FFB800]";
    case "FAIL_MISSING_OR_EXCLUDED":
      return "bg-[#FF2A5F]/10 border border-[#FF2A5F]/40 text-[#FF2A5F]";
  }
}

export function crosscheckVerdictBadgeClass(verdict: string): string {
  if (verdict.startsWith("COMPLIANT")) {
    return "bg-[#00F5D4]/10 border border-[#00F5D4]/40 text-[#00F5D4]";
  }
  if (verdict.startsWith("NON-COMPLIANT — DO NOT SIGN")) {
    return "bg-[#FF2A5F]/15 border border-[#FF2A5F]/60 text-[#FF2A5F]";
  }
  if (verdict.startsWith("NON-COMPLIANT")) {
    return "bg-[#FF2A5F]/10 border border-[#FF2A5F]/40 text-[#FF2A5F]";
  }
  return "bg-[#FFB800]/10 border border-[#FFB800]/40 text-[#FFB800]";
}

export function coverageScoreColor(score: number): string {
  if (score >= 75) return "#00F5D4";
  if (score >= 50) return "#FFB800";
  return "#FF2A5F";
}

export function scoreColorClass(score: number): string {
  if (score >= 70) return "#FF2A5F";
  if (score >= 35) return "#FFB800";
  return "#00F5D4";
}
