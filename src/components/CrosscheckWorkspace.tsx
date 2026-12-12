"use client";

import { useState, type ReactNode } from "react";
import {
  BadgeCheck,
  CheckCircle2,
  Copy,
  FileSignature,
  FilePenLine,
  Quote,
  RotateCcw,
  ShieldQuestion,
  TriangleAlert,
  Umbrella,
  XCircle,
} from "lucide-react";
import {
  COMPLIANCE_STATUS_LABELS,
  type ComplianceRequirement,
  type ComplianceStatus,
  type CrosscheckReport,
} from "@/types/crosscheck";
import {
  complianceStatusBadgeClass,
  coverageScoreColor,
  crosscheckVerdictBadgeClass,
} from "@/lib/severity";

const PRIORITY_ORDER: Record<ComplianceRequirement["severity"], number> = {
  critical: 0,
  important: 1,
  consider: 2,
};

const PRIORITY_BADGE: Record<ComplianceRequirement["severity"], string> = {
  critical: "bg-[#FF2A5F]/10 border border-[#FF2A5F]/40 text-[#FF2A5F]",
  important: "bg-[#FFB800]/10 border border-[#FFB800]/40 text-[#FFB800]",
  consider: "bg-[#27272A] border border-[#3F3F46] text-[#A1A1AA]",
};

interface CrosscheckWorkspaceProps {
  report: CrosscheckReport;
  onNewScan: () => void;
}

export default function CrosscheckWorkspace({
  report,
  onNewScan,
}: CrosscheckWorkspaceProps) {
  const matrix = [...report.requirementsMatrix].sort((a, b) => {
    const statusRank = (status: ComplianceStatus) =>
      status === "FAIL_MISSING_OR_EXCLUDED"
        ? 0
        : status === "FAIL_LIMIT_SHORTFALL"
          ? 1
          : status === "WARN_UNVERIFIED"
            ? 2
            : 3;
    const byStatus = statusRank(a.status) - statusRank(b.status);
    if (byStatus !== 0) return byStatus;
    return PRIORITY_ORDER[a.severity] - PRIORITY_ORDER[b.severity];
  });

  const counts = {
    pass: matrix.filter((item) => item.status === "PASS").length,
    warn: matrix.filter((item) => item.status === "WARN_UNVERIFIED").length,
    limitFail: matrix.filter((item) => item.status === "FAIL_LIMIT_SHORTFALL")
      .length,
    missingFail: matrix.filter(
      (item) => item.status === "FAIL_MISSING_OR_EXCLUDED"
    ).length,
  };

  const actionItems = matrix.filter((item) => item.status !== "PASS");
  const passingItems = matrix.filter((item) => item.status === "PASS");
  const scoreColor = coverageScoreColor(report.complianceScore);
  const hasPolicyText = report.extractedPolicyText.trim().length > 0;

  return (
    <section className="space-y-4">
      <div className="rounded-xl border border-[#27272A] bg-[#09090B] p-5">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
          <div className="flex items-center gap-5">
            <div
              className="flex h-24 w-24 shrink-0 flex-col items-center justify-center rounded-full border-4"
              style={{ borderColor: scoreColor }}
              aria-label={`Compliance score ${report.complianceScore} out of 100`}
            >
              <span
                className="font-mono text-3xl font-bold leading-none"
                style={{ color: scoreColor }}
              >
                {report.complianceScore}
              </span>
              <span className="mt-1 text-[10px] uppercase tracking-wider text-[#A1A1AA]">
                / 100
              </span>
            </div>
            <div className="space-y-2">
              <span
                className={`inline-block rounded-full px-3 py-1 text-xs font-bold tracking-wide ${crosscheckVerdictBadgeClass(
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
                  {report.policyTitle}
                </span>
                {report.policyType && (
                  <span className="rounded-full border border-[#27272A] bg-black px-2 py-0.5 text-[#A1A1AA]">
                    {report.policyType}
                  </span>
                )}
                <span className="rounded-full border border-[#B537F2]/30 bg-[#B537F2]/5 px-2 py-0.5 text-[#B537F2]">
                  Compliance Crosscheck
                </span>
                <span className="rounded-full border border-[#27272A] bg-black px-2 py-0.5 font-mono text-[#A1A1AA]">
                  {report.modelUsed}
                </span>
              </div>
            </div>
          </div>

          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[#A1A1AA]">
              Contract-to-Policy Compliance Audit
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-[#D4D4D8]">
              {report.summary}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onNewScan}
              className="flex items-center gap-1.5 rounded-lg border border-[#27272A] bg-black px-3 py-2 text-xs text-[#A1A1AA] transition hover:border-[#FF2A5F]/50 hover:text-[#FF2A5F]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Run New Crosscheck
            </button>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatusCount label="Passed" value={counts.pass} color="#00F5D4" />
          <StatusCount label="Unverified" value={counts.warn} color="#FFB800" />
          <StatusCount
            label="Limit shortfall"
            value={counts.limitFail}
            color="#FFB800"
          />
          <StatusCount
            label="Missing / excluded"
            value={counts.missingFail}
            color="#FF2A5F"
          />
        </div>
      </div>

      {actionItems.length === 0 && matrix.length > 0 && (
        <div className="rounded-xl border border-[#00F5D4]/40 bg-[#00F5D4]/5 p-5">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-[#00F5D4]">
            <CheckCircle2 className="h-4 w-4" />
            Every contract insurance mandate is satisfied by the policy.
          </p>
          <p className="mt-1 text-xs leading-relaxed text-[#D4D4D8]">
            All {matrix.length} requirement{matrix.length === 1 ? "" : "s"} in
            the matrix below pass. Verify the unverified items with your broker
            if any appear above.
          </p>
        </div>
      )}

      {matrix.length === 0 && (
        <p className="rounded-xl border border-dashed border-[#27272A] bg-[#09090B] px-4 py-6 text-center text-xs text-[#52525B]">
          No insurance requirements were detected in the contract text.
        </p>
      )}

      <div className="space-y-3">
        {actionItems.map((item) => (
          <RequirementCard key={item.id} item={item} hasPolicyText={hasPolicyText} />
        ))}
      </div>

      {passingItems.length > 0 && (
        <section className="rounded-xl border border-[#27272A] bg-[#09090B]">
          <div className="border-b border-[#27272A] px-5 py-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[#FAFAFA]">
              <BadgeCheck className="h-4 w-4 text-[#00F5D4]" />
              Passed Requirements
              <span className="font-mono text-[10px] font-normal text-[#52525B]">
                ({passingItems.length})
              </span>
            </h2>
          </div>
          <ul className="divide-y divide-[#27272A]">
            {passingItems.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3"
              >
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${complianceStatusBadgeClass(
                    item.status
                  )}`}
                >
                  {COMPLIANCE_STATUS_LABELS[item.status]}
                </span>
                <span className="text-xs font-semibold text-[#FAFAFA]">
                  {item.coverageType}
                </span>
                <span className="min-w-0 flex-1 truncate text-[11px] text-[#A1A1AA]">
                  {item.policyActual}
                </span>
                <span className="flex items-center gap-1 font-mono text-[10px] text-[#52525B]">
                  <Quote className="h-3 w-3" />
                  {item.policyPageReference}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}

function StatusCount({
  label,
  value,
  color,
}: {
  label: string;
  value: number;
  color: string;
}) {
  return (
    <div className="rounded-lg border border-[#27272A] bg-black p-4">
      <span
        className="font-mono text-xl font-bold leading-none"
        style={{ color }}
      >
        {value}
      </span>
      <p className="mt-1 text-[10px] uppercase tracking-wider text-[#A1A1AA]">
        {label}
      </p>
    </div>
  );
}

interface RequirementCardProps {
  item: ComplianceRequirement;
  hasPolicyText: boolean;
}

function RequirementCard({ item, hasPolicyText }: RequirementCardProps) {
  const [copiedTarget, setCopiedTarget] = useState<
    "broker" | "redline" | null
  >(null);
  const hasContractQuote = item.contractQuote.trim().length > 0;
  const hasPolicyQuote = item.policyQuote.trim().length > 0;

  const copyText = async (
    text: string,
    target: "broker" | "redline",
    successMessage: string
  ) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(target);
      window.setTimeout(() => setCopiedTarget(null), 2000);
    } catch {
      setCopiedTarget(null);
    }
  };

  return (
    <article className="rounded-lg border border-[#27272A] bg-black p-4 transition hover:border-[#3F3F46]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${complianceStatusBadgeClass(
              item.status
            )}`}
          >
            {item.status === "PASS" ? (
              <CheckCircle2 className="mr-1 inline h-2.5 w-2.5" />
            ) : item.status === "WARN_UNVERIFIED" ? (
              <ShieldQuestion className="mr-1 inline h-2.5 w-2.5" />
            ) : (
              <XCircle className="mr-1 inline h-2.5 w-2.5" />
            )}
            {COMPLIANCE_STATUS_LABELS[item.status]}
          </span>
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${PRIORITY_BADGE[item.severity]}`}
          >
            {item.severity}
          </span>
        </div>
        <span className="flex items-center gap-1.5 rounded-full border border-[#27272A] bg-[#09090B] px-2 py-0.5 text-[10px] font-semibold text-[#00E5FF]">
          {item.coverageType}
        </span>
      </div>

      <h3 className="mt-2.5 text-sm font-semibold text-[#FAFAFA]">
        {item.contractRequirement}
      </h3>

      {hasContractQuote && (
        <blockquote className="mt-2 rounded-md border-l-2 border-[#00E5FF]/50 bg-[#09090B] px-3 py-2 font-mono text-[11px] leading-relaxed text-[#A1A1AA]">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-[#00E5FF]">
            Contract · {item.contractSection}
          </span>
          &ldquo;{item.contractQuote}&rdquo;
        </blockquote>
      )}
      {!hasContractQuote && item.contractSection && (
        <p className="mt-1 font-mono text-[10px] text-[#52525B]">
          Contract · {item.contractSection}
        </p>
      )}

      <div className="mt-3 space-y-2 text-xs leading-relaxed text-[#D4D4D8]">
        <p>
          <span className="font-semibold text-[#FAFAFA]">Policy shows: </span>
          {item.policyActual}
        </p>
        {hasPolicyQuote && (
          <blockquote className="rounded-md border-l-2 border-[#B537F2]/50 bg-[#09090B] px-3 py-2 font-mono text-[11px] leading-relaxed text-[#A1A1AA]">
            <span className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[#B537F2]">
              <Umbrella className="h-3 w-3" />
              Policy · {item.policyPageReference}
            </span>
            &ldquo;{item.policyQuote}&rdquo;
          </blockquote>
        )}
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <RemediationBlock
          icon={<Umbrella className="h-3 w-3" />}
          label="Fix the policy · ask your broker"
          accent="#00F5D4"
          text={item.remediationOptions.fixPolicyWithBroker}
          copied={copiedTarget === "broker"}
          onCopy={() =>
            copyText(
              [
                `// BROKER REQUEST — ${item.coverageType}`,
                `// Requirement: ${item.contractRequirement}`,
                item.remediationOptions.fixPolicyWithBroker,
              ].join("\n"),
              "broker",
              "Broker request copied"
            )
          }
        />
        <RemediationBlock
          icon={<FilePenLine className="h-3 w-3" />}
          label="Fallback · redline the contract"
          accent="#FF2A5F"
          text={item.remediationOptions.redlineContractClause}
          copied={copiedTarget === "redline"}
          onCopy={() =>
            copyText(
              [
                `// CONTRACT REDLINE — ${item.coverageType}`,
                `// Section: ${item.contractSection}`,
                item.remediationOptions.redlineContractClause,
              ].join("\n"),
              "redline",
              "Contract redline copied"
            )
          }
        />
      </div>

      {item.status === "WARN_UNVERIFIED" && (
        <p className="mt-3 flex gap-2 text-[11px] leading-relaxed text-[#FFB800]">
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Declarations pages do not always show endorsements — request the
            full endorsement form from your broker before treating this as a
            pass.
          </span>
        </p>
      )}
      {!hasPolicyText && (
        <p className="mt-3 flex gap-2 text-[11px] leading-relaxed text-[#A1A1AA]">
          <FileSignature className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            The policy document was not fully available for this requirement —
            confirm the details above with your broker.
          </span>
        </p>
      )}
    </article>
  );
}

interface RemediationBlockProps {
  icon: ReactNode;
  label: string;
  accent: string;
  text: string;
  copied: boolean;
  onCopy: () => void;
}

function RemediationBlock({
  icon,
  label,
  accent,
  text,
  copied,
  onCopy,
}: RemediationBlockProps) {
  return (
    <div className="rounded-md border border-[#27272A] bg-[#09090B] p-3">
      <div className="flex items-center justify-between gap-2">
        <span
          className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider"
          style={{ color: accent }}
        >
          {icon}
          {label}
        </span>
        <button
          type="button"
          onClick={onCopy}
          className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
            copied
              ? "border-[#00F5D4]/50 bg-[#00F5D4]/10 text-[#00F5D4]"
              : "border-[#3F3F46] bg-black text-[#A1A1AA] hover:text-[#FAFAFA]"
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
        {text}
      </pre>
    </div>
  );
}
