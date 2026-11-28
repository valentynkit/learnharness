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
	assert.deepEqual(sent[0], ["quiz", "item", "--key", "chat1:q1:1", "--run", "q1", "--item", "1", "--of", "2", "--verdict", "right", "--conf", "90"]);
	assert.deepEqual(sent[1], ["quiz", "item", "--key", "chat1:q1:2", "--run", "q1", "--item", "2", "--of", "2", "--verdict", "dontknow"]);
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
