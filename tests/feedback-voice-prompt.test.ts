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

// Phase 4: the Review model text in the one voice (spec 2026-11-28 coherent UX §4.5, §7a.5).
import { readFileSync as readFile } from "node:fs";
import { homedir as home } from "node:os";
import { join as joinPath } from "node:path";
import { JUDGE_SYSTEM_PROMPT } from "../src/agent/flash-judge.ts";
import { NOTE_SYSTEM_PROMPT } from "../src/agent/review-note.ts";

describe("Review prompts in the one voice", () => {
	it("the flash judge's why is verdict first, addressed to him, at most 15 words", () => {
		assert.match(JUDGE_SYSTEM_PROMPT, /verdict first/);
		assert.match(JUDGE_SYSTEM_PROMPT, /address him as you/);
		assert.match(JUDGE_SYSTEM_PROMPT, /at most 15 words/);
	});
	it("the review note uses Right, Missing, Next time", () => {
		assert.match(NOTE_SYSTEM_PROMPT, /^Right: /m);
		assert.match(NOTE_SYSTEM_PROMPT, /^Missing: /m);
		assert.match(NOTE_SYSTEM_PROMPT, /^Next time: /m);
		assert.doesNotMatch(NOTE_SYSTEM_PROMPT, /Held:|Gap:/);
	});
	it("the code reply ends without a closing question", () => {
		const s = readFile(joinPath(home(), "PersonalOS/learning/harness/prompts/practice/00-base.md"), "utf8");
		const code = s.split("\n").find((l) => l.startsWith("- **code**:"))!;
		assert.doesNotMatch(code, /closed question/);
		assert.match(code, /the cost in one line, then stop/);
	});
});
