/** Where a Learn session's topic closes (spec 2026-11-28 coherent UX §5.6): the first complete
 *  assistant message whose text carries `learn teach done <id>` (the prompt's close line). Pure. */
import type { LhMessage } from "./native-messages.ts";

const CLOSE = /\blearn teach done \S+/;

export function learnTopicClosed(messages: readonly LhMessage[]): { messageId: string } | null {
	for (const m of messages) {
		const a = m as { role?: string; id?: string; stopReason?: string; content?: unknown };
		if (a.role !== "assistant" || !a.stopReason || !Array.isArray(a.content)) continue;
		const text = (a.content as { type?: string; text?: string }[]).filter((b) => b.type === "text").map((b) => b.text ?? "").join("\n");
		if (CLOSE.test(text) && a.id) return { messageId: a.id };
	}
	return null;
}
