/** One key map for the problem and concept reveals (spec learning 2026-11-29 step out and back §5.4).
 *  Both docks bind and list these through `useRevealKeys` and `RevealFooter`. Pure. */
import { GLOSSARY } from "./glossary.ts";

export type RevealDeck = "problems" | "concepts";

export interface RevealKey {
	k: string;
	label: string;
	/** Bound now. */
	show: boolean;
	/** Shown in the footer row (some keys are listed by the hand-off line instead). */
	listed: boolean;
	run: () => void;
}

export interface RevealState {
	/** This card took the deck out of its plan: Enter takes the hand-off. */
	handoff: boolean;
	/** Problems past the plan while Concepts are in theirs: Enter switches. */
	enterSwitch: boolean;
	/** `k` takes one more card past the plan. */
	pastPlan: boolean;
	miss: boolean;
	graded: boolean;
	/** A concept grade on its way: Enter waits. */
	grading: boolean;
	retryable: boolean;
	flagged: boolean;
	hasNote: boolean;
	sw: { name: string; left: number } | null;
}

export interface RevealActions {
	next(): void;
	handoff?(): void;
	switchDeck?(): void;
	/** Absent where the chat cannot step out. */
	explain?(): void;
	similar?(): void;
	code?(): void;
	retry?(): void;
	flag(): void;
	note(): void;
	stop(): void;
}

const noop = () => {};

export function revealKeys(deck: RevealDeck, s: RevealState, a: RevealActions): RevealKey[] {
	const problems = deck === "problems";
	const enter = s.handoff && a.handoff ? a.handoff : s.enterSwitch && a.switchDeck ? a.switchDeck : a.next;
	const key = (k: string, label: string, show: boolean, run: (() => void) | undefined, listed = true): RevealKey => ({ k, label, show: show && !!run, listed, run: run ?? noop });
	return [
		key("Enter", "next", !s.grading, enter, !s.handoff),
		key("e", GLOSSARY.explain, s.graded, a.explain),
		key("s", "similar", problems && s.miss, a.similar),
		key("c", "code", problems, a.code),
		key("r", "retry", !problems && s.retryable, a.retry),
		key("b", s.flagged ? "flagged" : "flag", s.graded, problems || !s.flagged ? a.flag : noop),
		key("n", "note", s.hasNote, a.note),
		key("d", s.sw ? `${s.sw.name} · ${s.sw.left} left` : "", !!s.sw, a.switchDeck, false),
		key("k", "more", s.pastPlan, a.next, false),
		key("q", "stop", true, a.stop, !s.handoff),
	];
}
