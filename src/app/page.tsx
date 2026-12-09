"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ExternalLink,
  FileSignature,
  History,
  KeyRound,
  Sparkles,
  Trash2,
  Umbrella,
} from "lucide-react";
import {
  type ApiErrorResponseBody,
  type AnalyzeResponseBody,
  PRESET_LABELS,
  SIGNER_ROLE_LABELS,
  type AuditStatus,
  type ContractAuditReport,
  type ContractPreset,
  type SignerRole,
  SUGGESTED_SIGNER_ROLES,
} from "@/types/audit";
import { arrayBufferToBase64, sha256Hex } from "@/lib/hash";
import { SAMPLE_CONTRACT } from "@/lib/sampleContract";
import { scrubPii } from "@/lib/piiScrubber";
import {
  deleteHistoryEntry,
  getCachedReport,
  getHistory,
  saveReport,
  type HistoryEntry,
} from "@/lib/reportCache";
import UploadZone from "@/components/UploadZone";
import AuditWorkspace from "@/components/AuditWorkspace";
import DiffModal from "@/components/DiffModal";
import InsuranceFlow from "@/components/InsuranceFlow";
import { verdictBadgeClass } from "@/lib/severity";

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

export default function Home() {
  const [preset, setPreset] = useState<ContractPreset>("freelancer_msa");
  const [signerRole, setSignerRole] = useState<SignerRole>("vendor_consultant");
  const [scrubEnabled, setScrubEnabled] = useState(true);
  const [text, setText] = useState("");
  const [pdf, setPdf] = useState<PdfSource | null>(null);
  const [status, setStatus] = useState<AuditStatus>("idle");
  const [stage, setStage] = useState(1);
  const [report, setReport] = useState<ContractAuditReport | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [keyBanner, setKeyBanner] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [scrubSummary, setScrubSummary] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [diffOpen, setDiffOpen] = useState(false);
  const [mode, setMode] = useState<"contracts" | "insurance">("contracts");
  const stageTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setHistory(getHistory());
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

  const handlePdfClear = useCallback(() => {
    setPdf(null);
  }, []);

  const handleSample = useCallback(() => {
    setPdf(null);
    setText(SAMPLE_CONTRACT);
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

  const handleAnalyze = useCallback(async () => {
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
          scrubMessage = "PII scrubber ran — no email addresses, phone numbers, tax IDs, or street addresses found in the pasted text.";
        }
      } else {
        workingText = sourceText;
      }
    }

    setScrubSummary(scrubMessage);

    const cached = getCachedReport(hash, preset, signerRole);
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
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          signerRole,
          preset,
          contractText: workingText,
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
            `Analysis failed with status ${response.status}.`,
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

      const body = data as AnalyzeResponseBody;
      if (!body?.report || !Array.isArray(body.report.clauses)) {
        setError({
          code: "INVALID_RESPONSE",
          message:
            "The server returned an unexpected response. Please retry the audit.",
        });
        setStatus("idle");
        return;
      }

      saveReport(body.report, hash);
      setHistory(getHistory());
      setReport(body.report);
      setStatus("done");
    } catch {
      setError({
        code: "NETWORK",
        message:
          "Network error while contacting /api/analyze. Check your connection and retry.",
      });
      setStatus("idle");
    } finally {
      if (stageTimerRef.current !== null) {
        window.clearTimeout(stageTimerRef.current);
        stageTimerRef.current = null;
      }
    }
  }, [pdf, preset, signerRole, scrubEnabled, startCooldown, text]);

  const handleHistoryOpen = useCallback(
    (entry: HistoryEntry) => {
      const cached = getCachedReport(
        entry.hash,
        entry.preset,
        entry.signerRole
      );
      if (!cached) {
        setHistoryError(
          "The cached report for this entry is no longer available. Re-run the audit from the ingestion view."
        );
        return;
      }
      setHistoryError(null);
      setReport(cached);
      setStatus("done");
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    []
  );

  const handleHistoryDelete = useCallback((entry: HistoryEntry) => {
    deleteHistoryEntry(entry.hash, entry.preset, entry.signerRole);
    setHistory(getHistory());
  }, []);

  const handleModeChange = useCallback((next: "contracts" | "insurance") => {
    setMode(next);
    if (next === "insurance") {
      setDiffOpen(false);
    }
    window.scrollTo({ top: 0 });
  }, []);

  return (
    <div className="space-y-8">
      <div className="flex justify-center">
        <div className="flex w-full max-w-md gap-1 rounded-xl border border-[#27272A] bg-[#09090B] p-1">
          <button
            type="button"
            onClick={() => handleModeChange("contracts")}
            aria-pressed={mode === "contracts"}
            className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition ${
              mode === "contracts"
                ? "bg-black text-[#00E5FF] shadow-[inset_0_0_0_1px_rgba(0,229,255,0.6),0_0_16px_rgba(0,229,255,0.15)]"
                : "text-[#A1A1AA] hover:text-[#FAFAFA]"
            }`}
          >
            <FileSignature className="h-4 w-4" />
            Contracts
          </button>
          <button
            type="button"
            onClick={() => handleModeChange("insurance")}
            aria-pressed={mode === "insurance"}
            className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition ${
              mode === "insurance"
                ? "bg-black text-[#00E5FF] shadow-[inset_0_0_0_1px_rgba(0,229,255,0.6),0_0_16px_rgba(0,229,255,0.15)]"
                : "text-[#A1A1AA] hover:text-[#FAFAFA]"
            }`}
          >
            <Umbrella className="h-4 w-4" />
            Insurance
          </button>
        </div>
      </div>

      {mode === "insurance" ? (
        <InsuranceFlow />
      ) : status !== "done" || !report ? (
        <>
          <section className="pt-4 text-center sm:pt-8">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#00E5FF]/30 bg-[#00E5FF]/5 px-3 py-1 text-[11px] font-medium text-[#00E5FF]">
              <Sparkles className="h-3 w-3" />
              Single-pass structured clause audit
            </span>
            <h1 className="mx-auto mt-4 max-w-3xl text-3xl font-bold leading-tight tracking-tight text-[#FAFAFA] sm:text-5xl">
              Read the{" "}
              <span className="bg-gradient-to-r from-[#00E5FF] to-[#B537F2] bg-clip-text text-transparent">
                fine print
              </span>{" "}
              before it reads you.
            </h1>
            <p className="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-[#A1A1AA] sm:text-base">
              ClauseGuard AI audits contracts clause-by-clause, exposing
              predatory auto-renewals, unlimited liability, IP land-grabs, and
              hidden fees — then drafts the counter-proposal redline for you.
            </p>
          </section>

          {keyBanner && (
            <section className="rounded-xl border border-[#FFB800]/40 bg-[#FFB800]/5 p-5">
              <div className="flex items-start justify-between gap-4">
                <div className="flex gap-3">
                  <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-[#FFB800]" />
                  <div className="space-y-2">
                    <h2 className="text-sm font-semibold text-[#FFB800]">
                      Set up your free Gemini API key to run audits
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
                          Google AI Studio — API keys <ExternalLink className="inline h-3 w-3" />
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

          <UploadZone
            preset={preset}
            onPresetChange={(next) => {
              setPreset(next);
              setSignerRole(SUGGESTED_SIGNER_ROLES[next]);
              setReport(null);
              setStatus("idle");
            }}
            signerRole={signerRole}
            onSignerRoleChange={(role) => {
              setSignerRole(role);
              setReport(null);
              setStatus("idle");
            }}
            scrubEnabled={scrubEnabled}
            onScrubToggle={setScrubEnabled}
            text={text}
            onTextChange={(next) => {
              setText(next);
              if (pdf) setPdf(null);
            }}
            pdf={pdf ? { fileName: pdf.fileName, sizeBytes: pdf.sizeBytes } : null}
            onPdfSelected={handlePdfSelected}
            onPdfClear={handlePdfClear}
            onSample={handleSample}
            onAnalyze={handleAnalyze}
            onFileReadError={(message) =>
              setError({ code: "FILE_READ", message })
            }
            status={status}
            stage={stage}
            cooldownSeconds={cooldownSeconds}
            scrubSummary={scrubSummary}
          />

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
              Recent Audits
              <span className="font-mono text-[10px] font-normal text-[#52525B]">
                ({history.length}/20 · cached locally, never uploaded twice)
              </span>
            </h2>
            {historyError && (
              <p className="mt-2 text-[11px] text-[#FFB800]">{historyError}</p>
            )}
            {history.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-[#27272A] bg-[#09090B] px-4 py-6 text-center text-xs text-[#52525B]">
                No audits yet. Load the sample predatory contract and run your
                first scan.
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {history.map((entry) => (
                  <li
                    key={`${entry.hash}:${entry.preset}`}
                    className="flex items-center justify-between gap-3 rounded-lg border border-[#27272A] bg-[#09090B] px-4 py-3 transition hover:border-[#3F3F46]"
                  >
                    <button
                      type="button"
                      onClick={() => handleHistoryOpen(entry)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <span className="font-mono text-lg font-bold text-[#FAFAFA]">
                        {entry.overallRiskScore}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${verdictBadgeClass(
                          entry.verdict
                        )}`}
                      >
                        {entry.verdict}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-xs text-[#D4D4D8]">
                        {entry.contractTitle}
                      </span>
                      <span className="hidden shrink-0 text-[10px] text-[#52525B] lg:block">
                        {PRESET_LABELS[entry.preset]} ·{" "}
                        {SIGNER_ROLE_LABELS[entry.signerRole].split(" (")[0]} ·{" "}
                        {new Date(entry.savedAt).toLocaleString()}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleHistoryDelete(entry)}
                      className="shrink-0 rounded p-1.5 text-[#52525B] transition hover:text-[#FF2A5F]"
                      aria-label={`Delete cached audit for ${entry.contractTitle}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : (
        <AuditWorkspace
          report={report}
          onNewScan={handleNewScan}
          onOpenDiff={() => setDiffOpen(true)}
        />
      )}

      {diffOpen && report && mode === "contracts" && (
        <DiffModal report={report} onClose={() => setDiffOpen(false)} />
      )}
    </div>
  );
}
