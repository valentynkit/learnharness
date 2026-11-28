// Graded quiz items reach the learn CLI once each (spec 2026-11-28 coherent UX §5.2, phase 3 plan Task 6).
import assert from "node:assert/strict";
import { test } from "node:test";
import { recordQuizItems, resetQuizRecordCache } from "../src/server/quiz-record.ts";
import type { LhMessage } from "../src/core/native-messages.ts";
import type { LearnRun } from "../src/server/learn-cli.ts";

const call = (id: string, args: Record<string, unknown>, t: number) =>
	({ id: `a-${id}`, role: "assistant", content: [{ type: "toolCall", id, name: "probe", arguments: args }], stopReason: "toolUse", timestamp: t }) as unknown as LhMessage;
const result = (id: string, details: unknown, t: number) =>
	({ id: `r-${id}`, role: "toolResult", toolCallId: id, toolName: "probe", content: [], details, isError: false, timestamp: t }) as unknown as LhMessage;
const msgs = [
	call("q1", { run: { item: 1, of: 2 } }, 0),
	result("q1", { kind: "quiz", correct: true, confidence: 90, answers: [] }, 1),
	call("q2", { run: { item: 2, of: 2 } }, 2),
	result("q2", { kind: "quiz", dontKnow: true, answers: [] }, 3),
];

test("each item is sent once, with its verdict and confidence", async () => {
	resetQuizRecordCache();
	const sent: string[][] = [];
	const run = async (args: string[]): Promise<LearnRun> => (sent.push(args), { ok: true, json: { ok: true } });
	await recordQuizItems("chat1", msgs, run);
	await recordQuizItems("chat1", msgs, run);
	assert.equal(sent.length, 2);
	// --t is the graded time, so a retried record lands on its day (phase 6 plan Task 5).
	assert.deepEqual(sent[0], ["quiz", "item", "--key", "chat1:q1:1", "--run", "q1", "--item", "1", "--of", "2", "--verdict", "right", "--t", new Date(1).toISOString(), "--conf", "90"]);
	assert.deepEqual(sent[1], ["quiz", "item", "--key", "chat1:q1:2", "--run", "q1", "--item", "2", "--of", "2", "--verdict", "dontknow", "--t", new Date(3).toISOString()]);
});

test("a failing CLI is retried on the next persist and never throws", async () => {
	resetQuizRecordCache();
	let calls = 0;
	const warn = console.warn;
	console.warn = () => {};
	try {
		const failing = async (): Promise<LearnRun> => (calls++, { ok: false, error: "read-only" });
		await recordQuizItems("chat2", msgs.slice(0, 2), failing);
		await recordQuizItems("chat2", msgs.slice(0, 2), failing);
		assert.equal(calls, 2);
		const throwing = async (): Promise<LearnRun> => { throw new Error("boom"); };
		await recordQuizItems("chat2", msgs.slice(0, 2), throwing);
	} finally {
		console.warn = warn;
	}
});

// Phase 6 plan Task 5.
test("two overlapping persists send each key once", async () => {
	resetQuizRecordCache();
	const sent: string[] = [];
	let release!: () => void;
	const gate = new Promise<void>((r) => (release = r));
	const run = async (args: string[]): Promise<LearnRun> => {
		sent.push(args[3]!);
		await gate;
		return { ok: true, json: { ok: true } };
	};
	const a = recordQuizItems("chat3", msgs, run);
	const b = recordQuizItems("chat3", msgs, run);
	release();
	await Promise.all([a, b]);
	assert.deepEqual(sent, ["chat3:q1:1", "chat3:q1:2"]);
});

test("a malformed transcript warns and resolves", async () => {
	resetQuizRecordCache();
	const warn = console.warn;
	let warned = 0;
	console.warn = () => { warned++; };
	try {
		const bad = [{ role: "assistant", content: null, timestamp: 0 }] as unknown as LhMessage[];
		await recordQuizItems("chat4", bad, async () => ({ ok: true, json: {} }));
		assert.equal(warned, 1);
	} finally {
		console.warn = warn;
	}
});

test("an item with no graded time leaves --t out, so the CLI stamps now (review fix)", async () => {
	resetQuizRecordCache();
	const sent: string[][] = [];
	const untimed = [call("u1", { run: { item: 1, of: 1 } }, 0), { ...result("u1", { kind: "quiz", correct: true, confidence: 60, answers: [] }, 0), timestamp: undefined } as unknown as LhMessage];
	await recordQuizItems("chat5", untimed, async (args) => (sent.push(args), { ok: true, json: {} }));
	assert.equal(sent.length, 1);
	assert.ok(!sent[0]!.includes("--t"));
});
