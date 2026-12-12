import type { CrosscheckReport, CrosscheckVerdict } from "@/types/crosscheck";

const CROSSCHECK_REPORT_CACHE_PREFIX = "clauseguard:crosscheck:report:";
const CROSSCHECK_HISTORY_KEY = "clauseguard:crosscheck:history";
const MAX_HISTORY = 10;

export interface CrosscheckHistoryEntry {
  hash: string;
  contractTitle: string;
  policyTitle: string;
  complianceScore: number;
  verdict: CrosscheckVerdict;
  savedAt: string;
}

function crosscheckCacheKey(hash: string): string {
  return `${CROSSCHECK_REPORT_CACHE_PREFIX}${hash}`;
}

export function getCachedCrosscheckReport(
  hash: string
): CrosscheckReport | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(crosscheckCacheKey(hash));
    if (!raw) return null;
    const report = JSON.parse(raw) as CrosscheckReport;
    if (
      !report ||
      typeof report !== "object" ||
      !Array.isArray(report.requirementsMatrix)
    ) {
      return null;
    }
    return report;
  } catch {
    return null;
  }
}

function readHistory(): CrosscheckHistoryEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CROSSCHECK_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CrosscheckHistoryEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeHistory(entries: CrosscheckHistoryEntry[]): void {
  window.localStorage.setItem(
    CROSSCHECK_HISTORY_KEY,
    JSON.stringify(entries.slice(0, MAX_HISTORY))
  );
}

function evictOldestReports(keep: number): void {
  const history = readHistory();
  for (const entry of history.slice(keep)) {
    window.localStorage.removeItem(crosscheckCacheKey(entry.hash));
  }
}

export function saveCrosscheckReport(
  report: CrosscheckReport,
  hash: string
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      crosscheckCacheKey(hash),
      JSON.stringify(report)
    );
  } catch {
    evictOldestReports(5);
    try {
      window.localStorage.setItem(
        crosscheckCacheKey(hash),
        JSON.stringify(report)
      );
    } catch {
      return;
    }
  }

  const history = readHistory().filter((entry) => entry.hash !== hash);
  history.unshift({
    hash,
    contractTitle: report.contractTitle,
    policyTitle: report.policyTitle,
    complianceScore: report.complianceScore,
    verdict: report.verdict,
    savedAt: report.analyzedAt,
  });
  writeHistory(history);
  evictOldestReports(MAX_HISTORY);
}

export function getCrosscheckHistory(): CrosscheckHistoryEntry[] {
  return readHistory();
}

export function deleteCrosscheckHistoryEntry(hash: string): void {
  if (typeof window === "undefined") return;
  writeHistory(readHistory().filter((entry) => entry.hash !== hash));
  window.localStorage.removeItem(crosscheckCacheKey(hash));
}
