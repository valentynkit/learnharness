/** Review pure helpers (design 2026-11-27 §6): hand-off and end lines from the CLI's `today` block. Pure: no IO. */

import type { DeckBlock, Remember, TodayBlock } from "./contracts/review.ts";
import { minutesOf } from "./format.ts";
import { MODE } from "./glossary.ts";


export interface Handoff {
	/** Problems cards the plan was reached with, and the time they took. */
	done: number;
	minutes: number;
	recalled: number;
	helped: number;
	missed: number;
	/** Concepts: cards in the plan and minutes left, when that deck can start. */
	concepts: { cards: number; minutes: number } | null;
	/** `k` offers more problems only while the deck has cards left. */
	moreProblems: boolean;
}

/**
 * The hand-off shows on the card that took Problems out of its plan, never on
 * a card answered past it (he pressed k for those).
 */
export function handoffOf(today: TodayBlock, conceptsEnabled: boolean): Handoff | null {
	const p = today.problems;
	if (p.state === "in_plan" || p.state === "empty" || p.done > p.plan) return null;
	const c = today.concepts;
	return {
		done: p.done,
		minutes: minutesOf(p.secs),
		recalled: p.recalled,
		helped: p.helped,
		missed: p.missed,
		concepts: conceptsEnabled && c.state === "in_plan" ? { cards: c.plan, minutes: c.minutes_left } : null,
		moreProblems: p.left > 0,
	};
}

/** What the end marker keeps of the day's numbers. */
export interface ReviewSummary {
	problems: { done: number; recalled: number };
	concepts: { done: number; recalled: number };
	secs: number;
	remember: Remember | null;
}

export function summaryOf(today: TodayBlock): ReviewSummary {
	const pick = (d: DeckBlock) => ({ done: d.done, recalled: d.recalled });
	return { problems: pick(today.problems), concepts: pick(today.concepts), secs: today.problems.secs + today.concepts.secs, remember: today.remember };
}

/** The end of Review: one line per deck worked, at most one `Remember:` line. */
export function reviewEndLines(s: ReviewSummary): string[] {
	const [first, ...rest] = reviewEndBody(s);
	return [`${MODE.review} done · ${first}`, ...rest];
}

/** The end lines without the "Review done" prefix, for the shared end marker that adds it. */
export function reviewEndBody(s: ReviewSummary): string[] {
	const parts: string[] = [];
	if (s.problems.done > 0) parts.push(`${MODE.problemCards} ${s.problems.done} · ${s.problems.recalled} from memory`);
	if (s.concepts.done > 0) parts.push(`${MODE.conceptCards} ${s.concepts.done} · ${s.concepts.recalled} from memory`);
	parts.push(`${minutesOf(s.secs)} min`);
	const lines = [parts.join(" · ")];
	if (s.remember) lines.push(`Remember: ${s.remember.title} · you said ${s.remember.conf} · ${s.remember.key}`);
	return lines;
}

export interface ConceptsHandoff {
	done: number;
	minutes: number;
	recalled: number;
	helped: number;
	missed: number;
	/** `k` offers more concepts only while the deck has cards left. */
	more: boolean;
}

/** The same line for Concepts -> end (design §6.3); shown on the card that took the deck out of its plan. */
export function conceptsHandoffOf(today: TodayBlock): ConceptsHandoff | null {
	const c = today.concepts;
	if (c.state === "in_plan" || c.state === "empty" || c.done > c.plan) return null;
	return { done: c.done, minutes: minutesOf(c.secs), recalled: c.recalled, helped: c.helped, missed: c.missed, more: c.left > 0 };
}

/** The deck `Start review` serves first: the first in its plan, else the first with cards left (More), problems by default. */
export function firstDeckOf(today: TodayBlock, conceptsEnabled: boolean): "problems" | "concepts" {
	const order = (conceptsEnabled ? ["problems", "concepts"] : ["problems"]) as ("problems" | "concepts")[];
	return order.find((d) => today[d].state === "in_plan") ?? order.find((d) => today[d].left > 0) ?? "problems";
}

export interface DeckSwitch {
	to: "problems" | "concepts";
	left: number;
	/** The footer chip and progress copy: "concept cards" or "problem cards". */
	name: string;
}

/** `d` offers the other deck only while it has cards left, is not paused, and Concepts is on. */
export function switchOf(today: TodayBlock, from: "problems" | "concepts", conceptsEnabled: boolean): DeckSwitch | null {
	const to = from === "problems" ? "concepts" : "problems";
	if (!conceptsEnabled) return null;
	const d = today[to];
	if (d.state === "paused" || d.left <= 0) return null;
	return { to, left: d.left, name: to === "concepts" ? "concept cards" : "problem cards" };
}

/** Enter on a revealed problem card past its plan goes on to Concepts while they are still in their plan. */
export function enterSwitchesOf(today: TodayBlock, conceptsEnabled: boolean): boolean {
	const p = today.problems;
	return conceptsEnabled && p.state !== "in_plan" && p.state !== "empty" && p.done >= p.plan && today.concepts.state === "in_plan";
}
