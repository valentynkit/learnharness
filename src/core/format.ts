/** Small shared formatting for learner-facing counts and times (spec 2026-11-28 coherent UX §4.3). Pure. */

/** "1 confident error", "2 confident errors". */
export function plural(n: number, word: string, pluralWord = `${word}s`): string {
	return `${n} ${n === 1 ? word : pluralWord}`;
}

/** Minutes for a duration in seconds: whole minutes up, at least 1. */
export function minutesOf(secs: number): number {
	return Math.max(1, Math.ceil(secs / 60));
}

/** A remaining-time estimate: "~12 min". */
export function fmtMinutes(min: number): string {
	return `~${min} min`;
}
