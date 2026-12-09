"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  ClipboardPaste,
  EyeOff,
  ExternalLink,
  FileText,
  FileWarning,
  History,
  KeyRound,
  Loader2,
  ScanSearch,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  type ApiErrorResponseBody,
  type AuditStatus,
} from "@/types/audit";
import {
  type InsuranceGapReport,
  type InsuranceScanResponseBody,
} from "@/types/insurance";
import { arrayBufferToBase64, sha256Hex } from "@/lib/hash";
import { SAMPLE_INSURANCE_POLICY } from "@/lib/sampleInsurancePolicy";
import { scrubPii } from "@/lib/piiScrubber";
import {
  deleteInsuranceHistoryEntry,
  getCachedGapReport,
  getInsuranceHistory,
  saveGapReport,
  type InsuranceHistoryEntry,
} from "@/lib/insuranceCache";
import { gapVerdictBadgeClass } from "@/lib/severity";
import { MAX_PDF_BYTES, MAX_TEXT_CHARS } from "@/components/UploadZone";
import InsuranceGapWorkspace from "@/components/InsuranceGapWorkspace";

interface PdfSource {
  fileName: string;
  sizeBytes: number;
  base64: string;
  bytes: ArrayBuffer;
}

interface AppError {
  code: string;
  message: string;
  retryAfterSeconds?: number;
  setupUrl?: string;
}

const SETUP_URL = "https://aistudio.google.com/apikey";

const STAGES = [
  "Scrubbing & hashing policy...",
  "Reading declaration pages with Gemini 3.8 Flash...",
  "Comparing coverage against recommended ranges...",
];

export default function InsuranceFlow() {
  const [scrubEnabled, setScrubEnabled] = useState(true);
  const [text, setText] = useState("");
  const [pdf, setPdf] = useState<PdfSource | null>(null);
  const [status, setStatus] = useState<AuditStatus>("idle");
  const [stage, setStage] = useState(1);
  const [report, setReport] = useState<InsuranceGapReport | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [keyBanner, setKeyBanner] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [scrubSummary, setScrubSummary] = useState<string | null>(null);
  const [history, setHistory] = useState<InsuranceHistoryEntry[]>([]);
  const [tab, setTab] = useState<"upload" | "paste">("upload");
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const stageTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setHistory(getInsuranceHistory());
  }, []);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const interval = window.setInterval(() => {
      setCooldownSeconds((seconds) => (seconds <= 1 ? 0 : seconds - 1));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [cooldownSeconds]);

  useEffect(() => {
    return () => {
      if (stageTimerRef.current !== null) {
        window.clearTimeout(stageTimerRef.current);
      }
    };
  }, []);

  const handlePdfSelected = useCallback(async (file: File) => {
    try {
      const buffer = await file.arrayBuffer();
      setPdf({
        fileName: file.name,
        sizeBytes: file.size,
        base64: arrayBufferToBase64(buffer),
        bytes: buffer,
      });
      setText("");
      setError(null);
      setScrubSummary(null);
    } catch {
      setError({
        code: "FILE_READ",
        message: `Could not read ${file.name}. Try re-saving the PDF and uploading again.`,
      });
    }
  }, []);

  const handleFiles = useCallback(
    (files: FileList | null) => {
      if (!files || files.length === 0) return;
      const file = files[0];
      const name = file.name.toLowerCase();
      if (name.endsWith(".pdf")) {
        if (file.size > MAX_PDF_BYTES) {
          setError({
            code: "FILE_TOO_LARGE",
            message: `${file.name} is ${(file.size / (1024 * 1024)).toFixed(1)} MB — the limit is 10 MB. The declarations page alone is enough.`,
          });
          return;
        }
        handlePdfSelected(file);
      } else if (name.endsWith(".txt") || name.endsWith(".md")) {
        if (file.size > MAX_PDF_BYTES) {
          setError({
            code: "FILE_TOO_LARGE",
            message: `${file.name} is too large (limit 10 MB).`,
          });
          return;
        }
        file
          .text()
          .then((content) => {
            if (content.length > MAX_TEXT_CHARS) {
              setError({
                code: "FILE_TOO_LARGE",
                message: `${file.name} contains ${content.length.toLocaleString()} characters — the limit is ${MAX_TEXT_CHARS.toLocaleString()}.`,
              });
              return;
            }
            setPdf(null);
            setText(content);
            setTab("paste");
          })
          .catch(() =>
            setError({
              code: "FILE_READ",
              message: `Could not read ${file.name}.`,
            })
          );
      } else {
        setError({
          code: "FILE_TYPE",
          message:
            "Unsupported file type. Upload a .pdf, .txt, or .md file, or paste the policy text.",
        });
      }
    },
    [handlePdfSelected]
  );

  const handleSample = useCallback(() => {
    setPdf(null);
    setText(SAMPLE_INSURANCE_POLICY);
    setError(null);
    setScrubSummary(null);
  }, []);

  const handleNewScan = useCallback(() => {
    setReport(null);
    setStatus("idle");
    setStage(1);
    setError(null);
    setScrubSummary(null);
  }, []);

  const startCooldown = useCallback((seconds: number) => {
    setCooldownSeconds(Math.max(1, Math.min(3600, Math.round(seconds))));
  }, []);

  const handleScan = useCallback(async () => {
    const sourceText = text.trim();
    if (!pdf && !sourceText) return;

    setError(null);
    setStatus("hashing");
    setStage(1);
    setReport(null);

    let hash: string;
    let workingText: string | undefined;
    let scrubMessage: string | null = null;

    if (pdf) {
      hash = await sha256Hex(pdf.bytes);
    } else {
      hash = await sha256Hex(sourceText);
      if (scrubEnabled) {
        const scrubbed = scrubPii(sourceText);
        workingText = scrubbed.text;
        if (scrubbed.totalRedactions > 0) {
          const breakdown = Object.entries(scrubbed.counts)
            .map(([label, count]) => `${count} ${label}`)
            .join(", ");
          scrubMessage = `PII scrubber redacted ${scrubbed.totalRedactions} item(s) before upload: ${breakdown}.`;
        } else {
          scrubMessage =
            "PII scrubber ran — no email addresses, phone numbers, tax IDs, or street addresses found in the pasted policy text.";
        }
      } else {
        workingText = sourceText;
      }
    }

    setScrubSummary(scrubMessage);

    const cached = getCachedGapReport(hash);
    if (cached) {
      setReport(cached);
      setStatus("done");
      return;
    }

    setStatus("analyzing");
    setStage(2);
    if (stageTimerRef.current !== null) {
      window.clearTimeout(stageTimerRef.current);
    }
    stageTimerRef.current = window.setTimeout(() => {
      setStage(3);
    }, 5000);

    try {
      const response = await fetch("/api/insurance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          policyText: workingText,
          pdfBase64: pdf?.base64,
          fileName: pdf?.fileName,
          sha256Hash: hash,
        }),
      });
      const data: unknown = await response.json();

      if (!response.ok) {
        const payload = data as ApiErrorResponseBody;
        const apiError: AppError = {
          code: payload?.error?.code ?? "UPSTREAM_ERROR",
          message:
            payload?.error?.message ??
            `Insurance gap scan failed with status ${response.status}.`,
          retryAfterSeconds: payload?.error?.retryAfterSeconds,
          setupUrl: payload?.error?.setupUrl,
        };
        setError(apiError);
        setStatus("idle");
        if (apiError.code === "MISSING_API_KEY") {
          setKeyBanner(apiError.message);
        } else if (apiError.code === "RATE_LIMITED") {
          startCooldown(apiError.retryAfterSeconds ?? 60);
        }
        return;
      }

      const body = data as InsuranceScanResponseBody;
      if (!body?.report || !Array.isArray(body.report.findings)) {
        setError({
          code: "INVALID_RESPONSE",
          message:
            "The server returned an unexpected response. Please retry the gap scan.",
        });
        setStatus("idle");
        return;
      }

      saveGapReport(body.report, hash);
      setHistory(getInsuranceHistory());
      setReport(body.report);
      setStatus("done");
    } catch {
      setError({
        code: "NETWORK",
        message:
          "Network error while contacting /api/insurance. Check your connection and retry.",
      });
      setStatus("idle");
    } finally {
      if (stageTimerRef.current !== null) {
        window.clearTimeout(stageTimerRef.current);
        stageTimerRef.current = null;
      }
    }
  }, [pdf, scrubEnabled, startCooldown, text]);

  const handleHistoryOpen = useCallback((entry: InsuranceHistoryEntry) => {
    const cached = getCachedGapReport(entry.hash);
    if (!cached) {
      setError({
        code: "CACHE_MISS",
        message:
          "The cached report for this entry is no longer available. Re-run the gap scan from the ingestion view.",
      });
      return;
    }
    setError(null);
    setReport(cached);
    setStatus("done");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const handleHistoryDelete = useCallback((entry: InsuranceHistoryEntry) => {
    deleteInsuranceHistoryEntry(entry.hash);
    setHistory(getInsuranceHistory());
  }, []);

  const busy = status === "hashing" || status === "analyzing";
  const hasSource = pdf !== null || text.trim().length > 0;
  const textTooLong = text.length > MAX_TEXT_CHARS;
  const canScan = !busy && hasSource && cooldownSeconds === 0 && !textTooLong;

  if (status === "done" && report) {
    return (
      <InsuranceGapWorkspace
        report={report}
        onNewScan={handleNewScan}
      />
    );
  }

  return (
    <div className="space-y-6">
      {keyBanner && (
        <section className="rounded-xl border border-[#FFB800]/40 bg-[#FFB800]/5 p-5">
          <div className="flex items-start justify-between gap-4">
            <div className="flex gap-3">
              <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-[#FFB800]" />
              <div className="space-y-2">
                <h2 className="text-sm font-semibold text-[#FFB800]">
                  Set up your free Gemini API key to run gap scans
                </h2>
                <ol className="list-decimal space-y-1 pl-4 text-xs leading-relaxed text-[#D4D4D8]">
                  <li>
                    Open{" "}
                    <a
                      href={keyBanner?.match(/https?:\/\/\S+/)?.[0] ?? SETUP_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#00E5FF] underline decoration-[#00E5FF]/40 hover:decoration-[#00E5FF]"
                    >
                      Google AI Studio — API keys{" "}
                      <ExternalLink className="inline h-3 w-3" />
                    </a>{" "}
                    and create a free key.
                  </li>
                  <li>
                    Create a{" "}
                    <code className="rounded bg-black px-1.5 py-0.5 font-mono text-[11px] text-[#00F5D4]">
                      .env.local
                    </code>{" "}
                    file in the project root (copy{" "}
                    <code className="rounded bg-black px-1.5 py-0.5 font-mono text-[11px] text-[#00F5D4]">
                      .env.example
                    </code>
                    ).
                  </li>
                  <li>
                    Add the line{" "}
                    <code className="rounded bg-black px-1.5 py-0.5 font-mono text-[11px] text-[#00F5D4]">
                      GEMINI_API_KEY=your-key-here
                    </code>{" "}
                    and restart the dev server (
                    <code className="rounded bg-black px-1.5 py-0.5 font-mono text-[11px] text-[#00F5D4]">
                      npm run dev
                    </code>
                    ).
                  </li>
                </ol>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setKeyBanner(null)}
              className="rounded p-1 text-[#A1A1AA] hover:text-[#FAFAFA]"
              aria-label="Dismiss setup banner"
            >
              ✕
            </button>
          </div>
        </section>
      )}

      <section className="rounded-xl border border-[#27272A] bg-[#09090B] shadow-[0_0_40px_rgba(0,229,255,0.04)]">
        <div className="border-b border-[#27272A] px-5 py-4">
          <h2 className="text-sm font-semibold text-[#FAFAFA]">
            Ingest an insurance policy
          </h2>
          <p className="mt-0.5 text-xs text-[#A1A1AA]">
            Upload a PDF or paste your policy — the declarations page is
            enough. Files are processed in memory and never written to disk.
          </p>
        </div>

        <div className="space-y-5 p-5">
          <div className="flex items-center gap-1 rounded-lg border border-[#27272A] bg-black p-1">
            <button
              type="button"
              onClick={() => setTab("upload")}
              className={`flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-2 text-xs font-medium transition ${
                tab === "upload"
                  ? "bg-[#09090B] text-[#FAFAFA] shadow-[inset_0_0_0_1px_#27272A]"
                  : "text-[#A1A1AA] hover:text-[#FAFAFA]"
              }`}
            >
              <Upload className="h-3.5 w-3.5" />
              Upload File
            </button>
            <button
              type="button"
              onClick={() => setTab("paste")}
              className={`flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-2 text-xs font-medium transition ${
                tab === "paste"
                  ? "bg-[#09090B] text-[#FAFAFA] shadow-[inset_0_0_0_1px_#27272A]"
                  : "text-[#A1A1AA] hover:text-[#FAFAFA]"
              }`}
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              Paste Text
            </button>
          </div>

          {tab === "upload" ? (
            <div>
              <div
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragOver(false);
                  handleFiles(event.dataTransfer.files);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-6 py-12 text-center transition ${
                  dragOver
                    ? "border-[#00E5FF]/70 bg-[#00E5FF]/5"
                    : "border-[#3F3F46] bg-black hover:border-[#00E5FF]/40 hover:bg-[#00E5FF]/[0.03]"
                }`}
              >
                <Upload className="h-8 w-8 text-[#00E5FF]" />
                <p className="mt-3 text-sm font-medium text-[#FAFAFA]">
                  Drag &amp; drop your policy here
                </p>
                <p className="mt-1 text-xs text-[#A1A1AA]">
                  or click to browse — .pdf, .txt, .md (PDF up to 10 MB, text
                  up to 120,000 characters)
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.txt,.md"
                  className="hidden"
                  onChange={(event) => {
                    handleFiles(event.target.files);
                    event.target.value = "";
                  }}
                />
              </div>
              {pdf && (
                <div className="mt-3 flex items-center justify-between rounded-lg border border-[#00F5D4]/40 bg-[#00F5D4]/5 px-3 py-2">
                  <span className="flex items-center gap-2 text-xs text-[#00F5D4]">
                    <FileText className="h-3.5 w-3.5" />
                    <span className="font-mono">{pdf.fileName}</span>
                    <span className="text-[#A1A1AA]">
                      ({(pdf.sizeBytes / (1024 * 1024)).toFixed(2)} MB)
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setPdf(null)}
                    className="rounded p-1 text-[#A1A1AA] hover:text-[#FF2A5F]"
                    aria-label="Remove file"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div>
              <textarea
                value={text}
                onChange={(event) => {
                  setText(event.target.value);
                  if (pdf) setPdf(null);
                }}
                placeholder="Paste your policy text here — the declarations page is enough."
                rows={10}
                className="w-full resize-y rounded-lg border border-[#27272A] bg-black px-3 py-3 font-mono text-xs leading-relaxed text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#00E5FF]/60 focus:outline-none focus:ring-1 focus:ring-[#00E5FF]/40"
              />
              <div className="mt-1 flex items-center justify-between text-[11px]">
                <span className="text-[#A1A1AA]">
                  {text.length.toLocaleString()} /{" "}
                  {MAX_TEXT_CHARS.toLocaleString()} characters
                </span>
                {textTooLong && (
                  <span className="flex items-center gap-1 text-[#FF2A5F]">
                    <FileWarning className="h-3 w-3" />
                    Exceeds the 120,000 character limit
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-[#A1A1AA]">
              <button
                type="button"
                role="switch"
                aria-checked={scrubEnabled}
                onClick={() => setScrubEnabled(!scrubEnabled)}
                className={`relative h-5 w-9 shrink-0 rounded-full transition ${
                  scrubEnabled ? "bg-[#00F5D4]/70" : "bg-[#27272A]"
                }`}
              >
                <span
                  className={`absolute top-0.5 h-4 w-4 rounded-full bg-black transition-all ${
                    scrubEnabled ? "left-[18px]" : "left-0.5"
                  }`}
                />
              </button>
              <span className="flex items-center gap-1.5">
                <EyeOff className="h-3.5 w-3.5 text-[#00F5D4]" />
                Client-Side PII Scrubber
                <span className="hidden text-[#52525B] md:inline">
                  (emails, phones, SSNs/EINs, addresses)
                </span>
              </span>
            </label>

            <button
              type="button"
              onClick={handleSample}
              disabled={busy}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-[#27272A] px-3 py-2 text-xs text-[#A1A1AA] transition hover:border-[#B537F2]/60 hover:text-[#B537F2] disabled:opacity-50"
            >
              <ScanSearch className="h-3.5 w-3.5" />
              Load Sample Policy
            </button>
          </div>

          {scrubSummary && (
            <p className="rounded-lg border border-[#00F5D4]/30 bg-[#00F5D4]/5 px-3 py-2 text-[11px] text-[#00F5D4]">
              {scrubSummary}
            </p>
          )}

          <button
            type="button"
            onClick={handleScan}
            disabled={!canScan}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#00E5FF] to-[#B537F2] px-4 py-3 text-sm font-semibold text-black shadow-[0_0_24px_rgba(0,229,255,0.25)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
          >
            {busy ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Scanning policy...
              </>
            ) : cooldownSeconds > 0 ? (
              <>
                Rate limited — retry available in{" "}
                <span className="font-mono">{cooldownSeconds}s</span>
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                Find My Gaps
              </>
            )}
          </button>

          {busy && (
            <ol className="space-y-2">
              {STAGES.map((label, index) => {
                const stageNumber = index + 1;
                const active = stage === stageNumber;
                const done = stage > stageNumber;
                return (
                  <li
                    key={label}
                    className={`flex items-center gap-2.5 text-xs ${
                      active
                        ? "text-[#00E5FF]"
                        : done
                          ? "text-[#00F5D4]"
                          : "text-[#52525B]"
                    }`}
                  >
                    {done ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : active ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <span className="h-3.5 w-3.5 rounded-full border border-[#3F3F46]" />
                    )}
                    <span className="font-mono">
                      {stageNumber}. {label}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-[#27272A] pt-3 text-[10px] text-[#A1A1AA]">
            <span className="flex items-center gap-1">
              <EyeOff className="h-3 w-3 text-[#00E5FF]" />
              Zero-Retention Processing
            </span>
            <span className="flex items-center gap-1">
              <Sparkles className="h-3 w-3 text-[#B537F2]" />
              Free-Tier Gemini 3.8 Flash Powered
            </span>
          </div>
        </div>
      </section>

      {error && (
        <section className="rounded-xl border border-[#FF2A5F]/40 bg-[#FF2A5F]/5 p-4">
          <p className="text-xs leading-relaxed text-[#FF2A5F]">
            <span className="font-mono font-semibold">[{error.code}]</span>{" "}
            {error.message}
          </p>
        </section>
      )}

      <section>
        <h2 className="flex items-center gap-2 text-sm font-semibold text-[#FAFAFA]">
          <History className="h-4 w-4 text-[#00E5FF]" />
          Recent Gap Scans
          <span className="font-mono text-[10px] font-normal text-[#52525B]">
            ({history.length}/20 · cached locally, never uploaded twice)
          </span>
        </h2>
        {history.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-[#27272A] bg-[#09090B] px-4 py-6 text-center text-xs text-[#52525B]">
            No gap scans yet. Load the sample policy and run your first scan.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {history.map((entry) => (
              <li
                key={entry.hash}
                className="flex items-center justify-between gap-3 rounded-lg border border-[#27272A] bg-[#09090B] px-4 py-3 transition hover:border-[#3F3F46]"
              >
                <button
                  type="button"
                  onClick={() => handleHistoryOpen(entry)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <span className="font-mono text-lg font-bold text-[#FAFAFA]">
                    {entry.overallCoverageScore}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${gapVerdictBadgeClass(
                      entry.verdict
                    )}`}
                  >
                    {entry.verdict}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-xs text-[#D4D4D8]">
                    {entry.policyTitle}
                  </span>
                  <span className="hidden shrink-0 text-[10px] text-[#52525B] lg:block">
                    {new Date(entry.savedAt).toLocaleString()}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleHistoryDelete(entry)}
                  className="shrink-0 rounded p-1.5 text-[#52525B] transition hover:text-[#FF2A5F]"
                  aria-label={`Delete cached gap scan for ${entry.policyTitle}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
