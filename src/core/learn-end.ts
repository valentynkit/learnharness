/** Where a Learn session's topic closes (spec 2026-11-28 coherent UX §5.6): the first complete
 *  assistant message whose text carries `learn teach done <id>` (the prompt's close line). Pure. */
import type { LhMessage } from "./native-messages.ts";
import type { LhViewMessage } from "./view.ts";

// A live partial carries "pending"; errored and aborted turns did not finish either.
const UNFINISHED = new Set([undefined, "pending", "error", "aborted"]);

const CLOSE = /\blearn teach done \S+/;

export function learnTopicClosed(messages: readonly LhMessage[]): { messageId: string } | null {
	for (const m of messages) {
		const a = m as { role?: string; id?: string; stopReason?: string; content?: unknown };
		if (a.role !== "assistant" || UNFINISHED.has(a.stopReason) || !Array.isArray(a.content)) continue;
		const text = (a.content as { type?: string; text?: string }[]).filter((b) => b.type === "text").map((b) => b.text ?? "").join("\n");
		if (CLOSE.test(text) && a.id) return { messageId: a.id };
	}
	return null;
}

/** The rendered message the end line follows: the view merges a turn's assistant messages under
 *  the first one's id, so the closing message is found through the group's source ids. */
export function learnEndViewId(view: readonly LhViewMessage[], messages: readonly LhMessage[]): string | null {
	const closed = learnTopicClosed(messages);
	if (!closed) return null;
	return view.find((v) => v.id === closed.messageId || v.sourceIds?.includes(closed.messageId))?.id ?? null;
}
