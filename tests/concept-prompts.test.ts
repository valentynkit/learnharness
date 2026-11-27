/** Concept deck prompts (Review design 2026-11-27 §7): the probe checks
 *  and the reply parsers, without a model. */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { checkProbe, parseProbe, parseGrade, majorityGrade } = await import("../src/agent/concept-prompts.ts");

const KEY =
	"Expected O(1) per operation. If adversarial keys all collide, insert i compares against the i - 1 stored keys: 0 + 1 + ... + (n - 1) = n(n - 1)/2, so O(n^2) for the run.";

describe("checkProbe", () => {
	const ok = {
		probe: "An attacker makes every key land in one bucket. How many comparisons do n inserts cost in total?",
		target: "insert i compares against the i - 1 stored keys: 0 + 1 + ... + (n - 1) = n(n - 1)/2",
		value: "n(n - 1)/2",
		hint: "Count what the i-th insert has to look at.",
	};
	it("passes a clean probe", () => {
		assert.deepEqual(checkProbe(ok, KEY), []);
	});
	it("flags a target that is not in the key", () => {
		assert.match(checkProbe({ ...ok, target: "something else entirely" }, KEY).join(), /target/);
	});
	it("flags a probe that copies four content words of the target", () => {
		const leaky = { ...ok, probe: "Why does insert i compare against the i - 1 stored keys?" };
		assert.match(checkProbe(leaky, KEY).join(), /leak/);
	});
	it("flags a hint that copies the target", () => {
		assert.match(checkProbe({ ...ok, hint: "insert i compares against the stored keys" }, KEY).join(), /leak/);
	});
	it("flags two tasks", () => {
		assert.match(checkProbe({ ...ok, probe: "What is the total? And why is Rust safe?" }, KEY).join(), /one task/);
		assert.match(checkProbe({ ...ok, probe: "Give the total, and also explain SipHash." }, KEY).join(), /one task/);
	});
});

describe("parsers", () => {
	it("parseProbe reads the JSON and rejects missing fields", () => {
		const p = parseProbe('noise {"probe": "Q?", "target": "t", "value": null, "hint": "h"} tail');
		assert.deepEqual(p, { probe: "Q?", target: "t", value: null, hint: "h" });
		assert.equal(parseProbe('{"probe": "Q?"}'), null);
	});
	it("parseGrade validates the outcome enum and strips newlines", () => {
		assert.deepEqual(parseGrade('{"outcome": "solved", "miss": null, "feedback": "Right:\\nthe sum"}'), {
			outcome: "solved",
			miss: null,
			feedback: "Right: the sum",
		});
		assert.equal(parseGrade('{"outcome": "great", "miss": null, "feedback": "x"}'), null);
	});
	it("parseGrade requires a known miss class for anything but solved", () => {
		assert.equal(parseGrade('{"outcome": "wrong", "miss": "vibes: no", "feedback": "x"}'), null);
		assert.deepEqual(parseGrade('{"outcome": "wrong", "miss": "cue: named the wrong pattern", "feedback": "x"}')?.miss, "cue: named the wrong pattern");
		assert.equal(parseGrade('{"outcome": "solved_with_hints", "miss": "prereq:algo.x: missing", "feedback": "x"}')?.outcome, "solved_with_hints");
	});
});

describe("majorityGrade", () => {
	const g = (outcome: "solved" | "solved_with_hints" | "wrong") => ({ outcome, miss: outcome === "solved" ? null : "execution: x", feedback: outcome });
	it("takes the outcome two of three agree on, with that vote's feedback", () => {
		assert.equal(majorityGrade([g("solved"), g("wrong"), g("solved")])?.outcome, "solved");
	});
	it("a three-way split is the middle grade", () => {
		assert.equal(majorityGrade([g("solved"), g("wrong"), g("solved_with_hints")])?.outcome, "solved_with_hints");
	});
	it("ignores failed votes and needs at least two", () => {
		assert.equal(majorityGrade([g("wrong"), null, g("wrong")])?.outcome, "wrong");
		assert.equal(majorityGrade([g("solved"), null, null]), null);
	});
	it("two that disagree, with one failed, take the stricter", () => {
		assert.equal(majorityGrade([g("solved"), g("solved_with_hints"), null])?.outcome, "solved_with_hints");
	});
});
