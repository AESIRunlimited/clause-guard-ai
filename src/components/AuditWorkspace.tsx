"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  FileJson2,
  FileText,
  GitCompareArrows,
  Lightbulb,
  RotateCcw,
  ShieldAlert,
  Siren,
} from "lucide-react";
import {
  PRESET_LABELS,
  SIGNER_ROLE_LABELS,
  type ClauseFinding,
  type ContractAuditReport,
  type Severity,
} from "@/types/audit";
import {
  downloadJson,
  downloadMarkdown,
} from "@/lib/exportReport";
import { severityBadgeClass, verdictBadgeClass } from "@/lib/severity";
import DocumentInspector from "@/components/DocumentInspector";
import RiskGauge from "@/components/RiskGauge";

type Filter = "all" | Severity;

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All Clauses" },
  { key: "high", label: "High Risk" },
  { key: "moderate", label: "Moderate" },
  { key: "safe", label: "Safe" },
];

interface AuditWorkspaceProps {
  report: ContractAuditReport;
  onNewScan: () => void;
  onOpenDiff: () => void;
}

export default function AuditWorkspace({
  report,
  onNewScan,
  onOpenDiff,
}: AuditWorkspaceProps) {
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedClauseId, setSelectedClauseId] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<"document" | "risks">("risks");
  const [toast, setToast] = useState<string | null>(null);

  const counts = useMemo(() => {
    const high = report.clauses.filter((clause) => clause.severity === "high").length;
    const moderate = report.clauses.filter(
      (clause) => clause.severity === "moderate"
    ).length;
    const safe = report.clauses.filter((clause) => clause.severity === "safe").length;
    return { all: report.clauses.length, high, moderate, safe };
  }, [report.clauses]);

  const visibleClauses = useMemo(
    () =>
      filter === "all"
        ? report.clauses
        : report.clauses.filter((clause) => clause.severity === filter),
    [filter, report.clauses]
  );

  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 2600);
  };

  const copyRedline = async (clause: ClauseFinding) => {
    const payload = [
      `// COUNTER-PROPOSAL — ${clause.clauseTitle}`,
      clause.counterProposalRedline,
    ].join("\n");
    try {
      await navigator.clipboard.writeText(payload);
      showToast("Redline copied to clipboard");
    } catch {
      showToast("Copy failed — select the text manually");
    }
  };

  const selectClause = (clauseId: string | null) => {
    setSelectedClauseId(clauseId);
    if (clauseId) setMobileTab("document");
  };

  return (
    <section className="space-y-4">
      <div className="rounded-xl border border-[#27272A] bg-[#09090B] p-5">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
          <div className="flex items-center gap-5">
            <RiskGauge score={report.overallRiskScore} />
            <div className="space-y-2">
              <span
                className={`inline-block rounded-full px-3 py-1 text-xs font-bold tracking-wide ${verdictBadgeClass(
                  report.verdict
                )}`}
              >
                {report.verdict}
              </span>
              <h2 className="text-lg font-semibold leading-tight text-[#FAFAFA]">
                {report.contractTitle}
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-[10px]">
                <span className="rounded-full border border-[#27272A] bg-black px-2 py-0.5 text-[#A1A1AA]">
                  {report.contractType}
                </span>
                <span className="rounded-full border border-[#00E5FF]/30 bg-[#00E5FF]/5 px-2 py-0.5 text-[#00E5FF]">
                  {PRESET_LABELS[report.presetUsed]}
                </span>
                <span className="rounded-full border border-[#FFB800]/30 bg-[#FFB800]/5 px-2 py-0.5 text-[#FFB800]">
                  {SIGNER_ROLE_LABELS[report.signerRoleUsed]}
                </span>
                <span className="rounded-full border border-[#B537F2]/30 bg-[#B537F2]/5 px-2 py-0.5 font-mono text-[#B537F2]">
                  {report.modelUsed}
                </span>
              </div>
            </div>
          </div>

          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[#A1A1AA]">
              Executive Summary
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-[#D4D4D8]">
              {report.executiveSummary}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => downloadMarkdown(report)}
              className="flex items-center gap-1.5 rounded-lg border border-[#27272A] bg-black px-3 py-2 text-xs text-[#A1A1AA] transition hover:border-[#00E5FF]/50 hover:text-[#00E5FF]"
            >
              <FileText className="h-3.5 w-3.5" />
              Export .md
            </button>
            <button
              type="button"
              onClick={() => downloadJson(report)}
              className="flex items-center gap-1.5 rounded-lg border border-[#27272A] bg-black px-3 py-2 text-xs text-[#A1A1AA] transition hover:border-[#00E5FF]/50 hover:text-[#00E5FF]"
            >
              <FileJson2 className="h-3.5 w-3.5" />
              Export .json
            </button>
            <button
              type="button"
              onClick={onOpenDiff}
              className="flex items-center gap-1.5 rounded-lg border border-[#B537F2]/50 bg-[#B537F2]/10 px-3 py-2 text-xs font-medium text-[#B537F2] transition hover:bg-[#B537F2]/20"
            >
              <GitCompareArrows className="h-3.5 w-3.5" />
              Contract Diff Mode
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

        {report.topRedFlags.length > 0 && (
          <div className="mt-5 rounded-lg border border-[#FF2A5F]/40 bg-[#FF2A5F]/5 p-4">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#FF2A5F]">
              <Siren className="h-3.5 w-3.5" />
              Top Red Flags
            </p>
            <ul className="mt-2 space-y-1">
              {report.topRedFlags.map((flag) => (
                <li key={flag} className="flex gap-2 text-xs text-[#D4D4D8]">
                  <span className="text-[#FF2A5F]">▸</span>
                  {flag}
                </li>
              ))}
            </ul>
          </div>
        )}

        {report.missingProtections.length > 0 && (
          <div className="mt-3 rounded-lg border border-[#FFB800]/40 bg-[#FFB800]/5 p-4">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#FFB800]">
              <ShieldAlert className="h-3.5 w-3.5" />
              Missing Protections
            </p>
            <ul className="mt-2 space-y-1">
              {report.missingProtections.map((protection) => (
                <li key={protection} className="flex gap-2 text-xs text-[#D4D4D8]">
                  <span className="text-[#FFB800]">▸</span>
                  {protection}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="flex gap-1 rounded-lg border border-[#27272A] bg-[#09090B] p-1 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileTab("document")}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium ${
            mobileTab === "document"
              ? "bg-black text-[#FAFAFA] shadow-[inset_0_0_0_1px_#27272A]"
              : "text-[#A1A1AA]"
          }`}
        >
          <FileCode2 className="h-3.5 w-3.5" />
          Document
        </button>
        <button
          type="button"
          onClick={() => setMobileTab("risks")}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium ${
            mobileTab === "risks"
              ? "bg-black text-[#FAFAFA] shadow-[inset_0_0_0_1px_#27272A]"
              : "text-[#A1A1AA]"
          }`}
        >
          <AlertTriangle className="h-3.5 w-3.5" />
          Risk Feed ({counts.all})
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div
          className={`h-[70vh] overflow-hidden rounded-xl border border-[#27272A] bg-[#09090B] ${
            mobileTab === "document" ? "block" : "hidden"
          } lg:block`}
        >
          <DocumentInspector
            fullText={report.extractedFullText}
            clauses={report.clauses}
            selectedClauseId={selectedClauseId}
            onSelectClause={selectClause}
          />
        </div>

        <div
          className={`flex h-[70vh] min-h-0 flex-col overflow-hidden rounded-xl border border-[#27272A] bg-[#09090B] ${
            mobileTab === "risks" ? "flex" : "hidden"
          } lg:flex`}
        >
          <div className="flex gap-1 border-b border-[#27272A] p-1.5">
            {FILTERS.map((item) => {
              const active = filter === item.key;
              const count =
                item.key === "all" ? counts.all : counts[item.key as Severity];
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
            {visibleClauses.length === 0 && (
              <p className="py-10 text-center text-xs text-[#52525B]">
                No clauses in this severity band.
              </p>
            )}
            {visibleClauses.map((clause) => (
              <RiskCard
                key={clause.id}
                clause={clause}
                selected={selectedClauseId === clause.id}
                onSelect={() =>
                  selectClause(selectedClauseId === clause.id ? null : clause.id)
                }
                onCopy={() => copyRedline(clause)}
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

interface RiskCardProps {
  clause: ClauseFinding;
  selected: boolean;
  onSelect: () => void;
  onCopy: () => void;
}

function RiskCard({ clause, selected, onSelect, onCopy }: RiskCardProps) {
  const [copied, setCopied] = useState(false);
  const quoteFoundInTitle = clause.exactQuote.trim().length > 0;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(clause.counterProposalRedline);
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
        selected ? "border-[#00E5FF]/60 shadow-[0_0_16px_rgba(0,229,255,0.12)]" : "border-[#27272A]"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${severityBadgeClass(
              clause.severity
            )}`}
          >
            {clause.severity}
          </span>
          <span className="rounded-full border border-[#27272A] bg-[#09090B] px-2 py-0.5 text-[10px] text-[#A1A1AA]">
            {clause.category}
          </span>
        </div>
        <span className="font-mono text-xs font-bold text-[#FAFAFA]">
          {clause.riskScore}
          <span className="text-[10px] font-normal text-[#52525B]">/100</span>
        </span>
      </div>

      <h3 className="mt-2.5 text-sm font-semibold text-[#FAFAFA]">
        {clause.clauseTitle}
      </h3>

      {quoteFoundInTitle && (
        <blockquote className="mt-2 rounded-md border-l-2 border-[#3F3F46] bg-[#09090B] px-3 py-2 font-mono text-[11px] leading-relaxed text-[#A1A1AA]">
          “{clause.exactQuote}”
        </blockquote>
      )}

      <div className="mt-3 space-y-2 text-xs leading-relaxed text-[#D4D4D8]">
        <p>
          <span className="font-semibold text-[#FAFAFA]">Why this hurts you: </span>
          {clause.plainEnglishExplanation}
        </p>
        <p>
          <span className="font-semibold text-[#FF2A5F]">Worst-case scenario: </span>
          {clause.worstCaseScenario}
        </p>
      </div>

      <div className="mt-3 rounded-md border border-[#27272A] bg-[#09090B] p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#00E5FF]">
            <Download className="h-3 w-3" />
            Copy-Paste Counter-Proposal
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
                Copy Redline
              </>
            )}
          </button>
        </div>
        <pre className="mt-2 whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-[#D4D4D8]">
          {clause.counterProposalRedline}
        </pre>
      </div>

      <p className="mt-3 flex gap-2 text-[11px] leading-relaxed text-[#A1A1AA]">
        <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FFB800]" />
        <span>
          <span className="font-semibold text-[#FFB800]">Negotiation tip: </span>
          {clause.negotiationTip}
        </span>
      </p>
    </article>
  );
}

