"use client";

import { useCallback, useRef, useState } from "react";
import {
  Upload,
  FileText,
  ClipboardPaste,
  ShieldCheck,
  EyeOff,
  Sparkles,
  Loader2,
  Check,
  FileWarning,
  X,
  ScanSearch,
} from "lucide-react";
import {
  CONTRACT_PRESETS,
  PRESET_LABELS,
  SIGNER_ROLE_SHORT_LABELS,
  SIGNER_ROLES,
  type AuditStatus,
  type ContractPreset,
  type SignerRole,
} from "@/types/audit";

export const MAX_TEXT_CHARS = 120_000;
export const MAX_PDF_BYTES = 10 * 1024 * 1024;

const STAGES = [
  "Scrubbing & hashing document...",
  "Auditing clauses with free OpenRouter models...",
  "Generating counter-proposals...",
];

interface UploadZoneProps {
  preset: ContractPreset;
  onPresetChange: (preset: ContractPreset) => void;
  signerRole: SignerRole;
  onSignerRoleChange: (role: SignerRole) => void;
  scrubEnabled: boolean;
  onScrubToggle: (enabled: boolean) => void;
  text: string;
  onTextChange: (text: string) => void;
  pdf: {
    fileName: string;
    sizeBytes: number;
    pageCount: number;
    charCount: number;
  } | null;
  onPdfSelected: (file: File) => void;
  onPdfClear: () => void;
  onSample: () => void;
  onAnalyze: () => void;
  onFileReadError: (message: string) => void;
  status: AuditStatus;
  stage: number;
  cooldownSeconds: number;
  scrubSummary: string | null;
}

export default function UploadZone({
  preset,
  onPresetChange,
  signerRole,
  onSignerRoleChange,
  scrubEnabled,
  onScrubToggle,
  text,
  onTextChange,
  pdf,
  onPdfSelected,
  onPdfClear,
  onSample,
  onAnalyze,
  onFileReadError,
  status,
  stage,
  cooldownSeconds,
  scrubSummary,
}: UploadZoneProps) {
  const [tab, setTab] = useState<"upload" | "paste">("upload");
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const busy = status === "hashing" || status === "analyzing";
  const hasSource = pdf !== null || text.trim().length > 0;
  const textTooLong = text.length > MAX_TEXT_CHARS;
  const canAnalyze = !busy && hasSource && cooldownSeconds === 0 && !textTooLong;

  const handleFiles = useCallback(
    (files: FileList | null) => {
      if (!files || files.length === 0) return;
      const file = files[0];
      const name = file.name.toLowerCase();
      if (name.endsWith(".pdf")) {
        if (file.size > MAX_PDF_BYTES) {
          onFileReadError(
            `${file.name} is ${(file.size / (1024 * 1024)).toFixed(1)} MB — the limit is 10 MB.`
          );
          return;
        }
        onPdfSelected(file);
      } else if (name.endsWith(".txt") || name.endsWith(".md")) {
        if (file.size > MAX_PDF_BYTES) {
          onFileReadError(`${file.name} is too large (limit 10 MB).`);
          return;
        }
        file
          .text()
          .then((content) => {
            if (content.length > MAX_TEXT_CHARS) {
              onFileReadError(
                `${file.name} contains ${content.length.toLocaleString()} characters — the limit is ${MAX_TEXT_CHARS.toLocaleString()}.`
              );
              return;
            }
            onPdfClear();
            onTextChange(content);
            setTab("paste");
          })
          .catch(() => onFileReadError(`Could not read ${file.name}.`));
      } else {
        onFileReadError(
          "Unsupported file type. Upload a .pdf, .txt, or .md file, or paste the contract text."
        );
      }
    },
    [onFileReadError, onPdfClear, onPdfSelected, onTextChange]
  );

  return (
    <section className="rounded-xl border border-[#27272A] bg-[#09090B] shadow-[0_0_40px_rgba(0,229,255,0.04)]">
      <div className="border-b border-[#27272A] px-5 py-4">
        <h2 className="text-sm font-semibold text-[#FAFAFA]">
          Ingest a contract
        </h2>
        <p className="mt-0.5 text-xs text-[#A1A1AA]">
          Upload a PDF or paste legalese. Files are processed in memory and
          never written to disk.
        </p>
      </div>

      <div className="space-y-5 p-5">
        <div>
          <label className="mb-2 block text-[11px] font-medium uppercase tracking-wider text-[#A1A1AA]">
            Contract Preset Lens
          </label>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {CONTRACT_PRESETS.map((value) => {
              const active = preset === value;
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => onPresetChange(value)}
                  className={`rounded-lg border px-3 py-2.5 text-left text-xs transition ${
                    active
                      ? "border-[#00E5FF]/60 bg-[#00E5FF]/10 text-[#00E5FF] shadow-[0_0_12px_rgba(0,229,255,0.15)]"
                      : "border-[#27272A] bg-black text-[#A1A1AA] hover:border-[#3F3F46] hover:text-[#FAFAFA]"
                  }`}
                >
                  {PRESET_LABELS[value]}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className="mb-2 block text-[11px] font-medium uppercase tracking-wider text-[#A1A1AA]">
            I Am Signing As
          </label>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {SIGNER_ROLES.map((role) => {
              const active = signerRole === role;
              return (
                <button
                  key={role}
                  type="button"
                  onClick={() => onSignerRoleChange(role)}
                  className={`rounded-lg border px-3 py-2.5 text-left text-xs transition ${
                    active
                      ? "border-[#B537F2]/60 bg-[#B537F2]/10 text-[#B537F2] shadow-[0_0_12px_rgba(181,55,242,0.15)]"
                      : "border-[#27272A] bg-black text-[#A1A1AA] hover:border-[#3F3F46] hover:text-[#FAFAFA]"
                  }`}
                >
                  {SIGNER_ROLE_SHORT_LABELS[role].replace("Signing as: ", "")}
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-[10px] leading-relaxed text-[#52525B]">
            {SIGNER_ROLE_SHORT_LABELS[signerRole]} — the same clause can protect
            one side and trap the other; findings are scored from this side.
          </p>
        </div>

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
                Drag &amp; drop your contract here
              </p>
              <p className="mt-1 text-xs text-[#A1A1AA]">
                or click to browse — .pdf, .txt, .md (PDF up to 10 MB, text up
                to 120,000 characters)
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
                    ({(pdf.sizeBytes / (1024 * 1024)).toFixed(2)} MB ·{" "}
                    {pdf.pageCount} {pdf.pageCount === 1 ? "page" : "pages"} ·{" "}
                    {pdf.charCount.toLocaleString()} chars extracted)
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
            )}
          </div>
        ) : (
          <div>
            <textarea
              value={text}
              onChange={(event) => {
                onTextChange(event.target.value);
              }}
              placeholder="Paste the full contract text here — the fine print matters most."
              rows={10}
              className="w-full resize-y rounded-lg border border-[#27272A] bg-black px-3 py-3 font-mono text-xs leading-relaxed text-[#FAFAFA] placeholder:text-[#52525B] focus:border-[#00E5FF]/60 focus:outline-none focus:ring-1 focus:ring-[#00E5FF]/40"
            />
            <div className="mt-1 flex items-center justify-between text-[11px]">
              <span className="text-[#A1A1AA]">
                {text.length.toLocaleString()} / {MAX_TEXT_CHARS.toLocaleString()} characters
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
              onClick={() => onScrubToggle(!scrubEnabled)}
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
            onClick={onSample}
            disabled={busy}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-[#27272A] px-3 py-2 text-xs text-[#A1A1AA] transition hover:border-[#B537F2]/60 hover:text-[#B537F2] disabled:opacity-50"
          >
            <ScanSearch className="h-3.5 w-3.5" />
            Load Sample Predatory Contract
          </button>
        </div>

        {scrubSummary && (
          <p className="rounded-lg border border-[#00F5D4]/30 bg-[#00F5D4]/5 px-3 py-2 text-[11px] text-[#00F5D4]">
            {scrubSummary}
          </p>
        )}

        <button
          type="button"
          onClick={onAnalyze}
          disabled={!canAnalyze}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#00E5FF] to-[#B537F2] px-4 py-3 text-sm font-semibold text-black shadow-[0_0_24px_rgba(0,229,255,0.25)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
        >
          {busy ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Auditing contract...
            </>
          ) : cooldownSeconds > 0 ? (
            <>
              Rate limited — retry available in{" "}
              <span className="font-mono">{cooldownSeconds}s</span>
            </>
          ) : (
            <>
              <Sparkles className="h-4 w-4" />
              Run Risk Audit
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
            <ShieldCheck className="h-3 w-3 text-[#00F5D4]" />
            Zero-Retention Processing
          </span>
          <span className="flex items-center gap-1">
            <EyeOff className="h-3 w-3 text-[#00E5FF]" />
            Client-Side PII Scrubber
          </span>
          <span className="flex items-center gap-1">
            <Sparkles className="h-3 w-3 text-[#B537F2]" />
            OpenRouter Free Models
          </span>
        </div>
      </div>
    </section>
  );
}
