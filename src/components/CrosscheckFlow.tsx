"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Check,
  ClipboardPaste,
  EyeOff,
  FileSignature,
  FileText,
  FileWarning,
  GitCompareArrows,
  History,
  KeyRound,
  Loader2,
  ScanSearch,
  Sparkles,
  Trash2,
  Upload,
  Umbrella,
  X,
} from "lucide-react";
import { type AuditStatus } from "@/types/audit";
import {
  type CrosscheckReport,
  type CrosscheckResponseBody,
} from "@/types/crosscheck";
import { postJsonApi } from "@/lib/apiClient";
import { sha256Hex } from "@/lib/hash";
import { extractPdfText } from "@/lib/pdfText";
import { SAMPLE_CONTRACT } from "@/lib/sampleContract";
import { SAMPLE_INSURANCE_POLICY } from "@/lib/sampleInsurancePolicy";
import {
  deleteCrosscheckHistoryEntry,
  getCachedCrosscheckReport,
  getCrosscheckHistory,
  saveCrosscheckReport,
  type CrosscheckHistoryEntry,
} from "@/lib/crosscheckCache";
import { crosscheckVerdictBadgeClass } from "@/lib/severity";
import { MAX_PDF_BYTES, MAX_TEXT_CHARS } from "@/components/UploadZone";
import CrosscheckWorkspace from "@/components/CrosscheckWorkspace";

interface PdfSource {
  fileName: string;
  sizeBytes: number;
  text: string;
  pageCount: number;
  charCount: number;
}

interface AppError {
  code: string;
  message: string;
  retryAfterSeconds?: number;
  setupUrl?: string;
}

const SETUP_URL = "https://console.groq.com/keys";

const STAGES = [
  "Reading both documents...",
  "Decomposing contract insurance mandates...",
  "Scoring compliance with free Groq models...",
];

interface SourceState {
  text: string;
  pdf: PdfSource | null;
}

const EMPTY_SOURCE: SourceState = { text: "", pdf: null };

export default function CrosscheckFlow() {
  const [contract, setContract] = useState<SourceState>(EMPTY_SOURCE);
  const [policy, setPolicy] = useState<SourceState>(EMPTY_SOURCE);
  const [status, setStatus] = useState<AuditStatus>("idle");
  const [stage, setStage] = useState(1);
  const [report, setReport] = useState<CrosscheckReport | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [keyBanner, setKeyBanner] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [history, setHistory] = useState<CrosscheckHistoryEntry[]>([]);
  const stageTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setHistory(getCrosscheckHistory());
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

  const handleFile = useCallback(
    async (kind: "contract" | "policy", file: File) => {
      const setter = kind === "contract" ? setContract : setPolicy;
      try {
        if (file.name.toLowerCase().endsWith(".pdf")) {
          if (file.size > MAX_PDF_BYTES) {
            setError({
              code: "FILE_TOO_LARGE",
              message: `${file.name} is ${(file.size / (1024 * 1024)).toFixed(1)} MB — the limit is 10 MB.`,
            });
            return;
          }
          const { text, pageCount, charCount } = await extractPdfText(file);
          setter({
            text: "",
            pdf: { fileName: file.name, sizeBytes: file.size, text, pageCount, charCount },
          });
        } else if (
          file.name.toLowerCase().endsWith(".txt") ||
          file.name.toLowerCase().endsWith(".md")
        ) {
          const content = await file.text();
          if (content.length > MAX_TEXT_CHARS) {
            setError({
              code: "FILE_TOO_LARGE",
              message: `${file.name} contains ${content.length.toLocaleString()} characters — the limit is ${MAX_TEXT_CHARS.toLocaleString()}.`,
            });
            return;
          }
          setter({ text: content, pdf: null });
        } else {
          setError({
            code: "FILE_TYPE",
            message: "Unsupported file type. Upload a .pdf, .txt, or .md file, or paste the text.",
          });
          return;
        }
        setError(null);
      } catch (err) {
        setError({
          code: "FILE_READ",
          message:
            err instanceof Error
              ? err.message
              : `Could not read ${file.name}.`,
        });
      }
    },
    []
  );

  const handleSample = useCallback(() => {
    setContract({ text: SAMPLE_CONTRACT, pdf: null });
    setPolicy({ text: SAMPLE_INSURANCE_POLICY, pdf: null });
    setError(null);
  }, []);

  const handleNewScan = useCallback(() => {
    setReport(null);
    setStatus("idle");
    setStage(1);
    setError(null);
  }, []);

  const startCooldown = useCallback((seconds: number) => {
    setCooldownSeconds(Math.max(1, Math.min(3600, Math.round(seconds))));
  }, []);

  const sourceText = (source: SourceState) =>
    source.pdf ? source.pdf.text : source.text.trim();

  const hasContract = contract.pdf !== null || contract.text.trim().length > 0;
  const hasPolicy = policy.pdf !== null || policy.text.trim().length > 0;
  const busy = status === "hashing" || status === "analyzing";
  const canRun =
    !busy && hasContract && hasPolicy && cooldownSeconds === 0;

  const handleRun = useCallback(async () => {
    const contractText = sourceText(contract);
    const policyText = sourceText(policy);
    if (!contractText || !policyText) return;

    setError(null);
    setStatus("hashing");
    setStage(1);
    setReport(null);

    const hash = await sha256Hex(
      `${contractText}\u0000${policyText}`
    );

    const cached = getCachedCrosscheckReport(hash);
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

    const result = await postJsonApi<CrosscheckResponseBody>(
      "/api/crosscheck",
      {
        contractText,
        policyText,
        contractFileName: contract.pdf?.fileName,
        policyFileName: policy.pdf?.fileName,
      }
    );

    if (stageTimerRef.current !== null) {
      window.clearTimeout(stageTimerRef.current);
      stageTimerRef.current = null;
    }

    if (!result.ok) {
      const { code, message, retryAfterSeconds, setupUrl } = result.error;
      setError({ code, message, retryAfterSeconds, setupUrl });
      setStatus("idle");
      if (code === "MISSING_API_KEY") {
        setKeyBanner(message);
      } else if (code === "RATE_LIMITED") {
        startCooldown(retryAfterSeconds ?? 60);
      }
      return;
    }

    const body = result.data;
    if (!body?.report || !Array.isArray(body.report.requirementsMatrix)) {
      setError({
        code: "INVALID_RESPONSE",
        message:
          "The server returned an unexpected response. Please retry the crosscheck.",
      });
      setStatus("idle");
      return;
    }

    saveCrosscheckReport(body.report, hash);
    setHistory(getCrosscheckHistory());
    setReport(body.report);
    setStatus("done");
  }, [contract, policy, startCooldown]);

  const handleHistoryOpen = useCallback((entry: CrosscheckHistoryEntry) => {
    const cached = getCachedCrosscheckReport(entry.hash);
    if (!cached) {
      setError({
        code: "CACHE_MISS",
        message:
          "The cached report for this entry is no longer available. Re-run the crosscheck from the ingestion view.",
      });
      return;
    }
    setError(null);
    setReport(cached);
    setStatus("done");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const handleHistoryDelete = useCallback((entry: CrosscheckHistoryEntry) => {
    deleteCrosscheckHistoryEntry(entry.hash);
    setHistory(getCrosscheckHistory());
  }, []);

  if (status === "done" && report) {
    return <CrosscheckWorkspace report={report} onNewScan={handleNewScan} />;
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
                  Set up a free Groq API key to run crosschecks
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
                      Groq — API keys
                    </a>{" "}
                    and create a free key.
                  </li>
                  <li>
                    Add{" "}
                    <code className="rounded bg-black px-1.5 py-0.5 font-mono text-[11px] text-[#00F5D4]">
                      GROQ_API_KEY=your-key-here
                    </code>{" "}
                    to{" "}
                    <code className="rounded bg-black px-1.5 py-0.5 font-mono text-[11px] text-[#00F5D4]">
                      .env.local
                    </code>{" "}
                    and restart the server.
                  </li>
                  <li>
                    Optional: add{" "}
                    <code className="rounded bg-black px-1.5 py-0.5 font-mono text-[11px] text-[#00F5D4]">
                      OPENROUTER_API_KEY
                    </code>{" "}
                    as an automatic fallback provider.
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

      <section className="rounded-xl border border-[#27272A] bg-[#09090B] shadow-[0_0_40px_rgba(181,55,242,0.06)]">
        <div className="border-b border-[#27272A] px-5 py-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[#FAFAFA]">
            <GitCompareArrows className="h-4 w-4 text-[#B537F2]" />
            Contract ↔ Policy Crosscheck
          </h2>
          <p className="mt-0.5 text-xs text-[#A1A1AA]">
            Paste or upload the contract (with its insurance requirements) and
            your policy — the declarations page is enough. ClauseGuard AI
            verifies every mandate line-by-line and drafts both fixes.
          </p>
        </div>

        <div className="grid gap-5 p-5 lg:grid-cols-2">
          <SourcePanel
            icon={<FileSignature className="h-3.5 w-3.5" />}
            title="Contract"
            accent="#00E5FF"
            placeholder="Paste the contract text \u2014 it must include the insurance requirements section."
            source={contract}
            onTextChange={(text) => setContract({ text, pdf: null })}
            onPdfClear={() => setContract({ text: "", pdf: null })}
            onFile={(file) => handleFile("contract", file)}
          />
          <SourcePanel
            icon={<Umbrella className="h-3.5 w-3.5" />}
            title="Insurance Policy"
            accent="#B537F2"
            placeholder="Paste your policy or declarations page text here."
            source={policy}
            onTextChange={(text) => setPolicy({ text, pdf: null })}
            onPdfClear={() => setPolicy({ text: "", pdf: null })}
            onFile={(file) => handleFile("policy", file)}
          />
        </div>

        <div className="flex flex-col gap-3 border-t border-[#27272A] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <label className="flex items-center gap-2 text-xs text-[#A1A1AA]">
            <EyeOff className="h-3.5 w-3.5 text-[#00F5D4]" />
            Processed in memory — nothing is written to disk
          </label>
          <button
            type="button"
            onClick={handleSample}
            disabled={busy}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-[#27272A] px-3 py-2 text-xs text-[#A1A1AA] transition hover:border-[#B537F2]/60 hover:text-[#B537F2] disabled:opacity-50"
          >
            <ScanSearch className="h-3.5 w-3.5" />
            Load Sample Contract + Policy
          </button>
        </div>

        <div className="px-5 pb-5">
          <button
            type="button"
            onClick={handleRun}
            disabled={!canRun}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#00E5FF] to-[#B537F2] px-4 py-3 text-sm font-semibold text-black shadow-[0_0_24px_rgba(181,55,242,0.25)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
          >
            {busy ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Crosschecking documents...
              </>
            ) : cooldownSeconds > 0 ? (
              <>
                Rate limited — retry available in{" "}
                <span className="font-mono">{cooldownSeconds}s</span>
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                Run Compliance Crosscheck
              </>
            )}
          </button>

          {busy && (
            <ol className="mt-3 space-y-2">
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
          Recent Crosschecks
          <span className="font-mono text-[10px] font-normal text-[#52525B]">
            ({history.length}/10 · cached locally)
          </span>
        </h2>
        {history.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-[#27272A] bg-[#09090B] px-4 py-6 text-center text-xs text-[#52525B]">
            No crosschecks yet. Load the sample pair and run your first
            compliance audit.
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
                    {entry.complianceScore}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${crosscheckVerdictBadgeClass(
                      entry.verdict
                    )}`}
                  >
                    {entry.verdict}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-xs text-[#D4D4D8]">
                    {entry.contractTitle} ↔ {entry.policyTitle}
                  </span>
                  <span className="hidden shrink-0 text-[10px] text-[#52525B] lg:block">
                    {new Date(entry.savedAt).toLocaleString()}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleHistoryDelete(entry)}
                  className="shrink-0 rounded p-1.5 text-[#52525B] transition hover:text-[#FF2A5F]"
                  aria-label="Delete cached crosscheck"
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

interface SourcePanelProps {
  icon: ReactNode;
  title: string;
  accent: string;
  placeholder: string;
  source: SourceState;
  onTextChange: (text: string) => void;
  onPdfClear: () => void;
  onFile: (file: File) => void;
}

function SourcePanel({
  icon,
  title,
  accent,
  placeholder,
  source,
  onTextChange,
  onPdfClear,
  onFile,
}: SourcePanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const activeText = source.pdf ? source.pdf.text : source.text;
  const tooLong = activeText.length > MAX_TEXT_CHARS;

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragOver(false);
        const file = event.dataTransfer.files?.[0];
        if (file) onFile(file);
      }}
      className={`rounded-xl border p-4 transition ${
        dragOver ? "border-[#00E5FF]/70 bg-[#00E5FF]/5" : "border-[#27272A] bg-black"
      }`}
    >
      <div className="mb-2 flex items-center justify-between">
        <label
          className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider"
          style={{ color: accent }}
        >
          {icon}
          {title}
        </label>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex items-center gap-1 rounded-lg border border-[#27272A] px-2 py-1 text-[10px] text-[#A1A1AA] transition hover:border-[#3F3F46] hover:text-[#FAFAFA]"
        >
          <Upload className="h-3 w-3" />
          Upload
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.txt,.md"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) onFile(file);
            event.target.value = "";
          }}
        />
      </div>
      {source.pdf ? (
        <div className="flex items-center justify-between rounded-lg border border-[#00F5D4]/40 bg-[#00F5D4]/5 px-3 py-2">
          <span className="flex items-center gap-2 text-xs text-[#00F5D4]">
            <FileText className="h-3.5 w-3.5" />
            <span className="font-mono">{source.pdf.fileName}</span>
            <span className="text-[#A1A1AA]">
              ({source.pdf.pageCount} {source.pdf.pageCount === 1 ? "page" : "pages"}{" "}
              · {source.pdf.charCount.toLocaleString()} chars)
            </span>
          </span>
          <button
            type="button"
            onClick={onPdfClear}
            className="rounded p-1 text-[#A1A1AA] hover:text-[#FF2A5F]"
            aria-label="Remove file"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <textarea
          value={source.text}
          onChange={(event) => onTextChange(event.target.value)}
          placeholder={placeholder}
          rows={9}
          className="w-full resize-y rounded-lg border border-[#27272A] bg-[#09090B] px-3 py-3 font-mono text-xs leading-relaxed text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#00E5FF]/60 focus:outline-none focus:ring-1 focus:ring-[#00E5FF]/40"
        />
      )}
      <div className="mt-1 flex items-center justify-between text-[11px]">
        <span className="flex items-center gap-1 text-[#52525B]">
          <ClipboardPaste className="h-3 w-3" />
          {activeText.length.toLocaleString()} /{" "}
          {MAX_TEXT_CHARS.toLocaleString()} characters
        </span>
        {tooLong && (
          <span className="flex items-center gap-1 text-[#FF2A5F]">
            <FileWarning className="h-3 w-3" />
            Exceeds the limit
          </span>
        )}
      </div>
    </div>
  );
}
