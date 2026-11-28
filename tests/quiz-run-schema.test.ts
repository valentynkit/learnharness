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
