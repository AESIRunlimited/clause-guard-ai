import type { Severity, Verdict } from "@/types/audit";
import type { GapPriority, GapVerdict } from "@/types/insurance";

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
    case "DO NOT SIGN AS-IS":
      return "bg-[#FF2A5F]/10 border border-[#FF2A5F]/40 text-[#FF2A5F]";
    case "NEGOTIATE BEFORE SIGNING":
      return "bg-[#FFB800]/10 border border-[#FFB800]/40 text-[#FFB800]";
    case "GENERALLY SAFE":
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
    case "SIGNIFICANT GAPS":
      return "bg-[#FF2A5F]/10 border border-[#FF2A5F]/40 text-[#FF2A5F]";
    case "MODERATE GAPS":
      return "bg-[#FFB800]/10 border border-[#FFB800]/40 text-[#FFB800]";
    case "WELL COVERED":
      return "bg-[#00F5D4]/10 border border-[#00F5D4]/40 text-[#00F5D4]";
  }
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
