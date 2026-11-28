// One plural, one minutes rule, one outcome map (phase 6 plan Task 2).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fmtMinutes, minutesOf, plural } from "../src/core/format.ts";
import * as core from "../src/core/index.ts";
import { OUTCOME_VERDICT } from "../src/core/glossary.ts";

describe("format", () => {
	it("plural", () => {
		assert.equal(plural(1, "confident error"), "1 confident error");
		assert.equal(plural(2, "confident error"), "2 confident errors");
		assert.equal(plural(0, "item"), "0 items");
		assert.equal(plural(3, "proof", "proofs!"), "3 proofs!");
	});
	it("minutesOf rounds whole minutes up, at least 1", () => {
		assert.equal(minutesOf(372), 7);
		assert.equal(minutesOf(0), 1);
		assert.equal(minutesOf(480), 8);
	});
	it("fmtMinutes", () => {
		assert.equal(fmtMinutes(12), "~12 min");
	});
	it("the conclude outcome map lives once, in the glossary", () => {
		assert.deepEqual(OUTCOME_VERDICT, { solved: "right", solvedWithHints: "partly", movedOn: "missed", surrendered: "missed" });
		assert.equal("CONFIDENT_ERROR" in core, false, "concept.ts reads CONFIDENT_ERROR_AT");
	});
});
