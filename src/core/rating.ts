/** What a Review rating means to him (learning spec 2026-11-28 review reveal). Pure. */

import { CONFIDENT_ERROR_AT, sureText } from "./glossary.ts";
export type RatingTone = "again" | "hard" | "good" | "easy";

export const RATING_META: Record<1 | 2 | 3 | 4, { word: string; meaning: string; tone: RatingTone }> = {
	1: { word: "Again", meaning: "missed", tone: "again" },
	2: { word: "Hard", meaning: "right, with gaps", tone: "hard" },
	3: { word: "Good", meaning: "right", tone: "good" },
	4: { word: "Easy", meaning: "right, fast and sure", tone: "easy" },
};

/** A rating's result tone (spec 2026-11-28 coherent UX §4.1): Again miss, Hard help, Good good, Easy easy. */
export function ratingTone(tone: RatingTone | "none"): "miss" | "help" | "good" | "easy" | "neutral" {
	return tone === "again" ? "miss" : tone === "hard" ? "help" : tone === "none" ? "neutral" : tone;
}

export function ratingMeta(rating: number): { word: string; meaning: string; tone: RatingTone | "none" } {
	return RATING_META[rating as 1 | 2 | 3 | 4] ?? { word: `Rating ${rating}`, meaning: "", tone: "none" };
}

/** "back today", "back tomorrow", "back in N days", by local calendar day; null without a date. */
export function backIn(next: string | undefined, now: Date): string | null {
	if (!next) return null;
	const due = new Date(next);
	if (Number.isNaN(due.getTime())) return null;
	const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
	const days = Math.round((day(due) - day(now)) / 86_400_000);
	if (days <= 0) return "back today";
	if (days === 1) return "back tomorrow";
	return `back in ${days} days`;
}

/** Said only when his confidence was off: a confident error, or a right answer he doubted. */
export function calibration(right: boolean, conf: number): { text: string; tone: "again" | "none" } | null {
	if (!right && conf >= CONFIDENT_ERROR_AT) return { text: `confident error · ${sureText(conf)}`, tone: "again" };
	if (right && conf <= 50) return { text: `you were only ${conf}% sure`, tone: "none" };
	return null;
}
