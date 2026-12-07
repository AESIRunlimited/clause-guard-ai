# ClauseGuard AI

AI-powered contract and fine-print risk analyzer. Detect predatory clauses, hidden fees, auto-renewal lock-ins, IP land-grabs, and liability traps before you sign — then copy a ready-to-paste counter-proposal redline.

## Stack

- **Next.js 15 (App Router) + React 19 + TypeScript (strict)**
- **Tailwind CSS v4** — pure OLED `#000000` theme with neon severity accents
- **`@google/genai`** — free-tier Gemini integration (`gemini-3.8-flash` primary, `gemini-3.1-flash-lite` automatic fallback on `429`/`503`)
- **`lucide-react`** icons
- Client-side `SHA-256` (Web Crypto) + `localStorage` report cache & history (keyed by `sha256Hash:preset`, capped at 20 audits)

## Setup

```bash
npm install
cp .env.example .env.local
# add your free key from https://aistudio.google.com/apikey
npm run dev
```

`GEMINI_API_KEY` is read **only** in server-side routes (`src/app/api/**`) and is never exposed to the browser.

## Features

- **Single-pass structured audit** — the whole contract (pasted text or raw PDF bytes sent inline to Gemini) is analyzed in one `responseSchema`-constrained call; no per-clause calls, no server-side PDF parser.
- **Zero-retention processing** — uploaded PDFs live only in memory (`ArrayBuffer` → base64 → Gemini); nothing is written to disk.
- **Client-side PII scrubber** — optional pre-flight redaction of emails, phone numbers, SSNs/EINs, and street addresses in the browser before anything leaves the machine.
- **Model cascade** — automatic fallback to the lite model on rate limits, with a visible cooldown countdown when both models are throttled.
- **Split-screen workspace** — Document Inspector with verbatim clause highlighting (exact substring match with normalized-whitespace fallback) linked to an interactive risk & redline feed with severity filters.
- **Contract Diff Mode** — paste/upload a revised (v2) contract to verify per-clause whether flagged issues were fixed, worsened, or replaced with new risks.
- **Export** — Markdown and JSON report downloads with an executive summary table and legal disclaimer.
- **Local history** — 20 most recent audits cached by content hash + preset, so switching lenses re-audits instead of returning the wrong cache.

## Disclaimer

ClauseGuard AI provides automated risk analysis and drafting assistance for informational purposes only and does not constitute legal advice.
