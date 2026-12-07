import type { ClauseFinding } from "@/types/audit";

export interface TextSegment {
  text: string;
  clauseId: string | null;
}

interface MatchRange {
  start: number;
  end: number;
  clauseId: string;
}

function normalizeWithMap(
  text: string
): { normalized: string; map: number[] } {
  let normalized = "";
  const map: number[] = [];
  let pendingWhitespace = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (/\s/.test(char)) {
      if (normalized.length > 0) pendingWhitespace = true;
      continue;
    }
    if (pendingWhitespace && normalized.length > 0) {
      normalized += " ";
      map.push(-1);
    }
    pendingWhitespace = false;
    normalized += char;
    map.push(i);
  }
  return { normalized, map };
}

function findRange(
  fullText: string,
  quote: string
): { start: number; end: number } | null {
  const trimmedQuote = quote.trim();
  if (trimmedQuote.length < 4) return null;

  const exactIndex = fullText.indexOf(trimmedQuote);
  if (exactIndex !== -1) {
    return { start: exactIndex, end: exactIndex + trimmedQuote.length };
  }

  const { normalized, map } = normalizeWithMap(fullText);
  const { normalized: normalizedQuote } = normalizeWithMap(trimmedQuote);
  if (normalizedQuote.length === 0) return null;

  const normalizedIndex = normalized.indexOf(normalizedQuote);
  if (normalizedIndex === -1) return null;

  const startMapIndex = normalizedIndex;
  const endMapIndex = normalizedIndex + normalizedQuote.length - 1;
  const start = map[startMapIndex] ?? 0;
  const lastOriginal = map[endMapIndex];
  const end = lastOriginal === undefined ? fullText.length : lastOriginal + 1;
  if (end <= start) return null;
  return { start, end };
}

export function buildHighlightedSegments(
  fullText: string,
  clauses: ClauseFinding[]
): TextSegment[] {
  if (!fullText) return [];

  const ranges: MatchRange[] = [];
  for (const clause of clauses) {
    if (!clause.exactQuote) continue;
    const range = findRange(fullText, clause.exactQuote);
    if (range) {
      ranges.push({ ...range, clauseId: clause.id });
    }
  }

  ranges.sort((a, b) => a.start - b.start || a.end - b.end);

  const merged: MatchRange[] = [];
  for (const range of ranges) {
    const previous = merged[merged.length - 1];
    if (previous && range.start < previous.end) {
      if (range.end > previous.end) {
        previous.end = range.end;
      }
      continue;
    }
    merged.push({ ...range });
  }

  const segments: TextSegment[] = [];
  let cursor = 0;
  for (const range of merged) {
    if (range.start > cursor) {
      segments.push({
        text: fullText.slice(cursor, range.start),
        clauseId: null,
      });
    }
    const end = Math.min(range.end, fullText.length);
    if (end > range.start) {
      segments.push({
        text: fullText.slice(range.start, end),
        clauseId: range.clauseId,
      });
      cursor = end;
    }
  }
  if (cursor < fullText.length) {
    segments.push({ text: fullText.slice(cursor), clauseId: null });
  }
  return segments;
}
