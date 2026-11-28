import assert from "node:assert/strict";
import { test } from "node:test";
import { FLASH_JUDGE_MODEL, JUDGE_SYSTEM_PROMPT, judgeRecall, type JudgeInput } from "../src/agent/flash-judge.ts";
import type { PiEngine } from "../src/agent/models.ts";

const input: JudgeInput = {
	gist: "two pointers on a sorted array",
	phrasing: "Why does moving the smaller side work?",
	keys: ["smaller side"],
	why: "the smaller wall caps the area",
	accept: [["smaller", "shorter"], ["cap", "limit"]],
	distractors: ["sort first"],
};

type Seen = { context: unknown; options: unknown };

function fake(run: (seen: Seen, signal?: AbortSignal) => AsyncIterable<unknown>): { engine: PiEngine; seen: Seen[] } {
	const seen: Seen[] = [];
	const engine = {
		model: { id: "fake" },
		streamFn: (_m: unknown, context: unknown, options: { signal?: AbortSignal }) => {
			const s = { context, options };
			seen.push(s);
			return run(s, options.signal);
		},
	} as unknown as PiEngine;
	return { engine, seen };
}

function done(text: string) {
	return async function* () {
		yield { type: "done", message: { role: "assistant", content: [{ type: "text", text }] } };
	};
}

test("the system prompt is the pinned text", () => {
	assert.equal(
		JUDGE_SYSTEM_PROMPT,
		[
			"You grade one typed answer to a flash card about a solved coding problem.",
			"Grade the idea, not the wording. A short or loose answer that states the deciding mechanism is right, even if it leaves out the why or a side detail. In a longer answer, grade the mechanism it commits to; a side remark that would not change the output does not make it wrong.",
			"It is wrong if it names one of the known wrong ideas, or uses the key's words with roles, order, direction, side or condition reversed or changed.",
			"It is partial only when the deciding mechanism itself is half there.",
			// The one voice for model text (spec 2026-11-28 coherent UX §4.5, §7a.5).
			"why: verdict first in a short clause, then what was right or missing; address him as you; at most 15 words.",
			'Reply with JSON only: {"verdict": "right" | "partial" | "wrong", "why": "<at most 15 words>"}',
		].join("\n"),
	);
});

test("FLASH_JUDGE_MODEL pins Sonnet on the Claude Code provider with thinking off", () => {
	assert.deepEqual(FLASH_JUDGE_MODEL, { provider: "claude-code", id: "sonnet", thinkingLevel: "off" });
});

test("returns the parsed verdict", async () => {
	const { engine } = fake(done('Sure: {"verdict": "partial", "why": "names the cap, misses the move"} done'));
	assert.deepEqual(await judgeRecall(engine, input, "it caps"), { verdict: "partial", why: "names the cap, misses the move" });
});

test("cuts why to 120 chars", async () => {
	const { engine } = fake(done(`{"verdict":"right","why":"${"x".repeat(300)}"}`));
	const v = await judgeRecall(engine, input, "x");
	assert.equal(v?.why.length, 120);
});

test("returns null on non-JSON or a wrong shape", async () => {
	assert.equal(await judgeRecall(fake(done("looks right to me")).engine, input, "x"), null);
	assert.equal(await judgeRecall(fake(done('{"verdict":"great","why":"x"}')).engine, input, "x"), null);
});

test("returns null past the timeout", async () => {
	const { engine } = fake((_s, signal) => ({
		[Symbol.asyncIterator]: () => ({
			next: () => new Promise((_, reject) => signal?.addEventListener("abort", () => reject(new Error("aborted")))),
		}),
	}));
	const started = Date.now();
	assert.equal(await judgeRecall(engine, input, "x", { timeoutMs: 50 }), null);
	assert.ok(Date.now() - started < 1000);
});

test("honors an outer abort signal", async () => {
	const { engine } = fake((_s, signal) => ({
		[Symbol.asyncIterator]: () => ({
			next: () => new Promise((_, reject) => signal?.addEventListener("abort", () => reject(new Error("aborted")))),
		}),
	}));
	const outer = new AbortController();
	setTimeout(() => outer.abort(), 20);
	assert.equal(await judgeRecall(engine, input, "x", { timeoutMs: 5000, signal: outer.signal }), null);
});

test("returns null on a provider error event", async () => {
	const { engine } = fake(async function* () {
		yield { type: "error", reason: "error", error: { errorMessage: "boom" } };
	});
	assert.equal(await judgeRecall(engine, input, "x"), null);
});

test("returns null when the call throws", async () => {
	const engine = { model: {}, streamFn: () => { throw new Error("no provider"); } } as unknown as PiEngine;
	assert.equal(await judgeRecall(engine, input, "x"), null);
});

test("onFail names why there is no verdict", async () => {
	const reasons: string[] = [];
	const onFail = (reason: string) => reasons.push(reason);
	const hang = fake((_s, signal) => ({
		[Symbol.asyncIterator]: () => ({
			next: () => new Promise((_, reject) => signal?.addEventListener("abort", () => reject(new Error("aborted")))),
		}),
	}));
	await judgeRecall(hang.engine, input, "x", { timeoutMs: 20, onFail });
	await judgeRecall(fake(async function* () {
		yield { type: "error", reason: "error", error: { errorMessage: "boom" } };
	}).engine, input, "x", { onFail });
	await judgeRecall(fake(done("looks right to me")).engine, input, "x", { onFail });
	await judgeRecall({ model: {}, streamFn: () => { throw new Error("no provider"); } } as unknown as PiEngine, input, "x", { onFail });
	assert.deepEqual(reasons, ["timeout after 20 ms", "provider error: boom", "unparsed reply: looks right to me", "threw: no provider"]);
});

test("onFail is not called when there is a verdict", async () => {
	const reasons: string[] = [];
	await judgeRecall(fake(done('{"verdict":"right","why":"ok"}')).engine, input, "x", { onFail: (r) => reasons.push(r) });
	assert.deepEqual(reasons, []);
});

test("sends no tools, the exact system prompt, and the card in the user message", async () => {
	const { engine, seen } = fake(done('{"verdict":"right","why":"ok"}'));
	await judgeRecall(engine, input, "the smaller wall");
	const ctx = JSON.stringify(seen[0]!.context);
	assert.ok(ctx.includes(JSON.stringify(JUDGE_SYSTEM_PROMPT).slice(1, -1)));
	const sent = seen[0]!.context as { tools?: unknown; messages: { role: string; toolsAdded?: unknown }[] };
	assert.equal(sent.messages[0]!.role, "system");
	assert.equal(sent.messages[0]!.toolsAdded, undefined);
	assert.equal(sent.tools, undefined);
	assert.ok(!ctx.includes("toolsAdded"));
	for (const part of [input.gist, input.phrasing, "smaller side", input.why, "Words a right answer tends to use", "smaller, shorter", "Known wrong ideas", "sort first", 'His words: \\"the smaller wall\\"']) {
		assert.ok(ctx.includes(part), part);
	}
	assert.equal((seen[0]!.options as { reasoning?: unknown }).reasoning, undefined);
});
