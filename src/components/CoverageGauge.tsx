"use client";

import { coverageScoreColor } from "@/lib/severity";

interface CoverageGaugeProps {
  score: number;
  size?: number;
  strokeWidth?: number;
  label?: string;
}

export default function CoverageGauge({
  score,
  size = 140,
  strokeWidth = 10,
  label = "COVERAGE SCORE",
}: CoverageGaugeProps) {
  const clamped = Math.min(100, Math.max(0, Math.round(score)));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - clamped / 100);
  const color = coverageScoreColor(clamped);
  const center = size / 2;

  return (
    <div
      className="relative shrink-0"
      style={{ width: size, height: size }}
      role="img"
      aria-label={`Overall coverage score ${clamped} out of 100`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke="#27272A"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{
            filter: `drop-shadow(0 0 6px ${color})`,
            transition:
              "stroke-dashoffset 900ms ease-out, stroke 300ms ease",
          }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span
          className="font-mono text-3xl font-bold leading-none"
          style={{ color, textShadow: `0 0 14px ${color}66` }}
        >
          {clamped}
        </span>
        <span className="mt-1 text-[9px] font-medium tracking-[0.2em] text-[#A1A1AA]">
          {label}
        </span>
      </div>
    </div>
  );
}
