// The quiz run position on probe and problem (spec 2026-11-28 coherent UX §5.2, phase 3 plan Task 1).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseRun, practiceProbeInputSchema, probeQuizInputSchema } from "../src/core/question-core.ts";
import { problemInputObject } from "../src/agent/tools/practice.ts";
import { practiceProbeTool } from "../src/agent/tools.ts";

test("parseRun keeps a valid position and rejects the rest", () => {
	assert.deepEqual(parseRun({ run: { item: 3, of: 9 } }), { item: 3, of: 9 });
	for (const run of [{ item: 0, of: 9 }, { item: 4, of: 3 }, { item: "3", of: 9 }, { item: 1.5, of: 3 }, undefined, null]) {
		assert.equal(parseRun({ run }), null, JSON.stringify(run));
	}
	assert.equal(parseRun(null), null);
});

test("practice probe and problem take run; the Learn prober does not", () => {
	assert.ok("run" in practiceProbeInputSchema.properties);
	assert.ok(!("run" in probeQuizInputSchema.properties));
	assert.ok("run" in problemInputObject.properties);
	assert.equal(practiceProbeTool.name, "probe");
	assert.equal(practiceProbeTool.parameters, practiceProbeInputSchema);
});

const quizSection = (s: string) => s.slice(s.indexOf("## Quiz mode"), s.indexOf("## Flash"));
// Quiz mode lives only in the learning override (it names that workspace's files); the repo copy has none.
test("the practice override asks for run and forbids the go-ahead stub", () => {
	const override = readFileSync(join(homedir(), "PersonalOS/learning/harness/prompts/practice/00-base.md"), "utf8");
	assert.match(quizSection(override), /pass `run`/);
	assert.match(quizSection(override), /no request for a go-ahead/);
	assert.match(quizSection(override), /The app shows the score/);
});

test("a run with item past of is refused back to the agent (review fix)", async () => {
	const input = { question: "q", options: [{ label: "A", value: "a" }, { label: "B", value: "b" }], explanation: "e", correctAnswer: "a", run: { item: 10, of: 9 } };
	const res = await practiceProbeTool.execute("c1", input as never);
	assert.match(JSON.stringify(res), /run\.item must be at most run\.of/);
});

test("problem refuses item past of too", async () => {
	const { problemTool } = await import("../src/agent/tools/practice.ts");
	const tool = problemTool({ problemActive: false } as never);
	const res = await tool.execute("p1", { statement: "s", mode: "recall", modelSolution: "m", run: { item: 4, of: 3 } } as never);
	assert.match(JSON.stringify(res), /run\.item must be at most run\.of/);
});
