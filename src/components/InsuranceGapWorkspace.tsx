"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  Ban,
  CheckCircle2,
  Copy,
  Download,
  FileJson2,
  FileText,
  HelpCircle,
  Lightbulb,
  Quote,
  RotateCcw,
  Scale,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import {
  COVERAGE_AREA_DESCRIPTIONS,
  COVERAGE_AREA_LABELS,
  GAP_PRIORITY_LABELS,
  type GapFinding,
  type GapPriority,
  type InsuranceGapReport,
} from "@/types/insurance";
import {
  downloadInsuranceJson,
  downloadInsuranceMarkdown,
} from "@/lib/exportInsuranceReport";
import {
  gapVerdictBadgeClass,
  priorityToSeverity,
  severityBadgeClass,
} from "@/lib/severity";
import PolicyInspector from "@/components/PolicyInspector";
import CoverageGauge from "@/components/CoverageGauge";

type Filter = "all" | GapPriority;

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All Findings" },
  { key: "critical", label: "Critical" },
  { key: "important", label: "Important" },
  { key: "consider", label: "Consider" },
];

interface InsuranceGapWorkspaceProps {
  report: InsuranceGapReport;
  onNewScan: () => void;
}

export default function InsuranceGapWorkspace({
  report,
  onNewScan,
}: InsuranceGapWorkspaceProps) {
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<"policy" | "gaps">("gaps");
  const [toast, setToast] = useState<string | null>(null);

  const counts = useMemo(() => {
    const critical = report.findings.filter(
      (finding) => finding.priority === "critical"
    ).length;
    const important = report.findings.filter(
      (finding) => finding.priority === "important"
    ).length;
    const consider = report.findings.filter(
      (finding) => finding.priority === "consider"
    ).length;
    return { all: report.findings.length, critical, important, consider };
  }, [report.findings]);

  const visibleFindings = useMemo(
    () =>
      filter === "all"
        ? report.findings
        : report.findings.filter((finding) => finding.priority === filter),
    [filter, report.findings]
  );

  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 2600);
  };

  const copyCounterProposal = async (finding: GapFinding) => {
    const payload = [
      `// COVERAGE REQUEST — ${finding.gapTitle}`,
      `// Policy section: ${finding.counterProposalSection}`,
      finding.counterProposal,
    ].join("\n");
    try {
      await navigator.clipboard.writeText(payload);
      showToast("Counter-proposal copied to clipboard");
    } catch {
      showToast("Copy failed — select the text manually");
    }
  };

  const selectFinding = (findingId: string | null) => {
    setSelectedFindingId(findingId);
    if (findingId) setMobileTab("policy");
  };

  return (
    <section className="space-y-4">
      <div className="rounded-xl border border-[#27272A] bg-[#09090B] p-5">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
          <div className="flex items-center gap-5">
            <CoverageGauge score={report.overallCoverageScore} />
            <div className="space-y-2">
              <span
                className={`inline-block rounded-full px-3 py-1 text-xs font-bold tracking-wide ${gapVerdictBadgeClass(
                  report.verdict
                )}`}
              >
                {report.verdict}
              </span>
              <h2 className="text-lg font-semibold leading-tight text-[#FAFAFA]">
                {report.policyTitle}
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-[10px]">
                <span className="rounded-full border border-[#27272A] bg-black px-2 py-0.5 text-[#A1A1AA]">
                  {report.policyType}
                </span>
                <span className="rounded-full border border-[#27272A] bg-black px-2 py-0.5 text-[#A1A1AA]">
                  {report.insurer}
                </span>
                <span className="rounded-full border border-[#00E5FF]/30 bg-[#00E5FF]/5 px-2 py-0.5 text-[#00E5FF]">
                  Insurance Gap Finder
                </span>
                <span className="rounded-full border border-[#B537F2]/30 bg-[#B537F2]/5 px-2 py-0.5 font-mono text-[#B537F2]">
                  {report.modelUsed}
                </span>
              </div>
            </div>
          </div>

          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[#A1A1AA]">
              Policy Gap Report
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-[#D4D4D8]">
              {report.executiveSummary}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => downloadInsuranceMarkdown(report)}
              className="flex items-center gap-1.5 rounded-lg border border-[#27272A] bg-black px-3 py-2 text-xs text-[#A1A1AA] transition hover:border-[#00E5FF]/50 hover:text-[#00E5FF]"
            >
              <FileText className="h-3.5 w-3.5" />
              Export .md
            </button>
            <button
              type="button"
              onClick={() => downloadInsuranceJson(report)}
              className="flex items-center gap-1.5 rounded-lg border border-[#27272A] bg-black px-3 py-2 text-xs text-[#A1A1AA] transition hover:border-[#00E5FF]/50 hover:text-[#00E5FF]"
            >
              <FileJson2 className="h-3.5 w-3.5" />
              Export .json
            </button>
            <button
              type="button"
              onClick={onNewScan}
              className="flex items-center gap-1.5 rounded-lg border border-[#27272A] bg-black px-3 py-2 text-xs text-[#A1A1AA] transition hover:border-[#FF2A5F]/50 hover:text-[#FF2A5F]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              New Scan
            </button>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {report.coverageScores.map((area) => {
            const pct = Math.min(100, Math.max(0, area.score));
            const barColor =
              area.score >= 75
                ? "bg-[#00F5D4]"
                : area.score >= 50
                  ? "bg-[#FFB800]"
                  : "bg-[#FF2A5F]";
            return (
              <div
                key={area.area}
                className="rounded-lg border border-[#27272A] bg-black p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-[#FAFAFA]">
                    {area.area === "liability" ? (
                      <Scale className="h-3.5 w-3.5 text-[#00E5FF]" />
                    ) : area.area === "protections" ? (
                      <ShieldCheck className="h-3.5 w-3.5 text-[#00F5D4]" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5 text-[#B537F2]" />
                    )}
                    {COVERAGE_AREA_LABELS[area.area]}
                  </span>
                  <span className="font-mono text-sm font-bold text-[#FAFAFA]">
                    {area.score}
                    <span className="text-[10px] font-normal text-[#52525B]">
                      /100
                    </span>
                  </span>
                </div>
                <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#27272A]">
                  <div
                    className={`h-full rounded-full ${barColor}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <p className="mt-1 text-[10px] leading-relaxed text-[#52525B]">
                  {COVERAGE_AREA_DESCRIPTIONS[area.area]}
                </p>
                <p className="mt-2 text-[11px] leading-relaxed text-[#D4D4D8]">
                  {area.summary}
                </p>
              </div>
            );
          })}
        </div>

        {report.rejectedCoverages.length > 0 && (
          <div className="mt-4 rounded-lg border border-[#FF2A5F]/40 bg-[#FF2A5F]/5 p-4">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#FF2A5F]">
              <Ban className="h-3.5 w-3.5" />
              Rejected Coverages Detected
            </p>
            <ul className="mt-2 space-y-1">
              {report.rejectedCoverages.map((coverage) => (
                <li key={coverage} className="flex gap-2 text-xs text-[#D4D4D8]">
                  <span className="text-[#FF2A5F]">▸</span>
                  {coverage}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="flex gap-1 rounded-lg border border-[#27272A] bg-[#09090B] p-1 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileTab("policy")}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium ${
            mobileTab === "policy"
              ? "bg-black text-[#FAFAFA] shadow-[inset_0_0_0_1px_#27272A]"
              : "text-[#A1A1AA]"
          }`}
        >
          <FileText className="h-3.5 w-3.5" />
          Policy
        </button>
        <button
          type="button"
          onClick={() => setMobileTab("gaps")}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium ${
            mobileTab === "gaps"
              ? "bg-black text-[#FAFAFA] shadow-[inset_0_0_0_1px_#27272A]"
              : "text-[#A1A1AA]"
          }`}
        >
          <AlertTriangle className="h-3.5 w-3.5" />
          Gap Feed ({counts.all})
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div
          className={`h-[70vh] overflow-hidden rounded-xl border border-[#27272A] bg-[#09090B] ${
            mobileTab === "policy" ? "block" : "hidden"
          } lg:block`}
        >
          <PolicyInspector
            fullText={report.extractedFullText}
            findings={report.findings}
            selectedFindingId={selectedFindingId}
            onSelectFinding={selectFinding}
          />
        </div>

        <div
          className={`flex h-[70vh] min-h-0 flex-col overflow-hidden rounded-xl border border-[#27272A] bg-[#09090B] ${
            mobileTab === "gaps" ? "flex" : "hidden"
          } lg:flex`}
        >
          <div className="flex gap-1 border-b border-[#27272A] p-1.5">
            {FILTERS.map((item) => {
              const active = filter === item.key;
              const count =
                item.key === "all"
                  ? counts.all
                  : counts[item.key as GapPriority];
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setFilter(item.key)}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-[11px] font-medium transition ${
                    active
                      ? "bg-black text-[#FAFAFA] shadow-[inset_0_0_0_1px_#27272A]"
                      : "text-[#A1A1AA] hover:text-[#FAFAFA]"
                  }`}
                >
                  {item.label}
                  <span className="font-mono text-[10px] text-[#52525B]">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
            {visibleFindings.length === 0 && (
              <p className="py-10 text-center text-xs text-[#52525B]">
                No findings in this priority band.
              </p>
            )}
            {visibleFindings.map((finding) => (
              <GapCard
                key={finding.id}
                finding={finding}
                selected={selectedFindingId === finding.id}
                onSelect={() =>
                  selectFinding(
                    selectedFindingId === finding.id ? null : finding.id
                  )
                }
                onCopy={() => copyCounterProposal(finding)}
              />
            ))}
          </div>
        </div>
      </div>

      {toast && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-lg border border-[#00F5D4]/50 bg-[#09090B] px-4 py-2.5 text-xs text-[#00F5D4] shadow-[0_0_24px_rgba(0,245,212,0.2)]">
          <CheckCircle2 className="h-4 w-4" />
          {toast}
        </div>
      )}
    </section>
  );
}

interface GapCardProps {
  finding: GapFinding;
  selected: boolean;
  onSelect: () => void;
  onCopy: () => void;
}

function GapCard({ finding, selected, onSelect, onCopy }: GapCardProps) {
  const [copied, setCopied] = useState(false);
  const hasQuote = finding.exactQuote.trim().length > 0;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(finding.counterProposal);
      setCopied(true);
      onCopy();
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      onCopy();
    }
  };

  return (
    <article
      onClick={onSelect}
      className={`cursor-pointer rounded-lg border bg-black p-4 transition hover:border-[#3F3F46] ${
        selected
          ? "border-[#00E5FF]/60 shadow-[0_0_16px_rgba(0,229,255,0.12)]"
          : "border-[#27272A]"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${severityBadgeClass(
              priorityToSeverity(finding.priority)
            )}`}
          >
            {GAP_PRIORITY_LABELS[finding.priority]}
          </span>
          <span className="rounded-full border border-[#27272A] bg-[#09090B] px-2 py-0.5 text-[10px] text-[#A1A1AA]">
            {COVERAGE_AREA_LABELS[finding.coverageArea]}
          </span>
          {finding.isRejectedCoverage && (
            <span className="flex items-center gap-1 rounded-full border border-[#FF2A5F]/40 bg-[#FF2A5F]/10 px-2 py-0.5 text-[10px] font-semibold text-[#FF2A5F]">
              <Ban className="h-2.5 w-2.5" />
              Rejected
            </span>
          )}
          <span className="rounded-full border border-[#27272A] bg-[#09090B] px-2 py-0.5 text-[10px] text-[#A1A1AA]">
            {finding.coverageStatusLabel}
          </span>
        </div>
        <span className="flex items-center gap-1 font-mono text-[10px] text-[#52525B]">
          <Quote className="h-3 w-3" />
          {finding.pageReference}
        </span>
      </div>

      <h3 className="mt-2.5 text-sm font-semibold text-[#FAFAFA]">
        {finding.gapTitle}
      </h3>

      {hasQuote && (
        <blockquote className="mt-2 rounded-md border-l-2 border-[#3F3F46] bg-[#09090B] px-3 py-2 font-mono text-[11px] leading-relaxed text-[#A1A1AA]">
          “{finding.exactQuote}”
        </blockquote>
      )}

      <div className="mt-3 space-y-2 text-xs leading-relaxed text-[#D4D4D8]">
        <p>
          <span className="font-semibold text-[#FAFAFA]">Plain English: </span>
          {finding.plainEnglishExplanation}
        </p>
        <p>
          <span className="font-semibold text-[#FF2A5F]">Why it matters: </span>
          {finding.whyItMatters}
        </p>
        <p className="flex gap-2">
          <span className="mt-0.5 shrink-0">
            <BadgeCheck className="h-3.5 w-3.5 text-[#00E5FF]" />
          </span>
          <span>
            <span className="font-semibold text-[#00E5FF]">
              Typical recommendation / industry standard:{" "}
            </span>
            {finding.industryBenchmark}
          </span>
        </p>
        <p className="flex gap-2">
          <span className="mt-0.5 shrink-0">
            <HelpCircle className="h-3.5 w-3.5 text-[#FFB800]" />
          </span>
          <span>
            <span className="font-semibold text-[#FFB800]">
              Ask your agent:{" "}
            </span>
            {finding.agentQuestion}
          </span>
        </p>
      </div>

      <div className="mt-3 rounded-md border border-[#27272A] bg-[#09090B] p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#00E5FF]">
            <Download className="h-3 w-3" />
            Possible Counter-Proposal · {finding.counterProposalSection}
          </span>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              handleCopy();
            }}
            className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
              copied
                ? "border-[#00F5D4]/50 bg-[#00F5D4]/10 text-[#00F5D4]"
                : "border-[#00E5FF]/50 bg-[#00E5FF]/10 text-[#00E5FF] hover:bg-[#00E5FF]/20"
            }`}
          >
            {copied ? (
              <>
                <CheckCircle2 className="h-3 w-3" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                Copy
              </>
            )}
          </button>
        </div>
        <pre className="mt-2 whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-[#D4D4D8]">
          {finding.counterProposal}
        </pre>
      </div>

      <p className="mt-3 flex gap-2 text-[11px] leading-relaxed text-[#A1A1AA]">
        <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FFB800]" />
        <span>
          Send this request before your renewal date — endorsements added
          mid-term are prorated, but waiting risks a claim landing in the gap.
        </span>
      </p>
    </article>
  );
}
