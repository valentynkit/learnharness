import { normalizeContext, type Message } from "@earendil-works/pi-ai";
import type { PiEngine, ResolvedModelSpec } from "./models.ts";

/** The note on a right Review answer (learning spec 2026-11-28 review notes): what held,
 *  what was missing, how to reason next time. Written after the verdict, never awaited. */

export type NoteDeck = "problems" | "concepts";

export interface NoteInput {
	deck: NoteDeck;
	/** The card as the grader saw it: question, key, why, known wrong ideas, ... */
	card: Record<string, string>;
	text: string;
	conf: number;
	verdict: string;
}

export type ReviewNoteResult = { note: string; flaw: string | null };

export const NOTE_MODEL: ResolvedModelSpec = { provider: "claude-code", id: "sonnet", thinkingLevel: "low" };
export const NOTE_TIMEOUT_MS = 30_000;
const NOTE_MAX = 700;
const MIN_WORDS = 12;

export const NOTE_FLAWS: Record<NoteDeck, readonly string[]> = {
	problems: ["recognize", "direction", "receiver", "ties", "trap", "cost", "why-safe", "invariant", "transfer"],
	concepts: ["cue", "mechanism", "condition", "cost", "vocabulary"],
};

/** A right answer earns a note when it was unsure, helped, or long enough to read. */
export function noteEligible(a: { right: boolean; conf: number; helped: boolean; text: string }): boolean {
	if (!a.right) return false;
	const words = a.text.trim().split(/\s+/).filter(Boolean).length;
	return a.conf < 70 || a.helped || words >= MIN_WORDS;
}

export const NOTE_SYSTEM_PROMPT = `You read one learner's RIGHT answer to a review card, with his reasoning in his own words, and write a short note he can open if he wants.
Read his reasoning closely: a right answer can rest on a lucky guess, a half-true rule, a missing condition, a slow route, or a vague word where an exact one was needed.
Write three parts, each one or two short sentences, at most 70 words in total:
Right: what was right in his reasoning, quoting his words where you can.
Missing: what was missing, lucky, imprecise or slower than needed. If his reasoning was complete, say what makes it complete in one clause.
Next time: the cue in the question and the first move it should trigger.
If there is nothing worth adding beyond the card's key, return null for the note.
flaw: one tag when the reasoning had a real flaw, from the list you are given; otherwise null.
Address him as you.
Reply with JSON only: {"note": "Right: ... Missing: ... Next time: ..." | null, "flaw": "<tag>" | null}`;

export function noteUserMessage(input: NoteInput): string {
	return [
		...Object.entries(input.card).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`),
		`Verdict: ${input.verdict}`,
		`His confidence: ${input.conf}%`,
		`His words: ${JSON.stringify(input.text)}`,
		`Flaw tags: ${NOTE_FLAWS[input.deck].join(", ")}`,
	].join("\n");
}

export function parseNote(text: string, deck: NoteDeck): ReviewNoteResult | null {
	const match = text.match(/\{[\s\S]*\}/);
	if (!match) return null;
	try {
		const parsed = JSON.parse(match[0]) as { note?: unknown; flaw?: unknown };
		if (typeof parsed.note !== "string" || !parsed.note.trim()) return null;
		const flaw = typeof parsed.flaw === "string" && NOTE_FLAWS[deck].includes(parsed.flaw) ? parsed.flaw : null;
		return { note: parsed.note.trim().slice(0, NOTE_MAX), flaw };
	} catch {
		return null;
	}
}

export async function writeNote(engine: PiEngine, input: NoteInput, timeoutMs = NOTE_TIMEOUT_MS): Promise<ReviewNoteResult | null> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		const messages: Message[] = [{ role: "user", content: noteUserMessage(input), timestamp: Date.now() }];
		const stream = engine.streamFn(engine.model, normalizeContext({ systemPrompt: NOTE_SYSTEM_PROMPT, messages, tools: [] }), {
			sessionId: `review-note-${Date.now()}`,
			signal: controller.signal,
		} as never);
		for await (const event of stream) {
			if (event.type === "done") {
				const text = event.message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
				return parseNote(text, input.deck);
			}
			if (event.type === "error") return null;
		}
		return null;
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
	}
}
