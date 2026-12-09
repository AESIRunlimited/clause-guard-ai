"use client";

import { useRef, useState } from "react";
import {
  CheckCircle2,
  FileWarning,
  GitCompareArrows,
  Loader2,
  MinusCircle,
  PlusCircle,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  Upload,
  X,
} from "lucide-react";
import {
  type ApiErrorResponseBody,
  type ClauseFinding,
  type ContractAuditReport,
  type ContractDiffReport,
  type DiffResponseBody,
  type RevisionStatus,
  type Severity,
} from "@/types/audit";
import { extractPdfText } from "@/lib/pdfText";
import { postJsonApi } from "@/lib/apiClient";
import { scrubPii } from "@/lib/piiScrubber";
import { severityBadgeClass, verdictBadgeClass } from "@/lib/severity";
import RiskGauge from "@/components/RiskGauge";

const MAX_TEXT_CHARS = 120_000;
const MAX_PDF_BYTES = 10 * 1024 * 1024;

const STATUS_META: Record<
  RevisionStatus,
  { label: string; className: string }
> = {
  fixed: {
    label: "FIXED",
    className: "border-[#00F5D4]/50 bg-[#00F5D4]/10 text-[#00F5D4]",
  },
  partially_fixed: {
    label: "PARTIALLY FIXED",
    className: "border-[#FFB800]/50 bg-[#FFB800]/10 text-[#FFB800]",
  },
  unresolved: {
    label: "UNRESOLVED",
    className: "border-[#FFB800]/50 bg-[#FFB800]/10 text-[#FFB800]",
  },
  worsened: {
    label: "WORSENED",
    className: "border-[#FF2A5F]/50 bg-[#FF2A5F]/10 text-[#FF2A5F]",
  },
  removed: {
    label: "REMOVED",
    className: "border-[#00E5FF]/50 bg-[#00E5FF]/10 text-[#00E5FF]",
  },
};

interface DiffModalProps {
  report: ContractAuditReport;
  onClose: () => void;
}

export default function DiffModal({ report, onClose }: DiffModalProps) {
  const [text, setText] = useState("");
  const [pdf, setPdf] = useState<{
    fileName: string;
    text: string;
    pageCount: number;
    charCount: number;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ContractDiffReport | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const hasInput = pdf !== null || text.trim().length > 0;

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    const name = file.name.toLowerCase();
    try {
      if (name.endsWith(".pdf")) {
        if (file.size > MAX_PDF_BYTES) {
          setError(
            `${file.name} is ${(file.size / (1024 * 1024)).toFixed(1)} MB — the limit is 10 MB.`
          );
          return;
        }
        const extracted = await extractPdfText(file);
        setPdf({
          fileName: file.name,
          text: extracted.text,
          pageCount: extracted.pageCount,
          charCount: extracted.charCount,
        });
        setText("");
        setError(null);
      } else if (name.endsWith(".txt") || name.endsWith(".md")) {
        const content = await file.text();
        if (content.length > MAX_TEXT_CHARS) {
          setError(
            `${file.name} contains ${content.length.toLocaleString()} characters — the limit is ${MAX_TEXT_CHARS.toLocaleString()}.`
          );
          return;
        }
        setPdf(null);
        setText(content);
        setError(null);
      } else {
        setError("Unsupported file type. Upload a .pdf, .txt, or .md file.");
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : `Could not read ${file.name}.`
      );
    }
  };

  const submitDiff = async () => {
    if (!hasInput || loading) return;
    setLoading(true);
    setError(null);
    try {
      const scrubbed =
        pdf === null && text.trim().length > 0 ? scrubPii(text.trim()) : null;
      const result = await postJsonApi<DiffResponseBody>("/api/diff", {
        preset: report.presetUsed,
        originalReport: report,
        revisedText: scrubbed ? scrubbed.text : pdf?.text,
        revisedFileName: pdf?.fileName,
      });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      if (!result.data?.diff) {
        setError("The server returned an unexpected diff response.");
        return;
      }
      setResult(result.data.diff);
    } catch {
      setError(
        "Network error while contacting the diff endpoint. Check your connection and retry."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/80 p-4 backdrop-blur-sm sm:p-8"
      onClick={(event) => {
        if (event.target === event.currentTarget && !loading) onClose();
      }}
    >
      <div className="w-full max-w-4xl rounded-xl border border-[#27272A] bg-[#09090B] shadow-[0_0_60px_rgba(181,55,242,0.15)]">
        <div className="flex items-center justify-between border-b border-[#27272A] px-5 py-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[#FAFAFA]">
            <GitCompareArrows className="h-4 w-4 text-[#B537F2]" />
            Contract Diff Mode — Revision Verifier
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[#A1A1AA] transition hover:text-[#FF2A5F]"
            aria-label="Close diff modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {!result && (
            <>
              <p className="text-xs leading-relaxed text-[#A1A1AA]">
                Paste or upload the <span className="text-[#FAFAFA]">Revised
                Contract (v2)</span> from{" "}
                <span className="font-mono text-[#00E5FF]">
                  {report.contractTitle}
                </span>
                . ClauseGuard AI will verify whether the counterparty actually
                fixed the {report.clauses.length} flagged clauses or quietly
                introduced new ones.
              </p>

              <textarea
                value={text}
                onChange={(event) => {
                  setText(event.target.value);
                  setPdf(null);
                }}
                placeholder="Paste the revised contract text (v2) here..."
                rows={9}
                disabled={loading}
                className="w-full resize-y rounded-lg border border-[#27272A] bg-black px-3 py-3 font-mono text-xs leading-relaxed text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#B537F2]/60 focus:outline-none focus:ring-1 focus:ring-[#B537F2]/40"
              />

              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={loading}
                    className="flex items-center gap-1.5 rounded-lg border border-[#27272A] px-3 py-2 text-xs text-[#A1A1AA] transition hover:border-[#B537F2]/60 hover:text-[#B537F2] disabled:opacity-50"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Upload v2 (.pdf / .txt / .md)
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.txt,.md"
                    className="hidden"
                    onChange={(event) => {
                      handleFile(event.target.files?.[0]);
                      event.target.value = "";
                    }}
                  />
                  {pdf && (
                    <span className="font-mono text-[11px] text-[#00F5D4]">
                      {pdf.fileName} · {pdf.pageCount}{" "}
                      {pdf.pageCount === 1 ? "page" : "pages"} ·{" "}
                      {pdf.charCount.toLocaleString()} chars
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={submitDiff}
                  disabled={!hasInput || loading || text.length > MAX_TEXT_CHARS}
                  className="flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#00E5FF] to-[#B537F2] px-4 py-2.5 text-xs font-semibold text-black transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Verifying revision...
                    </>
                  ) : (
                    <>
                      <GitCompareArrows className="h-3.5 w-3.5" />
                      Verify Revision
                    </>
                  )}
                </button>
              </div>

              {text.length > MAX_TEXT_CHARS && (
                <p className="flex items-center gap-1.5 text-[11px] text-[#FF2A5F]">
                  <FileWarning className="h-3 w-3" />
                  Revised text exceeds the {MAX_TEXT_CHARS.toLocaleString()}{" "}
                  character limit.
                </p>
              )}
            </>
          )}

          {error && (
            <div className="rounded-lg border border-[#FF2A5F]/40 bg-[#FF2A5F]/5 px-3 py-2.5 text-xs leading-relaxed text-[#FF2A5F]">
              {error}
            </div>
          )}

          {result && (
            <div className="space-y-4">
              <div className="flex flex-col items-center gap-4 rounded-lg border border-[#27272A] bg-black p-4 sm:flex-row">
                <div className="flex items-center gap-3">
                  <div className="text-center">
                    <RiskGauge
                      score={report.overallRiskScore}
                      size={96}
                      label="V1 SCORE"
                    />
                  </div>
                  <span className="text-lg text-[#52525B]">→</span>
                  <div className="text-center">
                    <RiskGauge
                      score={result.overallRiskScore}
                      size={96}
                      label="V2 SCORE"
                    />
                  </div>
                </div>
                <div className="min-w-0 flex-1 space-y-2">
                  <span
                    className={`inline-block rounded-full px-3 py-1 text-xs font-bold ${verdictBadgeClass(
                      result.verdict
                    )}`}
                  >
                    {result.verdict}
                  </span>
                  <span
                    className={`ml-2 inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase ${
                      result.overallChange === "improved"
                        ? "border-[#00F5D4]/50 bg-[#00F5D4]/10 text-[#00F5D4]"
                        : result.overallChange === "worsened"
                          ? "border-[#FF2A5F]/50 bg-[#FF2A5F]/10 text-[#FF2A5F]"
                          : "border-[#FFB800]/50 bg-[#FFB800]/10 text-[#FFB800]"
                    }`}
                  >
                    {result.overallChange === "improved" ? (
                      <TrendingDown className="h-3 w-3" />
                    ) : result.overallChange === "worsened" ? (
                      <TrendingUp className="h-3 w-3" />
                    ) : (
                      <MinusCircle className="h-3 w-3" />
                    )}
                    {result.overallChange}
                  </span>
                  <p className="text-xs leading-relaxed text-[#D4D4D8]">
                    {result.summary}
                  </p>
                </div>
              </div>

              <div>
                <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                  Clause-by-clause verification
                </h3>
                <div className="max-h-[40vh] space-y-3 overflow-y-auto pr-1">
                  {result.revisions.map((revision) => {
                    const meta = STATUS_META[revision.status];
                    return (
                      <div
                        key={revision.originalFindingId}
                        className="rounded-lg border border-[#27272A] bg-black p-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#FAFAFA]">
                            {revision.originalClauseTitle}
                          </span>
                          <div className="flex items-center gap-2">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${meta.className}`}
                            >
                              {meta.label}
                            </span>
                            <span className="font-mono text-[11px] text-[#A1A1AA]">
                              {revision.riskScore}/100
                            </span>
                          </div>
                        </div>
                        {revision.exactQuote && (
                          <blockquote className="mt-2 rounded-md border-l-2 border-[#3F3F46] px-3 py-1.5 font-mono text-[10px] leading-relaxed text-[#A1A1AA]">
                            “{revision.exactQuote}”
                          </blockquote>
                        )}
                        <p className="mt-2 text-xs leading-relaxed text-[#D4D4D8]">
                          {revision.explanation}
                        </p>
                        <p className="mt-1.5 text-[11px] leading-relaxed text-[#A1A1AA]">
                          <span className="font-semibold text-[#00E5FF]">
                            Recommendation:{" "}
                          </span>
                          {revision.recommendation}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              {result.newFindings.length > 0 && (
                <div>
                  <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#FF2A5F]">
                    <PlusCircle className="h-3.5 w-3.5" />
                    New risks introduced in v2 ({result.newFindings.length})
                  </h3>
                  <div className="space-y-3">
                    {result.newFindings.map((finding) => (
                      <NewFindingCard key={finding.id} finding={finding} />
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-[#27272A] px-4 py-2 text-xs text-[#A1A1AA] transition hover:border-[#3F3F46] hover:text-[#FAFAFA]"
                >
                  Close
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function NewFindingCard({ finding }: { finding: ClauseFinding }) {
  return (
    <div className="rounded-lg border border-[#FF2A5F]/30 bg-black p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${severityBadgeClass(
              finding.severity
            )}`}
          >
            {finding.severity}
          </span>
          <span className="text-xs font-semibold text-[#FAFAFA]">
            {finding.clauseTitle}
          </span>
        </div>
        <span className="font-mono text-[11px] text-[#A1A1AA]">
          {finding.riskScore}/100
        </span>
      </div>
      {finding.exactQuote && (
        <blockquote className="mt-2 rounded-md border-l-2 border-[#3F3F46] px-3 py-1.5 font-mono text-[10px] leading-relaxed text-[#A1A1AA]">
          “{finding.exactQuote}”
        </blockquote>
      )}
      <p className="mt-2 flex gap-1.5 text-xs leading-relaxed text-[#D4D4D8]">
        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FF2A5F]" />
        {finding.plainEnglishExplanation}
      </p>
      <p className="mt-1.5 flex gap-1.5 text-[11px] leading-relaxed text-[#A1A1AA]">
        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#00F5D4]" />
        <span>
          <span className="font-semibold text-[#00F5D4]">Counter-proposal: </span>
          {finding.counterProposalRedline}
        </span>
      </p>
    </div>
  );
}
