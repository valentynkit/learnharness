// One feedback voice for every agent that judges his answers (spec 2026-11-28 coherent UX §4.5).
import assert from "node:assert/strict";
import * as fs from "node:fs";
import { describe, it } from "node:test";
import { composeInstructions } from "../src/agent/teacher-agent.ts";

const fragment = fs.readFileSync(new URL("../src/agent/prompts/shared/17-feedback-voice.md", import.meta.url), "utf8");

describe("feedback voice", () => {
	for (const agent of ["teacher", "prober", "practice"] as const) {
		it(`reaches the ${agent}`, () => {
			const p = composeInstructions(agent);
			for (const part of ["Right:", "Missing:", "Next time:", "you were N% sure"]) assert.ok(p.includes(part), `${agent}: ${part}`);
		});
	}
	it("formatting defaults to short prose", () => {
		const f = fs.readFileSync(new URL("../src/agent/prompts/shared/40-formatting.md", import.meta.url), "utf8");
		assert.doesNotMatch(f, /maximally/);
		assert.doesNotMatch(f, /when in doubt, structure it/);
	});
	it("names no domain", () => {
		assert.doesNotMatch(fragment.toLowerCase(), /prefix|leetcode|rust/);
	});
});
