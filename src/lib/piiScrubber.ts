export interface PiiScrubResult {
  text: string;
  counts: Record<string, number>;
  totalRedactions: number;
}

interface ScrubRule {
  label: string;
  replacement: string;
  pattern: RegExp;
}

const SCRUB_RULES: ScrubRule[] = [
  {
    label: "emails",
    replacement: "[EMAIL_REDACTED]",
    pattern: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,
  },
  {
    label: "taxIds",
    replacement: "[TAX_ID_REDACTED]",
    pattern: /\b\d{3}-\d{2}-\d{4}\b/g,
  },
  {
    label: "taxIds",
    replacement: "[TAX_ID_REDACTED]",
    pattern: /\b\d{2}-\d{7}\b/g,
  },
  {
    label: "addresses",
    replacement: "[ADDRESS_REDACTED]",
    pattern:
      /\b\d{1,5}\s+[A-Z][A-Za-z0-9.'\-]*(?:\s+[A-Za-z0-9.'\-]+){0,5}\s+(?:Street|St\.?|Avenue|Ave\.?|Road|Rd\.?|Boulevard|Blvd\.?|Lane|Ln\.?|Drive|Dr\.?|Court|Ct\.?|Way|Place|Pl\.?|Terrace|Ter\.?|Circle|Cir\.?|Parkway|Pkwy\.?|Highway|Hwy\.?|Suite|Ste\.?|Floor|Fl\.?)\b\.?/g,
  },
  {
    label: "phones",
    replacement: "[PHONE_REDACTED]",
    pattern: /(?:\+?1[-.\s)]*)?(?:\(?\d{3}\)?[-.\s)]*)\d{3}[-.\s]?\d{4}\b/g,
  },
];

export function scrubPii(text: string): PiiScrubResult {
  const counts: Record<string, number> = {};
  let scrubbed = text;

  for (const rule of SCRUB_RULES) {
    scrubbed = scrubbed.replace(rule.pattern, () => {
      counts[rule.label] = (counts[rule.label] ?? 0) + 1;
      return rule.replacement;
    });
  }

  const totalRedactions = Object.values(counts).reduce(
    (sum, count) => sum + count,
    0
  );

  return { text: scrubbed, counts, totalRedactions };
}
