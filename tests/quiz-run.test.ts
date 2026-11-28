// The quiz run model from the transcript (spec 2026-11-28 coherent UX §5.2, phase 3 plan Task 2).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { quizEnd, quizEndsByCall, quizItems, quizProgress } from "../src/core/quiz-run.ts";
import type { LhMessage } from "../src/core/native-messages.ts";

const MIN = 60_000;
let n = 0;
const call = (id: string, name: string, args: Record<string, unknown>, t: number) =>
	({ id: `m${n++}`, role: "assistant", content: [{ type: "toolCall", id, name, arguments: args }], stopReason: "toolUse", timestamp: t }) as unknown as LhMessage;
const result = (id: string, name: string, details: unknown, t: number, isError = false) =>
	({ id: `m${n++}`, role: "toolResult", toolCallId: id, toolName: name, content: [{ type: "text", text: "ok" }], details, isError, timestamp: t }) as unknown as LhMessage;

const choice = (id: string, item: number, of: number, t: number, answer: Record<string, unknown>) => [
	call(id, "probe", { question: "q", options: [], explanation: "e", correctAnswer: "a", run: { item, of } }, t),
	result(id, "probe", { kind: "quiz", answers: [], dontKnow: false, ...answer }, t + MIN),
];
const written = (id: string, item: number, of: number, t: number, outcome: string, missClass?: string) => [
	call(id, "problem", { statement: "s", mode: "recall", modelSolution: "m", run: { item, of } }, t),
	result(id, "problem", null, t + 1),
	call(`${id}-c`, "conclude", { outcome, verdict: "v", ...(missClass ? { missClass } : {}) }, t + 2 * MIN),
	result(`${id}-c`, "conclude", null, t + 2 * MIN + 1),
];

const run3 = (base: number) => [
	...choice("a1", 1, 3, base, { correct: true, confidence: 90 }),
	...choice("a2", 2, 3, base + 3 * MIN, { correct: false, confidence: 85 }),
	...written("a3", 3, 3, base + 6 * MIN, "surrendered", "cue"),
];

describe("quizItems", () => {
	it("grades choice and written items in order", () => {
		const items = quizItems(run3(0), "chat1");
		assert.deepEqual(items.map((i) => i.verdict), ["right", "missed", "missed"]);
		assert.deepEqual(items.map((i) => i.conf), [90, 85, null]);
		assert.equal(items[2]!.written, true);
		assert.equal(items[2]!.missClass, "cue");
		assert.equal(items[0]!.key, "chat1:a1:1", "one key per run and item (phase 3 review fix)");
		assert.ok(items.every((i) => i.runId === "a1"));
	});
	it("maps outcomes: solved right, solvedWithHints partly, movedOn missed; Don't know is dontknow", () => {
		const msgs = [
			...written("w1", 1, 4, 0, "solved"),
			...written("w2", 2, 4, 10 * MIN, "solvedWithHints"),
			...written("w3", 3, 4, 20 * MIN, "movedOn"),
			...choice("c4", 4, 4, 30 * MIN, { dontKnow: true }),
		];
		assert.deepEqual(quizItems(msgs, "c").map((i) => i.verdict), ["right", "partly", "missed", "dontknow"]);
	});
	it("skips dismissed answers, dismissed problems, refused calls and calls without run", () => {
		const msgs = [
			...choice("d1", 1, 3, 0, { dismissed: true }),
			...written("d2", 2, 3, 5 * MIN, "dismissed"),
			call("d3", "probe", { question: "q", run: { item: 3, of: 3 } }, 9 * MIN),
			result("d3", "probe", { kind: "quiz", correct: true, answers: [] }, 9 * MIN + 1, true),
			call("x", "probe", { question: "q" }, 10 * MIN),
			result("x", "probe", { kind: "quiz", correct: true, answers: [] }, 10 * MIN + 1),
		];
		assert.deepEqual(quizItems(msgs, "c"), []);
	});
	it("keeps two runs in one chat apart", () => {
		const items = quizItems([...run3(0), ...run3(60 * MIN).map((m) => renameIds(m))], "c");
		assert.deepEqual([...new Set(items.map((i) => i.runId))], ["a1", "b1"]);
	});
});

function renameIds(m: LhMessage): LhMessage {
	return JSON.parse(JSON.stringify(m).replaceAll('"a1', '"b1').replaceAll('"a2', '"b2').replaceAll('"a3', '"b3')) as LhMessage;
}

describe("quizProgress and quizEnd", () => {
	it("an unfinished run has progress and no end", () => {
		const msgs = run3(0).slice(0, 4);
		assert.deepEqual(quizProgress(msgs), { runId: "a1", item: 2, of: 3, done: false });
		assert.equal(quizEnd(quizItems(msgs, "c"), "a1"), null);
	});
	it("a finished run ends with right, confident errors and minutes", () => {
		const msgs = run3(0);
		assert.equal(quizProgress(msgs)?.done, true);
		const end = quizEnd(quizItems(msgs, "c"), "a1")!;
		assert.deepEqual(end.lines, ["1 of 3 right · 1 confident error · 8 min"]);
		assert.equal(end.callId, "a3-c");
	});
	it("Don't know is never a confident error; zero errors drop the part", () => {
		const msgs = [...choice("k1", 1, 2, 0, { correct: true, confidence: 50 }), ...choice("k2", 2, 2, MIN, { dontKnow: true })];
		assert.deepEqual(quizEnd(quizItems(msgs, "c"), "k1")!.lines, ["1 of 2 right · 2 min"]);
	});
	it("quizEndsByCall maps only a finished run's last call", () => {
		const msgs = [...run3(0), ...run3(60 * MIN).map(renameIds).slice(0, 2)];
		const ends = quizEndsByCall(msgs, "c");
		assert.deepEqual([...ends.keys()], ["a3-c"]);
	});
	it("no run calls: no progress", () => {
		assert.equal(quizProgress([]), null);
	});
});

// Phase 3 review fixes.
describe("review fixes", () => {
	it("a posed choice item with the client's placeholder result is not graded", () => {
		const msgs = [...choice("p1", 1, 2, 0, { correct: true, confidence: 90 }), call("p2", "probe", { run: { item: 2, of: 2 } }, MIN), result("p2", "probe", null, MIN + 1)];
		assert.deepEqual(quizItems(msgs, "c").map((i) => i.callId), ["p1"]);
		assert.equal(quizProgress(msgs)?.done, false);
		assert.equal(quizEndsByCall(msgs, "c").size, 0);
	});
	it("a re-asked item number counts once (first graded wins) and the end marker follows the last item", () => {
		const msgs = [
			...choice("t1", 1, 3, 0, { correct: true, confidence: 70 }),
			...choice("t2", 2, 3, MIN * 2, { correct: false, confidence: 60 }),
			...choice("t2b", 2, 3, MIN * 4, { correct: true, confidence: 60 }),
			...choice("t3", 3, 3, MIN * 6, { correct: true, confidence: 60 }),
		];
		const items = quizItems(msgs, "c");
		assert.deepEqual(items.map((i) => i.callId), ["t1", "t2", "t3"]);
		assert.deepEqual([...quizEndsByCall(msgs, "c").entries()], [["t3", ["2 of 3 right · 7 min"]]]);
	});
	it("the last item re-asked: the marker sits after the re-ask", () => {
		const msgs = [...choice("s1", 1, 2, 0, { correct: true, confidence: 70 }), ...choice("s2", 2, 2, MIN * 2, { correct: false, confidence: 60 }), ...choice("s2b", 2, 2, MIN * 4, { correct: true, confidence: 60 })];
		assert.deepEqual([...quizEndsByCall(msgs, "c").keys()], ["s2b"]);
		assert.deepEqual(quizEndsByCall(msgs, "c").get("s2b"), ["1 of 2 right · 5 min"]);
	});
	it("a second run whose item 1 lacks run still starts a new run", () => {
		const msgs = [
			...choice("a1", 1, 2, 0, { correct: true, confidence: 70 }),
			...choice("a2", 2, 2, MIN, { correct: true, confidence: 70 }),
			call("b1", "probe", { question: "q" }, MIN * 3),
			result("b1", "probe", { kind: "quiz", correct: true, answers: [] }, MIN * 3 + 1),
			...choice("b2", 2, 2, MIN * 5, { correct: false, confidence: 70 }),
		];
		const items = quizItems(msgs, "c");
		assert.notEqual(items.at(-1)!.runId, items[0]!.runId);
		assert.deepEqual(quizEndsByCall(msgs, "c").get("a2"), ["2 of 2 right · 2 min"]);
	});
	it("record keys are per run and item, so a re-ask is one record", () => {
		const msgs = [...choice("k1", 1, 2, 0, { correct: false, confidence: 60 }), ...choice("k1b", 1, 2, MIN, { correct: true, confidence: 60 })];
		const items = quizItems(msgs, "chat");
		assert.equal(items.length, 1);
		assert.equal(items[0]!.verdict, "missed", "the first graded answer is the score");
	});
});

// Phase 6 plan Task 5.
const say = (t: number, stopReason = "stop") => ({ id: `m${n++}`, role: "assistant", content: [{ type: "text", text: "ok" }], stopReason, timestamp: t }) as unknown as LhMessage;

describe("abandoned and skipped", () => {
	it("the pause between items keeps the header: the agent stops and waits for Next problem (review fix)", () => {
		const msgs = [...run3(0).slice(0, 4), say(10 * MIN)];
		assert.equal(quizProgress(msgs)?.item, 2);
	});
	it("a run left for other work drops its header: a later item without run", () => {
		const msgs = [...run3(0).slice(0, 4), say(10 * MIN), call("x1", "probe", { question: "q" }, 12 * MIN)];
		assert.equal(quizProgress(msgs), null);
	});
	it("a question waiting keeps the header", () => {
		const msgs = [...run3(0).slice(0, 4), call("a3", "probe", { question: "q", run: { item: 3, of: 3 } }, 7 * MIN)];
		assert.equal(quizProgress(msgs)?.item, 3);
	});
	it("an answered item with feedback still streaming keeps the header", () => {
		const msgs = [...run3(0).slice(0, 4), say(10 * MIN, "pending")];
		assert.equal(quizProgress(msgs)?.item, 2);
	});
	it("a skipped item number is counted as skipped", () => {
		const msgs = [
			...choice("s1", 1, 4, 0, { correct: true, confidence: 60 }),
			...choice("s2", 2, 4, MIN, { correct: false, confidence: 60 }),
			...choice("s4", 4, 4, 2 * MIN, { correct: true, confidence: 60 }),
		];
		assert.deepEqual(quizEnd(quizItems(msgs, "c"), "s1")!.lines, ["2 of 3 right · 1 skipped · 3 min"]);
	});
});
