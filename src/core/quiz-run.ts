/** A quiz run read from the transcript (spec 2026-11-28 coherent UX §5.2): the graded items, the
 *  run's progress and its end line. A run starts at a call whose `run.item` is 1 and holds the
 *  later calls carrying `run` (phase 3 ruling 1). Pure. */
import type { AssistantMessage, ToolResultMessage } from "@earendil-works/pi-ai";
import { CONFIDENT_ERROR_AT, MODE, OUTCOME_VERDICT } from "./glossary.ts";
import { minutesOf, plural } from "./format.ts";
import { PRACTICE_CONCLUDE_TOOL, PRACTICE_PROBLEM_TOOL, type LhMessage } from "./native-messages.ts";
import { parseRun } from "./question-core.ts";

export type QuizVerdict = "right" | "partly" | "missed" | "dontknow";

export interface QuizItem {
	key: string;
	runId: string;
	callId: string;
	item: number;
	of: number;
	verdict: QuizVerdict;
	conf: number | null;
	posedAt: number;
	gradedAt: number;
	written: boolean;
	missClass: string | null;
}

const ITEM_TOOLS = new Set(["probe", PRACTICE_PROBLEM_TOOL]);


interface Posed {
	callId: string;
	name: string;
	runId: string;
	item: number;
	of: number;
	posedAt: number;
}

/** Every call carrying a valid `run` that was not refused, with its run id, in order. */
function posedCalls(messages: readonly LhMessage[]): Posed[] {
	const refused = new Set<string>();
	for (const m of messages) {
		const r = m as ToolResultMessage & { role?: string };
		if (r.role === "toolResult" && r.isError) refused.add(r.toolCallId);
	}
	const out: Posed[] = [];
	let current: string | null = null;
	let prevItem = 0;
	for (const m of messages) {
		if ((m as { role?: string }).role !== "assistant") continue;
		for (const b of (m as AssistantMessage).content) {
			if (b.type !== "toolCall" || refused.has(b.id) || !ITEM_TOOLS.has(b.name)) continue;
			const run = parseRun(b.arguments);
			// A posed item without `run` closes the run; a lower number starts a new one; the same
			// number again is a re-ask inside the run (phase 3 review fix).
			if (!run) {
				current = null;
				continue;
			}
			if (current === null || run.item < prevItem) current = b.id;
			prevItem = run.item;
			out.push({ callId: b.id, name: b.name, runId: current, ...run, posedAt: (m as { timestamp?: number }).timestamp ?? 0 });
		}
	}
	return out;
}

/** Each item number once per run; the first graded answer is the score (phase 3 review fix). */
export function quizItems(messages: readonly LhMessage[], chatId: string): QuizItem[] {
	const seen = new Set<string>();
	return quizAttempts(messages, chatId).filter((i) => !seen.has(i.key) && (seen.add(i.key), true));
}

/** Every graded attempt, re-asks included, in transcript order. */
function quizAttempts(messages: readonly LhMessage[], chatId: string): QuizItem[] {
	const posed = posedCalls(messages);
	const byId = new Map(posed.map((p) => [p.callId, p]));
	const results = new Map<string, ToolResultMessage>();
	for (const m of messages) {
		const r = m as ToolResultMessage & { role?: string };
		if (r.role === "toolResult" && !r.isError) results.set(r.toolCallId, r);
	}
	const items: QuizItem[] = [];
	let problem: Posed | null = null;
	for (const m of messages) {
		if ((m as { role?: string }).role !== "assistant") continue;
		for (const b of (m as AssistantMessage).content) {
			if (b.type !== "toolCall") continue;
			if (b.name === PRACTICE_PROBLEM_TOOL) {
				problem = results.has(b.id) ? (byId.get(b.id) ?? null) : problem;
				continue;
			}
			const res = results.get(b.id);
			if (!res) continue;
			const base = { key: "", conf: null as number | null, gradedAt: res.timestamp ?? 0, missClass: null as string | null };
			if (b.name === PRACTICE_CONCLUDE_TOOL) {
				const p = problem;
				problem = null;
				const args = (b.arguments ?? {}) as { outcome?: unknown; missClass?: unknown };
				const verdict = typeof args.outcome === "string" && Object.hasOwn(OUTCOME_VERDICT, args.outcome) ? OUTCOME_VERDICT[args.outcome]! : null;
				if (!p || !verdict) continue;
				const missClass = typeof args.missClass === "string" ? args.missClass : null;
				items.push({ ...base, ...p, key: `${chatId}:${p.runId}:${p.item}`, verdict, written: true, missClass, callId: b.id });
				continue;
			}
			const p = byId.get(b.id);
			if (!p) continue;
			const answer = res.details as { kind?: string; dismissed?: boolean; dontKnow?: boolean; correct?: boolean; confidence?: unknown } | null;
			// The client's placeholder result for a posed question carries no answer yet.
			if (!answer || typeof answer !== "object" || answer.kind !== "quiz" || answer.dismissed) continue;
			const verdict: QuizVerdict = answer.dontKnow ? "dontknow" : answer.correct ? "right" : "missed";
			const conf = !answer.dontKnow && typeof answer.confidence === "number" ? answer.confidence : null;
			items.push({ ...base, ...p, key: `${chatId}:${p.runId}:${p.item}`, verdict, conf, written: false });
		}
	}
	return items;
}

/** The latest run's position; `done` once its last item is graded. */
export function quizProgress(messages: readonly LhMessage[]): { runId: string; item: number; of: number; done: boolean } | null {
	const posed = posedCalls(messages);
	const last = posed.at(-1);
	if (!last) return null;
	const graded = quizItems(messages, "").filter((i) => i.runId === last.runId);
	const done = graded.some((i) => i.item === i.of);
	if (!done && itemAfter(messages, last.callId)) return null;
	return { runId: last.runId, item: last.item, of: last.of, done };
}

/** A probe or problem posed without `run` after the call: the run was left for other work. The
 *  pause between items is not leaving: the agent stops and waits for Next problem every time. */
function itemAfter(messages: readonly LhMessage[], callId: string): boolean {
	let seen = false;
	for (const m of messages) {
		if ((m as { role?: string }).role !== "assistant") continue;
		for (const b of (m as AssistantMessage).content ?? []) {
			if (b.type !== "toolCall") continue;
			if (b.id === callId) seen = true;
			else if (seen && ITEM_TOOLS.has(b.name) && !parseRun(b.arguments)) return true;
		}
	}
	return false;
}

/** The chat header's label while a run is unfinished (phase 3 ruling 5). */
export function quizHeaderLabel(progress: { item: number; of: number; done: boolean } | null): string | null {
	return progress && !progress.done ? quizEyebrow(progress) : null;
}

/** "Quiz · 3 of 9". */
export function quizEyebrow(run: { item: number; of: number }): string {
	return `${MODE.quiz} · ${run.item} of ${run.of}`;
}

const isConfidentError = (i: QuizItem) => i.verdict === "missed" && i.conf !== null && i.conf >= CONFIDENT_ERROR_AT;

/** The run's end line, once an item with `item === of` is graded; `callId` is where it shows. */
export function quizEnd(items: QuizItem[], runId: string, attempts: QuizItem[] = items): { lines: string[]; callId: string } | null {
	const run = items.filter((i) => i.runId === runId);
	const last = run.find((i) => i.item === i.of);
	if (!last) return null;
	const tried = attempts.filter((i) => i.runId === runId);
	const right = run.filter((i) => i.verdict === "right").length;
	const errors = run.filter(isConfidentError).length;
	const start = Math.min(...tried.map((i) => i.posedAt));
	const end = Math.max(...tried.map((i) => i.gradedAt));
	const min = minutesOf(Math.floor((end - start) / 1000));
	const skipped = last.of - run.length;
	const parts = [`${right} of ${run.length} right`, skipped > 0 ? `${skipped} skipped` : "", errors ? plural(errors, "confident error") : "", `${min} min`];
	return { lines: [parts.filter(Boolean).join(" · ")], callId: tried.at(-1)!.callId };
}

/** The end lines keyed by the call they follow, for every finished run in the chat. */
export function quizEndsByCall(messages: readonly LhMessage[], chatId: string): Map<string, string[]> {
	const items = quizItems(messages, chatId);
	const attempts = quizAttempts(messages, chatId);
	const out = new Map<string, string[]>();
	for (const runId of new Set(items.map((i) => i.runId))) {
		const end = quizEnd(items, runId, attempts);
		if (end) out.set(end.callId, end.lines);
	}
	return out;
}
