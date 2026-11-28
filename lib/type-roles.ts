/** Type roles every learning surface uses (spec 2026-11-28 coherent UX §4.2). Learning content is
 *  prose at his reading size; his own words are slightly softer, never italic; mono is chrome only. */

export const ROLE = {
	reading: "font-prose text-[length:var(--lh-prose-size)] leading-[var(--lh-prose-leading)] text-foreground",
	hisWords: "font-prose text-[length:var(--lh-prose-size)] leading-[var(--lh-prose-leading)] text-foreground/80",
	label: "font-ui text-xs text-muted-foreground",
	eyebrow: "font-ui text-xs uppercase tracking-wide text-muted-foreground",
	chrome: "font-ui text-xs text-muted-foreground",
	numeric: "font-mono tabular-nums",
} as const;

export type ResultTone = "good" | "help" | "miss" | "easy" | "neutral";

export function resultColor(tone: ResultTone): string {
	return `var(--result-${tone})`;
}
