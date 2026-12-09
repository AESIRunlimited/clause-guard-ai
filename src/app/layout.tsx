import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import Navbar from "@/components/Navbar";
import { DISCLAIMER } from "@/lib/exportReport";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "ClauseGuard AI — Contract & Insurance Policy Risk Analyzer",
  description:
    "AI-powered contract risk analysis and insurance gap finder: detect predatory clauses, hidden fees, auto-renewal lock-ins, liability traps, and coverage gaps before they cost you. Powered by free OpenRouter models.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-screen bg-black font-sans text-[#FAFAFA] antialiased">
        <Navbar />
        <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
          {children}
        </main>
        <footer className="border-t border-[#27272A] px-4 py-5 sm:px-6">
          <p className="mx-auto max-w-7xl text-center text-[10px] leading-relaxed text-[#52525B]">
            {DISCLAIMER}
          </p>
        </footer>
      </body>
    </html>
  );
}
