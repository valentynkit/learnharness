/**
 * Concept cards in the chat record (Review design 2026-11-27 §7): a synthetic
 * assistant message per card (a `concept` call), a tool result once answered.
 * The deck never reaches the model (native-messages skips it). The key, the
 * answer, the required points, the exact value and the hint never ride the
 * pose: the server holds them under the pose id. Pure: no IO.
 */

import type { AssistantMessage, JsonObject, JsonValue, ToolResultMessage } from "@earendil-works/pi-ai";
import { CONFIDENT_ERROR_AT } from "./glossary.ts";
import { CONCEPT_MODEL_STAMP, CONCEPT_TOOL, newMessageId, type LhMessage } from "./native-messages.ts";

export { CONCEPT_MODEL_STAMP, CONCEPT_TOOL };

/** What the pose carries to the browser: the question and nothing that answers it. */
export interface ConceptPose {
	/** The concept id. */
	id: string;
	cue: string;
	mode: string;
	/** The item's ask. */
	probe: string;
	hintAvailable: boolean;
	/** The hint, once he asked for it (a reload keeps it, and `hints` stays 1). */
	hint?: string;
	/** The stored item posed; absent on a v1 pose. */
	iid?: string;
	format?: string;
	setup?: string;
	code?: string;
	lang?: string;
	/** The instruction line: what the answer must contain. */
	give?: string[];
	/** `pick`: shuffled once at the pose. Other formats: present only after he asked to see options. */
	options?: string[];
	/** The item has options he can ask for ("No idea, show options"). */
	hasOptions?: boolean;
}

export type ConceptOutcome = "solved" | "solved_with_hints" | "wrong" | "surrendered";

export interface ConceptPoint {
	point: string;
	hit: boolean;
	note: string;
}

export interface ConceptGraded {
	outcome: ConceptOutcome;
	rating: number;
	feedback: string;
	miss: string | null;
	/** v1 records only: the span of the key the probe asked about. */
	target?: string;
	key: string;
	title: string;
	/** Per required point, hit or missed (v2). */
	points?: ConceptPoint[];
	/** The known wrong idea he stated, which made the answer wrong (v2). */
	trap?: string;
	modelAnswer?: string;
	why?: string;
	hisWords?: string | null;
	/** When the card is due again (ISO), from `learn grade --json`. */
	next?: string;
}

export interface ConceptResultDetails {
	pose: ConceptPose;
	answer: string;
	conf: number;
	secs: number;
	hints: 0 | 1;
	surrendered?: boolean;
	/** Grade attempts that failed so far; the answer stays ungraded in the record until one works. */
	failures: number;
	/** Absent while the answer is ungraded. */
	graded?: ConceptGraded;
	flagged?: boolean;
	/** The flag voided the review (from `learn concept-flag`). */
	voided?: boolean;
	ended?: boolean;
	/** The note on a right answer, written after the grade (learning spec 2026-11-28 review notes). */
	note?: string;
	noteFlaw?: string | null;
}

export const RATING_NAMES: Record<number, string> = { 1: "Again", 2: "Hard", 3: "Good", 4: "Easy" };
/** A wrong answer at or above this confidence is called a confident error (design §4). */
/** Grade failures in a row that pause the deck. */
export const PAUSE_AFTER_FAILURES = 2;
export const PAUSED_LINE = "Concepts paused · grader unavailable";
/** The line shown while `[review] concepts_paused` is set in lanes.toml. */
export const REWRITE_LINE = "Concepts paused · rewrite in progress";

export function isConfidentError(d: Pick<ConceptResultDetails, "conf" | "graded">): boolean {
	return !!d.graded && (d.graded.outcome === "wrong" || d.graded.outcome === "surrendered") && d.conf >= CONFIDENT_ERROR_AT;
}

const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };

export function newConceptPose(toolCallId: string, pose: ConceptPose): LhMessage & AssistantMessage {
	return {
		id: newMessageId(),
		role: "assistant",
		content: [{ type: "toolCall", id: toolCallId, name: CONCEPT_TOOL, arguments: pose as unknown as JsonObject }],
		timestamp: Date.now(),
		api: "faux",
		provider: "synthetic",
		model: CONCEPT_MODEL_STAMP,
		usage,
		stopReason: "toolUse",
	};
}

export function newConceptResult(toolCallId: string, details: ConceptResultDetails): LhMessage & ToolResultMessage {
	return {
		id: newMessageId(),
		role: "toolResult",
		toolCallId,
		toolName: CONCEPT_TOOL,
		content: [{ type: "text", text: "concept" }],
		details: details as unknown as JsonValue,
		isError: false,
		timestamp: Date.now(),
	};
}

function isConceptResult(m: LhMessage): m is LhMessage & ToolResultMessage {
	return m.role === "toolResult" && (m as ToolResultMessage).toolName === CONCEPT_TOOL;
}

function isDeckEnd(m: LhMessage): boolean {
	return m.role === "custom" && (m as { customType?: string }).customType === "flash-end";
}

const detailsOf = (m: LhMessage & ToolResultMessage) => m.details as unknown as ConceptResultDetails;

/** The pose still waiting for its answer. `posedAt` is the pose message's timestamp: answer time runs from it. */
export function pendingConceptOf(messages: readonly LhMessage[]): { toolCallId: string; pose: ConceptPose; posedAt: number } | null {
	for (let i = messages.length - 1; i >= 0; i--) {
		const m = messages[i]!;
		if (m.role !== "assistant" || (m as AssistantMessage).model !== CONCEPT_MODEL_STAMP) continue;
		const call = (m as AssistantMessage).content.find((b) => b.type === "toolCall" && b.name === CONCEPT_TOOL);
		if (!call || call.type !== "toolCall") continue;
		const answered = messages.slice(i + 1).some((r) => isConceptResult(r) && r.toolCallId === call.id);
		return answered ? null : { toolCallId: call.id, pose: call.arguments as unknown as ConceptPose, posedAt: m.timestamp };
	}
	return null;
}

/** The card just answered, while it is the last message in the record. */
export function revealedConceptOf(messages: readonly LhMessage[]): { toolCallId: string; details: ConceptResultDetails } | null {
	const last = messages[messages.length - 1];
	if (!last || !isConceptResult(last)) return null;
	const details = detailsOf(last);
	return details.ended ? null : { toolCallId: last.toolCallId, details };
}

/** Answers saved but not graded yet, oldest first. */
export function ungradedConceptsOf(messages: readonly LhMessage[]): { toolCallId: string; details: ConceptResultDetails }[] {
	return messages.filter(isConceptResult).map((m) => ({ toolCallId: m.toolCallId, details: detailsOf(m) })).filter((r) => !r.details.graded && !r.details.ended);
}

/** Failed grade attempts since the last graded card; `PAUSE_AFTER_FAILURES` of them pause the deck. */
export function consecutiveGradeFailures(messages: readonly LhMessage[]): number {
	let n = 0;
	for (let i = messages.length - 1; i >= 0; i--) {
		const m = messages[i]!;
		if (isDeckEnd(m)) break;
		if (!isConceptResult(m)) continue;
		const d = detailsOf(m);
		if (d.ended) continue;
		if (d.graded) break;
		n += d.failures;
	}
	return n;
}

function sinceLastEnd(messages: readonly LhMessage[]): readonly LhMessage[] {
	for (let i = messages.length - 1; i >= 0; i--) if (isDeckEnd(messages[i]!)) return messages.slice(i + 1);
	return messages;
}

export function conceptDeckOpen(messages: readonly LhMessage[]): boolean {
	return pendingConceptOf(messages) === null && sinceLastEnd(messages).some((m) => isConceptResult(m) && !detailsOf(m).ended);
}

export function conceptRunStats(messages: readonly LhMessage[]): { items: number; minutes: number } {
	const run = sinceLastEnd(messages);
	const items = run.filter((m) => isConceptResult(m) && !detailsOf(m).ended).length;
	const first = run.find((m) => m.role === "assistant" && (m as AssistantMessage).model === CONCEPT_MODEL_STAMP);
	return { items, minutes: first ? Math.max(1, Math.ceil((Date.now() - first.timestamp) / 60000)) : 1 };
}

/** Which deck posed or answered last in the record. */
export function lastDeckOf(messages: readonly LhMessage[]): "flash" | "concepts" | null {
	for (let i = messages.length - 1; i >= 0; i--) {
		const m = messages[i]!;
		if (m.role === "assistant" && (m as AssistantMessage).model === CONCEPT_MODEL_STAMP) return "concepts";
		if (m.role === "toolResult") {
			const name = (m as ToolResultMessage).toolName;
			if (name === CONCEPT_TOOL) return "concepts";
			if (name === "flash") return "flash";
		}
		if (m.role === "assistant" && (m as AssistantMessage).model === "synthetic-flash") return "flash";
	}
	return null;
}
