// The note on a right Review answer (learning spec 2026-11-28 review notes).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NOTE_SYSTEM_PROMPT, noteEligible, parseNote } from "../src/agent/review-note.ts";

const twelve = "one two three four five six seven eight nine ten eleven twelve";

describe("noteEligible", () => {
	it("skips a clean, confident, short right answer", () => {
		assert.equal(noteEligible({ right: true, conf: 90, helped: false, text: "prefix map" }), false);
	});
	it("takes low confidence, help, or a long answer", () => {
		assert.equal(noteEligible({ right: true, conf: 60, helped: false, text: "" }), true);
		assert.equal(noteEligible({ right: true, conf: 90, helped: true, text: "" }), true);
		assert.equal(noteEligible({ right: true, conf: 90, helped: false, text: twelve }), true);
	});
	it("never notes a wrong answer", () => {
		assert.equal(noteEligible({ right: false, conf: 30, helped: true, text: twelve }), false);
	});
});

describe("parseNote", () => {
	it("reads JSON wrapped in prose", () => {
		const n = parseNote('Sure: {"note": "Held: a. Gap: b. Next time: c.", "flaw": "trap"} done', "problems");
		assert.deepEqual(n, { note: "Held: a. Gap: b. Next time: c.", flaw: "trap" });
	});
	it("returns null for no note", () => {
		assert.equal(parseNote('{"note": null, "flaw": null}', "problems"), null);
		assert.equal(parseNote("no json here", "concepts"), null);
	});
	it("drops a flaw outside the deck's list", () => {
		assert.equal(parseNote('{"note": "Held: a.", "flaw": "trap"}', "concepts")?.flaw, null);
		assert.equal(parseNote('{"note": "Held: a.", "flaw": "cue"}', "concepts")?.flaw, "cue");
	});
});

describe("the prompt", () => {
	it("asks for the three parts and names no domain", () => {
		// Right / Missing / Next time replace Held / Gap (spec 2026-11-28 coherent UX §7a.5).
		for (const part of ["Right:", "Missing:", "Next time:"]) assert.ok(NOTE_SYSTEM_PROMPT.includes(part), part);
		assert.doesNotMatch(NOTE_SYSTEM_PROMPT.toLowerCase(), /prefix|leetcode|array/);
	});
});
