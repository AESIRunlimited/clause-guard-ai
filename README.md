# ClauseGuard AI

AI-powered contract risk analyzer, insurance gap finder, and contract-to-policy compliance auditor. Detect predatory clauses, hidden fees, auto-renewal lock-ins, IP land-grabs, liability traps, and coverage gaps before they cost you — then copy a ready-to-paste counter-proposal redline.

## Stack

- **Next.js 15 (App Router) + React 19 + TypeScript (strict)**
- **Tailwind CSS v4** — pure OLED `#000000` theme with neon severity accents
- **Groq (primary) + OpenRouter (fallback)** — scans run on free Groq models (runtime model discovery with cycling); if Groq is rate limited or unavailable, the same request automatically falls back to OpenRouter free models
- **`pdfjs-dist`** — browser-side PDF text extraction (no server-side PDF parser, no native binaries)
- **`lucide-react`** icons
- Client-side `SHA-256` (Web Crypto) + `localStorage` report cache & history (keyed by `sha256Hash:preset`, capped at 20 audits)

## Setup

```bash
npm install
cp .env.example .env.local
# add your free Groq key from https://console.groq.com/keys
# (optional) add an OpenRouter fallback key from https://openrouter.ai/keys
npm run dev
```

`GROQ_API_KEY` and `OPENROUTER_API_KEY` are read **only** in server-side routes (`src/app/api/**`) and are never exposed to the browser. Groq is tried first; OpenRouter is used automatically if Groq is missing, rate limited, or erroring.

## Features

- **Single-pass structured audit** — the whole contract (pasted text or PDF-extracted text with per-page markers) is analyzed in one JSON-constrained call; no per-clause calls.
- **Insurance Gap Finder** — scan/upload/paste an insurance policy (declarations page is enough) and get a Policy Gap Report: coverage scores across liability/protections/extras, ranked findings with exact policy wording and page numbers, agent questions, recommended ranges, rejected-coverage detection, and counter-proposals.
- **Compliance Crosscheck** — paste/upload a contract (with its insurance requirements) and your policy to get a requirements matrix: every mandate decomposed and scored PASS / FAIL — LIMIT SHORTFALL / FAIL — MISSING OR EXCLUDED / WARN — UNVERIFIED, a deterministic 0–100 compliance score, and dual remediation for each failure (exact broker request to fix the policy + fallback contract redline).
- **Browser-side PDF processing** — PDFs are parsed in the browser with pdf.js (`/pdf.worker.min.mjs`); only extracted text is sent to the server. Scanned/image PDFs are detected with a clear error advising OCR or paste.
- **Zero-retention processing** — nothing is written to disk; raw PDF bytes never leave the browser.
- **Client-side PII scrubber** — optional pre-flight redaction of emails, phone numbers, SSNs/EINs, and street addresses in the browser before anything leaves the machine.
- **Provider cycling** — the server discovers currently available Groq models at runtime and cycles through them on rate limits; on exhaustion it falls back to cycling OpenRouter `:free` models, with a visible cooldown countdown only when both providers are throttled.
- **Split-screen workspace** — Document Inspector with verbatim clause highlighting (exact substring match with normalized-whitespace fallback) linked to an interactive risk & redline feed with severity filters.
- **Contract Diff Mode** — paste/upload a revised (v2) contract to verify per-clause whether flagged issues were fixed, worsened, or replaced with new risks.
- **Export** — Markdown and JSON report downloads with an executive summary table and legal disclaimer.
- **Local history** — 20 most recent audits cached by content hash + preset, so switching lenses re-audits instead of returning the wrong cache.

## Disclaimer

ClauseGuard AI provides automated risk analysis and drafting assistance for informational purposes only and does not constitute legal advice.
