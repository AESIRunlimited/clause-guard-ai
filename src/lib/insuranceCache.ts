import type { GapVerdict, InsuranceGapReport } from "@/types/insurance";

const INSURANCE_REPORT_CACHE_PREFIX = "clauseguard:insurance:report:";
const INSURANCE_HISTORY_KEY = "clauseguard:insurance:history";
const MAX_HISTORY = 20;

export interface InsuranceHistoryEntry {
  hash: string;
  policyTitle: string;
  overallCoverageScore: number;
  verdict: GapVerdict;
  savedAt: string;
}

function insuranceCacheKey(hash: string): string {
  return `${INSURANCE_REPORT_CACHE_PREFIX}${hash}`;
}

export function getCachedGapReport(hash: string): InsuranceGapReport | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(insuranceCacheKey(hash));
    if (!raw) return null;
    const report = JSON.parse(raw) as InsuranceGapReport;
    if (!report || typeof report !== "object" || !Array.isArray(report.findings)) {
      return null;
    }
    return report;
  } catch {
    return null;
  }
}

function readHistory(): InsuranceHistoryEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(INSURANCE_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as InsuranceHistoryEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeHistory(entries: InsuranceHistoryEntry[]): void {
  window.localStorage.setItem(
    INSURANCE_HISTORY_KEY,
    JSON.stringify(entries.slice(0, MAX_HISTORY))
  );
}

function evictOldestReports(keep: number): void {
  const history = readHistory();
  for (const entry of history.slice(keep)) {
    window.localStorage.removeItem(insuranceCacheKey(entry.hash));
  }
}

export function saveGapReport(report: InsuranceGapReport, hash: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      insuranceCacheKey(hash),
      JSON.stringify(report)
    );
  } catch {
    evictOldestReports(10);
    try {
      window.localStorage.setItem(
        insuranceCacheKey(hash),
        JSON.stringify(report)
      );
    } catch {
      return;
    }
  }

  const history = readHistory().filter((entry) => entry.hash !== hash);
  history.unshift({
    hash,
    policyTitle: report.policyTitle,
    overallCoverageScore: report.overallCoverageScore,
    verdict: report.verdict,
    savedAt: new Date().toISOString(),
  });
  try {
    writeHistory(history);
  } catch {
    evictOldestReports(10);
    try {
      writeHistory(history);
    } catch {
      return;
    }
  }
}

export function getInsuranceHistory(): InsuranceHistoryEntry[] {
  return readHistory().slice(0, MAX_HISTORY);
}

export function deleteInsuranceHistoryEntry(hash: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(insuranceCacheKey(hash));
  writeHistory(readHistory().filter((entry) => entry.hash !== hash));
}
