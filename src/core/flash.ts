/**
 * Flash cards in the chat record: one synthetic assistant message per card
 * (a `flash` tool call), a tool result once answered, and two markers.
 * The deck never reaches the model (toLlmMessages skips it) and never owes
 * a model turn (needsContinuation). Pure: no IO.
 */

import type { AssistantMessage, JsonObject, JsonValue, ToolResultMessage } from "@earendil-works/pi-ai";
import type { ReviewSummary } from "./review.ts";
import { FLASH_MODEL_STAMP, FLASH_TOOL, isFlashPoseMessage, newMessageId, type LhMarkerMessage, type LhMessage } from "./native-messages.ts";

// Defined in native-messages.ts (its fold needs them); re-exported here.
export { FLASH_MODEL_STAMP, FLASH_TOOL };

/** The recall verdict stored when the recall judge was out: his typed answer stayed ungraded. */
export const JUDGE_OUT = "grader unavailable";

/** The learning CLI's `next` item. */
export interface FlashItem {
	token: string;
	gist: string;
	phrasing: string;
	kind: string;
	recall: boolean;
	multi: boolean;
	options: { n: number; text: string }[];
	minutes: number;
}

/** The learning CLI's `answer` output. */
export interface FlashAnswer {
	correct: boolean;
	recalled: boolean | null;
	key: string[];
	why: string;
	rebuttal: string | null;
	title: string;
	rating: number;
	recall: string | null;
	fade: boolean;
	/** When the card is due again (ISO). */
	next?: string;
}

export interface FlashResultDetails {
	item: FlashItem;
	answer?: FlashAnswer;
	picks: number[];
	dontKnow: boolean;
	said?: string;
	recall?: string;
	recallWhy?: string;
	conf: number;
	confRecall?: number;
	secs: number;
	flagged?: boolean;
	ended?: boolean;
	/** His crate's lib.rs, saved by the route's `code` action. */
	code?: { crate: string; source: string; truncated: boolean };
	/** The note on a right answer, written after the verdict (learning spec 2026-11-28 review notes). */
	note?: string;
	noteFlaw?: string | null;
}

/** FNV-1a 32-bit as 8 hex chars (core stays IO-free, so no node:crypto). */
function hash8(text: string): string {
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) {
		h ^= text.charCodeAt(i);
		h = Math.imul(h, 0x01000193) >>> 0;
	}
	return h.toString(16).padStart(8, "0");
}

export function newFlashPose(item: FlashItem): LhMessage & AssistantMessage {
	return {
		id: newMessageId(),
		role: "assistant",
		content: [{ type: "toolCall", id: `call_flash_${hash8(item.token)}`, name: FLASH_TOOL, arguments: item as unknown as JsonObject }],
		timestamp: Date.now(),
		api: "faux",
		provider: "synthetic",
		model: FLASH_MODEL_STAMP,
		usage: {
			input: 0,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 0,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason: "toolUse",
	};
}

export function newFlashResult(toolCallId: string, details: FlashResultDetails): LhMessage & ToolResultMessage {
	return {
		id: newMessageId(),
		role: "toolResult",
		toolCallId,
		toolName: FLASH_TOOL,
		content: [{ type: "text", text: "flash" }],
		details: details as unknown as JsonValue,
		isError: false,
		timestamp: Date.now(),
	};
}

const ASK_LINES = {
	explain: "He asks you to explain this card.",
	similar: "He asks for a similar problem.",
	"confident-error": "He was confident and wrong on this card; probe why.",
	code: "He asks to see the code for this card.",
} as const;

export function newFlashContextMarker(details: FlashResultDetails, ask: keyof typeof ASK_LINES): LhMarkerMessage {
	const { item, answer } = details;
	const lines = [`Flash card: ${item.gist}`, `Phrasing: ${item.phrasing}`];
	if (item.options.length > 0) lines.push("Options:", ...item.options.map((o) => `${o.n}. ${o.text}`));
	if (answer) {
		lines.push(`Key: ${answer.key.join("; ")}`, `Why: ${answer.why}`);
		if (answer.rebuttal) lines.push(`Rebuttal: ${answer.rebuttal}`);
	}
	lines.push(
		details.dontKnow ? "He said he did not know." : details.picks.length > 0 ? `His picks: ${details.picks.join(", ")}` : "He picked nothing.",
	);
	if (details.said) lines.push(`He said: ${details.said}`);
	if (details.recall) lines.push(`His recall: ${details.recall}`);
	if (details.recallWhy) lines.push(`Recall verdict: ${details.recallWhy}`);
	lines.push(`Confidence: ${details.conf}`);
	if (details.confRecall !== undefined) lines.push(`Recall confidence: ${details.confRecall}`);
	lines.push(`Seconds: ${details.secs}`);
	if (ask === "code") {
		// Tokens are <problem id>:<tell>:<n>:<seed>.
		lines.push(`Problem: ${item.token.split(":")[0]}`);
		const code = details.code;
		if (code) {
			lines.push(`His crate ${code.crate}, src/lib.rs (his tests pass on it)${code.truncated ? ", cut at the size limit" : ""}:`, "```rust", code.source, "```");
		} else lines.push("No crate source was found for this card.");
	}
	lines.push(ASK_LINES[ask]);
	return {
		id: newMessageId(),
		role: "custom",
		customType: "flash-context",
		content: lines.join("\n"),
		display: false,
		details: { ask },
		timestamp: Date.now(),
	};
}

/** `notice` replaces the closing hint (a paused Concepts deck says why). */
export function newFlashEndMarker(items: number, minutes: number, review?: ReviewSummary, notice?: string): LhMarkerMessage {
	return {
		id: newMessageId(),
		role: "custom",
		customType: "flash-end",
		content: "",
		display: true,
		details: { items, minutes, ...(review ? { review } : {}), ...(notice ? { notice } : {}) },
		timestamp: Date.now(),
	};
}

export function isFlashPose(m: LhMessage): boolean {
	return isFlashPoseMessage(m);
}

function isFlashResult(m: LhMessage): m is LhMessage & ToolResultMessage {
	return m.role === "toolResult" && m.toolName === FLASH_TOOL;
}

function isFlashEnd(m: LhMessage): boolean {
	return m.role === "custom" && m.customType === "flash-end";
}

/** `posedAt` is the pose message's timestamp: answer time runs from it, so a reload keeps it. */
export function pendingFlashOf(messages: readonly LhMessage[]): { toolCallId: string; item: FlashItem; posedAt: number } | null {
	for (let i = messages.length - 1; i >= 0; i--) {
		const m = messages[i]!;
		if (!isFlashPose(m)) continue;
		const call = (m as AssistantMessage).content.find((b) => b.type === "toolCall" && b.name === FLASH_TOOL);
		if (!call || call.type !== "toolCall") continue;
		const answered = messages.slice(i + 1).some((r) => isFlashResult(r) && r.toolCallId === call.id);
		return answered ? null : { toolCallId: call.id, item: call.arguments as unknown as FlashItem, posedAt: m.timestamp };
	}
	return null;
}

export function revealedFlashOf(messages: readonly LhMessage[]): { toolCallId: string; details: FlashResultDetails } | null {
	const last = messages[messages.length - 1];
	if (!last || !isFlashResult(last)) return null;
	const details = last.details as unknown as FlashResultDetails;
	return details.ended ? null : { toolCallId: last.toolCallId, details };
}

function sinceLastEnd(messages: readonly LhMessage[]): readonly LhMessage[] {
	for (let i = messages.length - 1; i >= 0; i--) if (isFlashEnd(messages[i]!)) return messages.slice(i + 1);
	return messages;
}

export function flashDeckOpen(messages: readonly LhMessage[]): boolean {
	return pendingFlashOf(messages) === null && sinceLastEnd(messages).some(isFlashResult);
}

export function flashRunStats(messages: readonly LhMessage[]): { items: number; minutes: number } {
	const run = sinceLastEnd(messages);
	const items = run.filter(isFlashResult).length;
	const first = run.find(isFlashPose);
	const minutes = first ? Math.max(1, Math.ceil((Date.now() - first.timestamp) / 60000)) : 1;
	return { items, minutes };
}
