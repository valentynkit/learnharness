/** Where the feedback ladder's notes render (learning spec 2026-11-28 §6).
 *  A quizzing call's `feedback` is about the PREVIOUS answered question,
 *  wherever that sits in the chat; the first quizzing call has nothing to
 *  attach to, so its feedback is dropped. Pure: no IO. */

const QUIZZING_PARTS = new Set(["tool-quiz", "tool-probe", "tool-explain", "tool-recall"]);

interface PartLike {
	type: string;
	toolCallId?: string;
	state?: string;
	input?: unknown;
}

export interface FeedbackSlot {
	/** The note to render above this call, when there is one to attach. */
	feedback?: string;
	/** The next quizzing call carries a note on this call's answer. */
	nextHasFeedback: boolean;
}

function feedbackOf(input: unknown): string | undefined {
	const raw = (input as { feedback?: unknown } | null | undefined)?.feedback;
	return typeof raw === "string" && raw.trim() ? raw : undefined;
}

export function feedbackLayout(messages: ReadonlyArray<{ parts: ReadonlyArray<PartLike> }>): Map<string, FeedbackSlot> {
	const calls = messages.flatMap(m => m.parts).filter(p => QUIZZING_PARTS.has(p.type) && p.toolCallId);
	const layout = new Map<string, FeedbackSlot>();
	let answeredBefore = false;
	calls.forEach((part, i) => {
		const next = calls[i + 1];
		layout.set(part.toolCallId as string, {
			feedback: answeredBefore ? feedbackOf(part.input) : undefined,
			nextHasFeedback: next !== undefined && feedbackOf(next.input) !== undefined,
		});
		if (part.state === "output-available") answeredBefore = true;
	});
	return layout;
}

/** The Claude Code provider attaches an empty thinking part to every step;
 *  only reasoning with text gets a row. */
export function reasoningVisible(text: string | undefined): boolean {
	return typeof text === "string" && text.trim().length > 0;
}
