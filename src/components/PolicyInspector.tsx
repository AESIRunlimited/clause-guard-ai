"use client";

import { useEffect, useMemo, useRef } from "react";
import { ScrollText } from "lucide-react";
import type { GapFinding } from "@/types/insurance";
import { buildHighlightedSegments } from "@/lib/highlight";
import {
  SEVERITY_THEMES,
  priorityToSeverity,
} from "@/lib/severity";

interface PolicyInspectorProps {
  fullText: string;
  findings: GapFinding[];
  selectedFindingId: string | null;
  onSelectFinding: (findingId: string | null) => void;
}

export default function PolicyInspector({
  fullText,
  findings,
  selectedFindingId,
  onSelectFinding,
}: PolicyInspectorProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  const segments = useMemo(
    () => buildHighlightedSegments(fullText, findings),
    [fullText, findings]
  );

  const matchedCount = useMemo(
    () => segments.filter((segment) => segment.findingId !== null).length,
    [segments]
  );

  useEffect(() => {
    if (!selectedFindingId) return;
    const target = document.getElementById(
      `gap-highlight-${selectedFindingId}`
    );
    if (!target) return;
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    target.classList.add("flash-highlight");
    const timeout = window.setTimeout(() => {
      target.classList.remove("flash-highlight");
    }, 1800);
    return () => window.clearTimeout(timeout);
  }, [selectedFindingId]);

  if (!fullText) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
        <ScrollText className="h-8 w-8 text-[#3F3F46]" />
        <p className="text-xs text-[#A1A1AA]">
          No extracted policy text available for this report.
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between border-b border-[#27272A] px-4 py-2.5">
        <span className="text-[11px] font-medium uppercase tracking-wider text-[#A1A1AA]">
          Policy Inspector
        </span>
        <span className="font-mono text-[10px] text-[#52525B]">
          {fullText.length.toLocaleString()} chars · {matchedCount}/
          {findings.length} quotes linked
        </span>
      </div>
      <div
        ref={containerRef}
        className="min-h-0 flex-1 overflow-y-auto px-4 py-4"
        onClick={(event) => {
          const target = event.target as HTMLElement;
          const findingId = target.dataset?.findingId;
          onSelectFinding(findingId ?? null);
        }}
      >
        <pre className="whitespace-pre-wrap break-words font-mono text-[11px] leading-[1.7] text-[#D4D4D8]">
          {segments.map((segment, index) =>
            segment.findingId ? (
              <mark
                key={index}
                data-finding-id={segment.findingId}
                id={`gap-highlight-${segment.findingId}`}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelectFinding(
                    selectedFindingId === segment.findingId
                      ? null
                      : segment.findingId
                  );
                }}
                className={`cursor-pointer rounded-sm px-0.5 transition-colors ${
                  gapHighlightClass(
                    findings,
                    segment.findingId,
                    selectedFindingId === segment.findingId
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

function gapHighlightClass(
  findings: GapFinding[],
  findingId: string,
  selected: boolean
): string {
  const finding = findings.find((item) => item.id === findingId);
  if (!finding) return "";
  const theme = SEVERITY_THEMES[priorityToSeverity(finding.priority)];
  return selected
    ? `${theme.highlight} brightness-125`
    : `${theme.highlight} opacity-60 hover:opacity-100`;
}
