import type { ContractAuditReport, ContractPreset, Verdict } from "@/types/audit";

const REPORT_CACHE_PREFIX = "clauseguard:report:";
const HISTORY_KEY = "clauseguard:history";
const MAX_HISTORY = 20;

export interface HistoryEntry {
  hash: string;
  preset: ContractPreset;
  contractTitle: string;
  overallRiskScore: number;
  verdict: Verdict;
  savedAt: string;
}

export function cacheKey(hash: string, preset: ContractPreset): string {
  return `${REPORT_CACHE_PREFIX}${hash}:${preset}`;
}

export function getCachedReport(
  hash: string,
  preset: ContractPreset
): ContractAuditReport | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(cacheKey(hash, preset));
    if (!raw) return null;
    const report = JSON.parse(raw) as ContractAuditReport;
    if (!report || typeof report !== "object" || !Array.isArray(report.clauses)) {
      return null;
    }
    return report;
  } catch {
    return null;
  }
}

function readHistory(): HistoryEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as HistoryEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeHistory(entries: HistoryEntry[]): void {
  window.localStorage.setItem(
    HISTORY_KEY,
    JSON.stringify(entries.slice(0, MAX_HISTORY))
  );
}

function evictOldestReports(keep: number): void {
  const history = readHistory();
  const removable = history.slice(keep);
  for (const entry of removable) {
    window.localStorage.removeItem(cacheKey(entry.hash, entry.preset));
  }
}

export function saveReport(report: ContractAuditReport, hash: string): void {
  if (typeof window === "undefined") return;
  const preset = report.presetUsed;
  try {
    window.localStorage.setItem(cacheKey(hash, preset), JSON.stringify(report));
  } catch {
    evictOldestReports(10);
    try {
      window.localStorage.setItem(
        cacheKey(hash, preset),
        JSON.stringify(report)
      );
    } catch {
      return;
    }
  }

  const history = readHistory().filter(
    (entry) => !(entry.hash === hash && entry.preset === preset)
  );
  history.unshift({
    hash,
    preset,
    contractTitle: report.contractTitle,
    overallRiskScore: report.overallRiskScore,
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

export function getHistory(): HistoryEntry[] {
  return readHistory().slice(0, MAX_HISTORY);
}

export function deleteHistoryEntry(
  hash: string,
  preset: ContractPreset
): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(cacheKey(hash, preset));
  writeHistory(
    readHistory().filter(
      (entry) => !(entry.hash === hash && entry.preset === preset)
    )
  );
}
