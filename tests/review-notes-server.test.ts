// Writing the note after a right Review answer (learning spec 2026-11-28 review notes).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { noteArgs, scheduleNote, type NoteDeps } from "../src/server/review-notes.ts";

const input = { deck: "problems" as const, card: { Question: "q" }, text: "words", conf: 60, verdict: "right" };

function deps(over: Partial<NoteDeps> = {}) {
	let messages: unknown[] | null = [{ role: "toolResult", toolCallId: "c1", toolName: "flash", details: { conf: 60 } }];
	const runs: string[][] = [];
	const notified: string[] = [];
	const d: NoteDeps = {
		engine: () => ({}) as never,
		write: async () => ({ note: "Held: a. Gap: b. Next time: c.", flaw: "trap" }),
		run: async (args) => {
			runs.push(args);
			return { ok: true, json: {} } as never;
		},
		load: () => messages as never,
		save: (_chat, next) => {
			messages = next as unknown[];
		},
		notify: (chat) => notified.push(chat),
		...over,
	};
	return { d, runs, notified, messages: () => messages };
}

describe("noteArgs", () => {
	it("passes the text in = form and omits a null flaw", () => {
		assert.deepEqual(noteArgs("problems", { token: "t:1" }, "-starts with a dash", null), ["note", "--deck", "problems", "--token", "t:1", "--text=-starts with a dash"]);
		assert.deepEqual(noteArgs("concepts", { id: "algo.a" }, "x", "cue"), ["note", "--deck", "concepts", "--id", "algo.a", "--text=x", "--flaw=cue"]);
	});
});

describe("scheduleNote", () => {
	it("patches the saved result, notifies, and records the note", async () => {
		const t = deps();
		await scheduleNote({ chatId: "ch", toolCallId: "c1", toolName: "flash", ref: { token: "t:1" }, input }, t.d);
		const saved = (t.messages() as { details: Record<string, unknown> }[])[0]!.details;
		assert.equal(saved.note, "Held: a. Gap: b. Next time: c.");
		assert.equal(saved.noteFlaw, "trap");
		assert.deepEqual(t.notified, ["ch"]);
		assert.equal(t.runs.length, 1);
	});

	it("does nothing when the card result is gone", async () => {
		const t = deps({ load: () => [] as never });
		await scheduleNote({ chatId: "ch", toolCallId: "c1", toolName: "flash", ref: { token: "t:1" }, input }, t.d);
		assert.equal(t.runs.length, 0);
		assert.deepEqual(t.notified, []);
	});

	it("does nothing when the writer has no note", async () => {
		const t = deps({ write: async () => null });
		await scheduleNote({ chatId: "ch", toolCallId: "c1", toolName: "flash", ref: { token: "t:1" }, input }, t.d);
		assert.equal(t.runs.length, 0);
	});
});

describe("flashNoteInput / conceptNoteInput", async () => {
	const { flashNoteInput, conceptNoteInput } = await import("../src/server/review-notes.ts");
	const item = { token: "t:1", gist: "g", phrasing: "q", kind: "recognize", recall: true, multi: false, options: [], minutes: 1 };
	const answer = { correct: true, recalled: true, key: ["k"], why: "w", rebuttal: null, title: "T", rating: 3, recall: "right", fade: false };

	it("skips a clean confident short flash answer and takes a long one", () => {
		assert.equal(flashNoteInput({ item, answer, picks: [], dontKnow: false, conf: 90, secs: 5, said: "map" }), null);
		const long = flashNoteInput({ item, answer, picks: [], dontKnow: false, conf: 90, secs: 5, said: "one two three four five six seven eight nine ten eleven twelve", recallWhy: "fine" });
		assert.equal(long?.deck, "problems");
		assert.equal(long?.verdict, "fine");
	});

	it("skips a right answer on a card with no recall step", () => {
		assert.equal(flashNoteInput({ item, answer: { ...answer, recalled: null }, picks: [1], dontKnow: false, conf: 100, secs: 5 }), null);
	});

	it("takes a concept answer solved with hints and skips a wrong one", () => {
		const pose = { id: "algo.a", probe: "p", cue: "near", mode: "recall" } as never;
		const graded = { outcome: "solved_with_hints", rating: 2, feedback: "f", miss: null, target: "t", key: "k", title: "T" } as const;
		assert.equal(conceptNoteInput({ pose, answer: "a", conf: 90, secs: 1, hints: 1, failures: 0, graded })?.deck, "concepts");
		const v2 = conceptNoteInput({ pose, answer: "a", conf: 90, secs: 1, hints: 1, failures: 0, graded: { ...graded, target: undefined, modelAnswer: "the model answer", points: [{ point: "p1", hit: true, note: "" }, { point: "p2", hit: false, note: "" }] } });
		assert.equal(v2?.card["Model answer"], "the model answer");
		assert.equal(v2?.card["Required points"], "p1; p2");
		assert.ok(!("Target" in v2!.card));
		assert.equal(conceptNoteInput({ pose, answer: "a", conf: 30, secs: 1, hints: 0, failures: 0, graded: { ...graded, outcome: "wrong" } }), null);
	});
});
