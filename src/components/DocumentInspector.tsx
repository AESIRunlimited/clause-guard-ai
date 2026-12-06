"use client";

import { useEffect, useMemo, useRef } from "react";
import { FileText } from "lucide-react";
import type { ClauseFinding } from "@/types/audit";
import { buildHighlightedSegments } from "@/lib/highlight";
import { SEVERITY_THEMES } from "@/lib/severity";

interface DocumentInspectorProps {
  fullText: string;
  clauses: ClauseFinding[];
  selectedClauseId: string | null;
  onSelectClause: (clauseId: string | null) => void;
}

export default function DocumentInspector({
  fullText,
  clauses,
  selectedClauseId,
  onSelectClause,
}: DocumentInspectorProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  const segments = useMemo(
    () => buildHighlightedSegments(fullText, clauses),
    [fullText, clauses]
  );

  const matchedCount = useMemo(
    () => segments.filter((segment) => segment.clauseId !== null).length,
    [segments]
  );

  useEffect(() => {
    if (!selectedClauseId) return;
    const container = containerRef.current;
    const target = document.getElementById(
      `clause-highlight-${selectedClauseId}`
    );
    if (!target) return;
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    target.classList.add("flash-highlight");
    const timeout = window.setTimeout(() => {
      target.classList.remove("flash-highlight");
    }, 1800);
    return () => window.clearTimeout(timeout);
  }, [selectedClauseId]);

  if (!fullText) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
        <FileText className="h-8 w-8 text-[#3F3F46]" />
        <p className="text-xs text-[#A1A1AA]">
          No extracted text available for this report.
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between border-b border-[#27272A] px-4 py-2.5">
        <span className="text-[11px] font-medium uppercase tracking-wider text-[#A1A1AA]">
          Document Inspector
        </span>
        <span className="font-mono text-[10px] text-[#52525B]">
          {fullText.length.toLocaleString()} chars · {matchedCount}/
          {clauses.length} quotes linked
        </span>
      </div>
      <div
        ref={containerRef}
        className="min-h-0 flex-1 overflow-y-auto px-4 py-4"
        onClick={(event) => {
          const target = event.target as HTMLElement;
          const clauseId = target.dataset?.clauseId;
          onSelectClause(clauseId ?? null);
        }}
      >
        <pre className="whitespace-pre-wrap break-words font-mono text-[11px] leading-[1.7] text-[#D4D4D8]">
          {segments.map((segment, index) =>
            segment.clauseId ? (
              <mark
                key={index}
                data-clause-id={segment.clauseId}
                id={`clause-highlight-${segment.clauseId}`}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelectClause(
                    selectedClauseId === segment.clauseId
                      ? null
                      : segment.clauseId
                  );
                }}
                className={`cursor-pointer rounded-sm px-0.5 transition-colors ${
                  clauseHighlightClass(
                    clauses,
                    segment.clauseId,
                    selectedClauseId === segment.clauseId
                  )
                }`}
              >
                {segment.text}
              </mark>
            ) : (
              <span key={index}>{segment.text}</span>
            )
          )}
        </pre>
      </div>
    </div>
  );
}

function clauseHighlightClass(
  clauses: ClauseFinding[],
  clauseId: string,
  selected: boolean
): string {
  const clause = clauses.find((item) => item.id === clauseId);
  if (!clause) return "";
  const theme = SEVERITY_THEMES[clause.severity];
  return selected
    ? `${theme.highlight} brightness-125`
    : `${theme.highlight} opacity-60 hover:opacity-100`;
}
