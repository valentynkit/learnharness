/** Writes the note on a right Review answer after the verdict (learning spec 2026-11-28
 *  review notes): never awaited by the request; patches the saved card result and records
 *  an `answer-note` event through `learn note`. */
import { NOTE_MODEL, noteEligible, writeNote, type NoteDeck, type NoteInput, type ReviewNoteResult } from "../agent/review-note.ts";
import { piEngineForSpec, type PiEngine } from "../agent/models.ts";
import { emit } from "../core/events.ts";
import type { ConceptResultDetails } from "../core/concept.ts";
import type { FlashResultDetails } from "../core/flash.ts";
import { getChat } from "./chats.ts";
import { runLearn, type LearnRun } from "./learn-cli.ts";
import { stores } from "./stores.ts";

export type NoteRef = { id: string } | { token: string };

export interface NoteDeps {
	engine: () => PiEngine | null;
	write: (engine: PiEngine, input: NoteInput) => Promise<ReviewNoteResult | null>;
	run: (args: string[]) => Promise<LearnRun>;
	load: (chatId: string) => ReadonlyArray<unknown> | null;
	save: (chatId: string, messages: unknown[]) => void;
	notify: (chatId: string) => void;
}

const realDeps: NoteDeps = {
	engine: () => {
		// Tests never reach a real model.
		if (process.env.NODE_ENV === "test") return null;
		try {
			return piEngineForSpec(NOTE_MODEL);
		} catch {
			return null;
		}
	},
	write: (engine, input) => writeNote(engine, input),
	run: runLearn,
	load: (chatId) => getChat(chatId)?.messages ?? null,
	save: (chatId, messages) => stores.chatStore.saveMessages(chatId, messages as never),
	notify: (chatId) => emit("record-changed", { chatId }),
};

export function noteArgs(deck: NoteDeck, ref: NoteRef, note: string, flaw: string | null): string[] {
	const who = "token" in ref ? ["--token", ref.token] : ["--id", ref.id];
	return ["note", "--deck", deck, ...who, `--text=${note}`, ...(flaw ? [`--flaw=${flaw}`] : [])];
}

export async function scheduleNote(
	opts: { chatId: string; toolCallId: string; toolName: string; ref: NoteRef; input: NoteInput },
	deps: NoteDeps = realDeps,
): Promise<void> {
	try {
		const engine = deps.engine();
		if (!engine) return;
		const result = await deps.write(engine, opts.input);
		if (!result) return;
		// Read the record fresh: the review moved on while the note was being written.
		const messages = deps.load(opts.chatId);
		const at = messages?.findIndex((m) => {
			const r = m as { role?: string; toolCallId?: string; toolName?: string };
			return r.role === "toolResult" && r.toolCallId === opts.toolCallId && r.toolName === opts.toolName;
		}) ?? -1;
		if (!messages || at < 0) return;
		const next = [...messages] as Record<string, unknown>[];
		const cur = next[at]!;
		next[at] = { ...cur, details: { ...(cur.details as object), note: result.note, noteFlaw: result.flaw } };
		deps.save(opts.chatId, next);
		deps.notify(opts.chatId);
		await deps.run(noteArgs(opts.input.deck, opts.ref, result.note, result.flaw));
	} catch (err) {
		console.warn(`[review-note] ${err instanceof Error ? err.message : String(err)}`);
	}
}

/** The note input for an answered flash card, or null when it earns no note. */
export function flashNoteInput(d: FlashResultDetails): NoteInput | null {
	const a = d.answer;
	if (!a) return null;
	const text = d.said ?? "";
	// recalled is null on a card with no recall step: that is not help.
	const helped = a.recalled === false || d.recall === "partial";
	if (!noteEligible({ right: a.correct, conf: d.conf, helped, text })) return null;
	return {
		deck: "problems",
		card: { Problem: d.item.gist, Question: d.item.phrasing, Key: a.key.join("; "), Why: a.why },
		text,
		conf: d.conf,
		verdict: d.recallWhy || (a.recalled ? "recalled" : "right with the options"),
	};
}

/** The note input for a graded concept card, or null when it earns no note. */
export function conceptNoteInput(d: ConceptResultDetails): NoteInput | null {
	const g = d.graded;
	if (!g) return null;
	const right = g.outcome === "solved" || g.outcome === "solved_with_hints";
	if (!noteEligible({ right, conf: d.conf, helped: g.outcome === "solved_with_hints", text: d.answer })) return null;
	return { deck: "concepts", card: {
			Question: d.pose.probe,
			Key: g.key,
			...(g.why ? { Why: g.why } : {}),
			...(g.modelAnswer ? { "Model answer": g.modelAnswer } : {}),
			...(g.points?.length ? { "Required points": g.points.map((p) => p.point).join("; ") } : {}),
			...(g.target ? { Target: g.target } : {}),
		}, text: d.answer, conf: d.conf, verdict: g.feedback || g.outcome };
}
