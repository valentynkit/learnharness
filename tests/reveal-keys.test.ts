// One key map for both reveals (spec learning 2026-11-29 step out and back §5.4).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { revealKeys, type RevealActions, type RevealState } from "../src/core/reveal-keys.ts";

const calls: string[] = [];
const actions: RevealActions = {
	next: () => calls.push("next"),
	handoff: () => calls.push("handoff"),
	switchDeck: () => calls.push("switch"),
	explain: () => calls.push("explain"),
	similar: () => calls.push("similar"),
	code: () => calls.push("code"),
	retry: () => calls.push("retry"),
	flag: () => calls.push("flag"),
	note: () => calls.push("note"),
	stop: () => calls.push("stop"),
};
const state = (over: Partial<RevealState> = {}): RevealState => ({
	handoff: false, enterSwitch: false, pastPlan: false, miss: false, graded: true, grading: false,
	retryable: false, flagged: false, hasNote: false, sw: null, ...over,
});
const shown = (keys: ReturnType<typeof revealKeys>) => keys.filter((k) => k.show).map((k) => k.k);
const listed = (keys: ReturnType<typeof revealKeys>) => keys.filter((k) => k.show && k.listed).map((k) => k.k);
const run = (keys: ReturnType<typeof revealKeys>, k: string) => {
	calls.length = 0;
	keys.find((x) => x.k === k && x.show)?.run();
	return calls.slice();
};

describe("revealKeys", () => {
	it("explain shows on every graded reveal, right and faded answers included", () => {
		assert.ok(shown(revealKeys("problems", state(), actions)).includes("e"));
		assert.ok(shown(revealKeys("concepts", state(), actions)).includes("e"));
	});

	it("an ungraded concept card: no explain, no Enter while grading, stop stays", () => {
		const keys = revealKeys("concepts", state({ graded: false, grading: true }), actions);
		assert.deepEqual(shown(keys), ["q"]);
	});

	it("a concept card the grader failed on offers retry and Enter", () => {
		const keys = revealKeys("concepts", state({ graded: false, retryable: true }), actions);
		assert.deepEqual(listed(keys), ["Enter", "r", "q"]);
		assert.deepEqual(run(keys, "r"), ["retry"]);
	});

	it("similar and code are problems only", () => {
		const c = shown(revealKeys("concepts", state({ miss: true }), actions));
		assert.ok(!c.includes("s") && !c.includes("c"));
		const p = shown(revealKeys("problems", state({ miss: true }), actions));
		assert.ok(p.includes("s") && p.includes("c"));
		assert.ok(!shown(revealKeys("problems", state(), actions)).includes("s"), "similar only on a miss");
	});

	it("both decks list the shared keys in one order", () => {
		const s = state({ hasNote: true, sw: { name: "concept cards", left: 3 } });
		const shared = ["Enter", "e", "b", "n", "q"];
		assert.deepEqual(listed(revealKeys("concepts", s, actions)).filter((k) => shared.includes(k)), shared);
		assert.deepEqual(listed(revealKeys("problems", s, actions)).filter((k) => shared.includes(k)), shared);
		assert.ok(shown(revealKeys("problems", s, actions)).includes("d"));
	});

	it("Enter takes the hand-off, then the switch, else next; k is bound past the plan but not listed", () => {
		assert.deepEqual(run(revealKeys("problems", state({ handoff: true }), actions), "Enter"), ["handoff"]);
		assert.deepEqual(run(revealKeys("problems", state({ enterSwitch: true }), actions), "Enter"), ["switch"]);
		assert.deepEqual(run(revealKeys("concepts", state(), actions), "Enter"), ["next"]);
		const past = revealKeys("concepts", state({ pastPlan: true }), actions);
		assert.ok(shown(past).includes("k") && !listed(past).includes("k"));
		assert.deepEqual(run(past, "k"), ["next"]);
	});

	it("at the hand-off the footer drops next and stop (the hand-off lists its own)", () => {
		const keys = revealKeys("concepts", state({ handoff: true }), actions);
		assert.ok(!listed(keys).includes("Enter") && !listed(keys).includes("q"));
		assert.ok(shown(keys).includes("q"), "q still works");
	});

	it("a flagged concept card says flagged and does not flag again; problems can add a note again", () => {
		const c = revealKeys("concepts", state({ flagged: true }), actions);
		assert.equal(c.find((k) => k.k === "b")?.label, "flagged");
		assert.deepEqual(run(c, "b"), []);
		assert.deepEqual(run(revealKeys("problems", state({ flagged: true }), actions), "b"), ["flag"]);
	});

	it("no explain action given: no explain key", () => {
		const { explain: _drop, ...rest } = actions;
		assert.ok(!shown(revealKeys("concepts", state(), rest)).includes("e"));
	});
});
