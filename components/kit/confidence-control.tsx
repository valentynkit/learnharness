"use client";

import { CONFIDENCE_COLORS, confidenceRailStyle } from "@/components/confidence-rail";
import { ROLE } from "@/lib/type-roles";
import { cn } from "@/lib/utils";
import { CONFIDENCE_STOPS, GLOSSARY } from "@/src/core";

/** The confidence slider every dock shows (spec 2026-11-28 coherent UX §4.4): snapped to the stops,
 *  the painted rail under a transparent range input so the disc rides on top. Stepping keys stay
 *  with each dock's key handler; a focused range counts as non-typing there. */
export function ConfidenceControl({ idx, onChange, disabled, ariaLabel = GLOSSARY.confidence, title }: { idx: number; onChange(i: number): void; disabled?: boolean; ariaLabel?: string; title?: string }) {
	const value = CONFIDENCE_STOPS[idx]!;
	return (
		<div data-testid="confidence-control" className="flex items-center gap-3">
			<span className={cn("shrink-0", ROLE.label, disabled && "opacity-40")}>{GLOSSARY.confidence}</span>
			<div className={cn("relative h-4 min-w-0 flex-1", disabled && "opacity-40")} data-testid="confidence-track">
				<div
					aria-hidden
					data-testid="confidence-rail"
					className="pointer-events-none absolute top-1/2 left-2 right-2 h-1.5 -translate-y-1/2 rounded-full border border-border"
					style={confidenceRailStyle(value)}
				/>
				<input
					type="range"
					min={0}
					max={100}
					step={1}
					value={value}
					disabled={disabled}
					aria-label={ariaLabel}
					aria-valuetext={`${value} percent`}
					title={title}
					data-testid="confidence-slider"
					onChange={(e) => {
						const v = Number(e.target.value);
						let best = 0;
						for (let i = 1; i < CONFIDENCE_STOPS.length; i++) {
							if (Math.abs(CONFIDENCE_STOPS[i]! - v) < Math.abs(CONFIDENCE_STOPS[best]! - v)) best = i;
						}
						onChange(best);
					}}
					style={{ color: CONFIDENCE_COLORS[idx] }}
					className={cn(
						"absolute inset-0 h-4 w-full cursor-pointer appearance-none bg-transparent outline-none",
						"[&::-webkit-slider-runnable-track]:h-4 [&::-webkit-slider-runnable-track]:bg-transparent",
						"[&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-current",
						"[&::-moz-range-track]:h-4 [&::-moz-range-track]:bg-transparent",
						"[&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:appearance-none [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-current",
					)}
				/>
			</div>
			<span data-testid="confidence-value" className={cn("w-9 shrink-0 text-right text-sm", ROLE.numeric, disabled && "opacity-40")}>
				{disabled ? "—" : `${value}%`}
			</span>
		</div>
	);
}
