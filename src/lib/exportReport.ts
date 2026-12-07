import {
  PRESET_LABELS,
  SIGNER_ROLE_LABELS,
  type ClauseFinding,
  type ContractAuditReport,
  type ContractDiffReport,
  type Severity,
} from "@/types/audit";

export const DISCLAIMER =
  "ClauseGuard AI provides automated risk analysis and drafting assistance for informational purposes only and does not constitute legal advice.";

export function severityFromScore(score: number): Severity {
  if (score >= 70) return "high";
  if (score >= 35) return "moderate";
  return "safe";
}

function riskBadge(score: number): string {
  const severity = severityFromScore(score);
  if (severity === "high") return `🔴 HIGH RISK (${score}/100)`;
  if (severity === "moderate") return `🟠 MODERATE RISK (${score}/100)`;
  return `🟢 SAFE (${score}/100)`;
}

function clauseBlock(clause: ClauseFinding): string {
  return [
    `### ${clause.clauseTitle}`,
    "",
    `**${riskBadge(clause.riskScore)}** · ${clause.category}`,
    "",
    "> " + clause.exactQuote.replace(/\n+/g, "\n> "),
    "",
    `**Why This Hurts You:** ${clause.plainEnglishExplanation}`,
    "",
    `**Worst-Case Scenario:** ${clause.worstCaseScenario}`,
    "",
    "**Copy-Paste Counter-Proposal:**",
    "",
    "```",
    clause.counterProposalRedline,
    "```",
    "",
    `**Negotiation Tip:** ${clause.negotiationTip}`,
  ].join("\n");
}

export function reportToMarkdown(report: ContractAuditReport): string {
  const analyzed = new Date(report.analyzedAt).toLocaleString();
  const lines: string[] = [
    `# ClauseGuard AI Report — ${report.contractTitle}`,
    "",
    `> **Overall Risk Score:** ${report.overallRiskScore}/100 — **${report.verdict}**`,
    "",
    "## Executive Summary",
    "",
    "| Metric | Value |",
    "| --- | --- |",
    `| Contract Title | ${report.contractTitle} |`,
    `| Contract Type | ${report.contractType} |`,
    `| Preset Lens | ${PRESET_LABELS[report.presetUsed]} |`,
    `| Signing As | ${SIGNER_ROLE_LABELS[report.signerRoleUsed]} |`,
    `| Overall Risk Score | ${report.overallRiskScore}/100 |`,
    `| Verdict | ${report.verdict} |`,
    `| Model Used | ${report.modelUsed} |`,
    `| Analyzed At | ${analyzed} |`,
    "",
    report.executiveSummary,
    "",
  ];

  if (report.topRedFlags.length > 0) {
    lines.push("## Top Red Flags", "");
    for (const flag of report.topRedFlags) {
      lines.push(`- ${flag}`);
    }
    lines.push("");
  }

  if (report.missingProtections.length > 0) {
    lines.push("## Missing Protections", "");
    for (const protection of report.missingProtections) {
      lines.push(`- ${protection}`);
    }
    lines.push("");
  }

  lines.push("## Flagged Clauses", "");
  for (const clause of report.clauses) {
    lines.push(clauseBlock(clause), "");
  }

  lines.push("---", "", `*${DISCLAIMER}*`, "");
  return lines.join("\n");
}

export function diffToMarkdown(
  diff: ContractDiffReport,
  originalTitle: string,
  originalScore: number
): string {
  const analyzed = new Date(diff.analyzedAt).toLocaleString();
  const lines: string[] = [
    `# ClauseGuard AI Revision Report — ${originalTitle}`,
    "",
    `> **Original Score:** ${originalScore}/100 → **Revised Score:** ${diff.overallRiskScore}/100 (${diff.overallChange.toUpperCase()}) — **${diff.verdict}**`,
    "",
    `**Generated:** ${analyzed} · **Model:** ${diff.modelUsed}`,
    "",
    "## Summary",
    "",
    diff.summary,
    "",
    "## Clause Revisions",
    "",
    "| Original Clause | Status | New Risk |",
    "| --- | --- | --- |",
  ];
  for (const revision of diff.revisions) {
    lines.push(
      `| ${revision.originalClauseTitle} | ${revision.status} | ${revision.riskScore}/100 |`
    );
  }
  lines.push("");
  for (const revision of diff.revisions) {
    lines.push(
      `### ${revision.originalClauseTitle} — ${revision.status.replace(/_/g, " ").toUpperCase()}`,
      "",
      `**${riskBadge(revision.riskScore)}**`,
      "",
      "> " + revision.exactQuote.replace(/\n+/g, "\n> "),
      "",
      revision.explanation,
      "",
      `**Recommendation:** ${revision.recommendation}`,
      ""
    );
  }
  if (diff.newFindings.length > 0) {
    lines.push("## New Risks Introduced in v2", "");
    for (const finding of diff.newFindings) {
      lines.push(clauseBlock(finding), "");
    }
  }
  lines.push("---", "", `*${DISCLAIMER}*`, "");
  return lines.join("\n");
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

function sanitizeFileName(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "contract"
  );
}

export function downloadMarkdown(report: ContractAuditReport): void {
  triggerDownload(
    reportToMarkdown(report),
    `clauseguard-${sanitizeFileName(report.contractTitle)}.md`,
    "text/markdown;charset=utf-8"
  );
}

export function downloadJson(report: ContractAuditReport): void {
  const payload = { ...report, disclaimer: DISCLAIMER };
  triggerDownload(
    JSON.stringify(payload, null, 2),
    `clauseguard-${sanitizeFileName(report.contractTitle)}.json`,
    "application/json;charset=utf-8"
  );
}
