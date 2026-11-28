/** Where the feedback ladder's notes render (learning spec 2026-11-28 §6).
 *  A quizzing call's `feedback` is about the PREVIOUS answered question,
 *  so it renders under that question's card, wherever it sits in the chat;
 *  the first quizzing call has nothing to attach to, so its feedback is
 *  dropped. Pure: no IO. */

const QUIZZING_PARTS = new Set(["tool-quiz", "tool-probe", "tool-explain", "tool-recall"]);

interface PartLike {
	type: string;
	toolCallId?: string;
	state?: string;
	input?: unknown;
}

export interface FeedbackSlot {
	/** The next call's note on this answer, rendered under this card. */
	noteAfter?: string;
	/** A miss opens its Why only when the next call arrived without a note. */
	openWhyOnMiss: boolean;
}

function feedbackOf(input: unknown): string | undefined {
	const raw = (input as { feedback?: unknown } | null | undefined)?.feedback;
	return typeof raw === "string" && raw.trim() ? raw : undefined;
}

export function feedbackLayout(messages: ReadonlyArray<{ parts: ReadonlyArray<PartLike> }>): Map<string, FeedbackSlot> {
	const calls = messages.flatMap(m => m.parts).filter(p => QUIZZING_PARTS.has(p.type) && p.toolCallId);
	const layout = new Map<string, FeedbackSlot>();
	calls.forEach((part, i) => {
		const next = calls[i + 1];
		const answered = part.state === "output-available";
		const note = answered && next ? feedbackOf(next.input) : undefined;
		layout.set(part.toolCallId as string, {
			noteAfter: note,
			openWhyOnMiss: answered && next !== undefined && note === undefined,
		});
	});
	return layout;
}

/** The Claude Code provider attaches an empty thinking part to every step;
 *  only reasoning with text gets a row. */
export function reasoningVisible(text: string | undefined): boolean {
	return typeof text === "string" && text.trim().length > 0;
}
