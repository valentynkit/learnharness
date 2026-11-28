// The feedback ladder and the session close compose into the teacher's
// prompt (learning spec 2026-11-28 §4-5).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { composeInstructions } from "../src/agent/teacher-agent.ts";

describe("teacher prompt: feedback ladder", () => {
	const prompt = composeInstructions("teacher");

	it("carries the ladder with its five rungs and the step-down check", () => {
		assert.match(prompt, /## After each answer: the feedback ladder/);
		for (const rung of ["Clean", "Right but shaky", "Single miss", "Stuck", "Missing prerequisite"]) {
			assert.ok(prompt.includes(rung), rung);
		}
		assert.match(prompt, /step-down check/);
	});

	it("carries the session close", () => {
		assert.match(prompt, /## Closing the session/);
	});

	it("no longer asks the teacher for concept candidates", () => {
		assert.doesNotMatch(prompt, /output at most 3 concept candidates/);
	});

	it("reads his thinking on every answer", () => {
		assert.match(prompt, /a right answer with a wrong reason is rung 1/);
	});
});
