"use client";

import Link from "next/link";
import { ShieldCheck, Sparkles, Lock } from "lucide-react";

export default function Navbar() {
  return (
    <header className="sticky top-0 z-40 border-b border-[#27272A] bg-black/80 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
        <Link href="/" className="group flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-[#00E5FF] to-[#B537F2] shadow-[0_0_18px_rgba(0,229,255,0.35)]">
            <ShieldCheck className="h-5 w-5 text-black" strokeWidth={2.5} />
          </span>
          <span className="flex flex-col leading-tight">
            <span className="text-sm font-semibold tracking-wide text-[#FAFAFA]">
              ClauseGuard <span className="text-[#00E5FF]">AI</span>
            </span>
            <span className="text-[11px] text-[#A1A1AA]">
              Contract &amp; insurance policy risk analyzer
            </span>
          </span>
        </Link>

        <div className="flex items-center gap-2">
          <span className="hidden items-center gap-1.5 rounded-full border border-[#27272A] bg-[#09090B] px-3 py-1.5 text-[11px] text-[#A1A1AA] sm:flex">
            <Lock className="h-3 w-3 text-[#00F5D4]" />
            Zero-Retention
          </span>
          <span className="flex items-center gap-1.5 rounded-full border border-[#27272A] bg-[#09090B] px-3 py-1.5 text-[11px] text-[#A1A1AA]">
            <Sparkles className="h-3 w-3 text-[#B537F2]" />
            Gemini 3.8 Flash
          </span>
        </div>
      </div>
    </header>
  );
}
