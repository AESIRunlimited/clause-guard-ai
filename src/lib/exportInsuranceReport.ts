import {
  COVERAGE_AREA_LABELS,
  GAP_PRIORITY_LABELS,
  type GapFinding,
  type GapPriority,
  type InsuranceGapReport,
} from "@/types/insurance";
import { DISCLAIMER } from "@/lib/exportReport";

function coverageBadge(score: number): string {
  if (score >= 75) return `🟢 STRONG COVERAGE (${score}/100)`;
  if (score >= 50) return `🟠 MODERATE GAPS (${score}/100)`;
  return `🔴 SIGNIFICANT GAPS (${score}/100)`;
}

function priorityBadge(priority: GapPriority): string {
  if (priority === "critical") return "🔴 CRITICAL";
  if (priority === "important") return "🟠 IMPORTANT";
  return "🔵 CONSIDER";
}

function findingBlock(finding: GapFinding): string {
  return [
    `### ${finding.gapTitle}`,
    "",
    `**${priorityBadge(finding.priority)}** · ${COVERAGE_AREA_LABELS[finding.coverageArea]} · Status: ${finding.coverageStatusLabel}${finding.isRejectedCoverage ? " · REJECTED COVERAGE" : ""} · ${finding.pageReference}`,
    "",
    "> " + finding.exactQuote.replace(/\n+/g, "\n> "),
    "",
    `**Plain English:** ${finding.plainEnglishExplanation}`,
    "",
    `**Why It Matters:** ${finding.whyItMatters}`,
    "",
    `**Typical Recommendation / Industry Standard:** ${finding.industryBenchmark}`,
    "",
    `**Ask Your Agent:** ${finding.agentQuestion}`,
    "",
    `**Possible Counter-Proposal (${finding.counterProposalSection}):**`,
    "",
    "```",
    finding.counterProposal,
    "```",
  ].join("\n");
}

export function insuranceReportToMarkdown(report: InsuranceGapReport): string {
  const analyzed = new Date(report.analyzedAt).toLocaleString();
  const lines: string[] = [
    `# ClauseGuard AI Policy Gap Report — ${report.policyTitle}`,
    "",
    `> **Coverage Score:** ${report.overallCoverageScore}/100 — **${report.verdict}**`,
    "",
    "## Executive Summary",
    "",
    "| Metric | Value |",
    "| --- | --- |",
    `| Policy Title | ${report.policyTitle} |`,
    `| Policy Type | ${report.policyType} |`,
    `| Insurer | ${report.insurer} |`,
    `| Overall Coverage Score | ${report.overallCoverageScore}/100 |`,
    `| Verdict | ${report.verdict} |`,
    `| Model Used | ${report.modelUsed} |`,
    `| Analyzed At | ${analyzed} |`,
    "",
    report.executiveSummary,
    "",
    "## Coverage Score by Area",
    "",
    "| Area | Score | Summary |",
    "| --- | --- | --- |",
  ];

  for (const area of report.coverageScores) {
    lines.push(
      `| ${COVERAGE_AREA_LABELS[area.area]} | ${area.score}/100 | ${area.summary} |`
    );
  }

  if (report.rejectedCoverages.length > 0) {
    lines.push("", "## Rejected Coverages Detected", "");
    for (const coverage of report.rejectedCoverages) {
      lines.push(`- ${coverage}`);
    }
  }

  if (report.missingRecommendedCoverages.length > 0) {
    lines.push("", "## Missing Recommended Coverages", "");
    for (const coverage of report.missingRecommendedCoverages) {
      lines.push(`- ${coverage}`);
    }
  }

  lines.push("", "## Findings (Ranked by Importance)", "");
  for (const priority of ["critical", "important", "consider"] as const) {
    const group = report.findings.filter((f) => f.priority === priority);
    if (group.length === 0) continue;
    lines.push(`### ${GAP_PRIORITY_LABELS[priority]}`, "");
    for (const finding of group) {
      lines.push(findingBlock(finding), "");
    }
  }

  lines.push("---", "", `*${DISCLAIMER}*`, "");
  return lines.join("\n");
}

function sanitizeFileName(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "policy"
  );
}

function triggerDownload(
  content: string,
  fileName: string,
  mimeType: string
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function downloadInsuranceMarkdown(report: InsuranceGapReport): void {
  triggerDownload(
    insuranceReportToMarkdown(report),
    `clauseguard-gaps-${sanitizeFileName(report.policyTitle)}.md`,
    "text/markdown;charset=utf-8"
  );
}

export function downloadInsuranceJson(report: InsuranceGapReport): void {
  const payload = { ...report, disclaimer: DISCLAIMER };
  triggerDownload(
    JSON.stringify(payload, null, 2),
    `clauseguard-gaps-${sanitizeFileName(report.policyTitle)}.json`,
    "application/json;charset=utf-8"
  );
}
