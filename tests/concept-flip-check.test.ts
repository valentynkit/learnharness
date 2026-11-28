import assert from "node:assert/strict";
import { test } from "node:test";
import { differingPoints, eligibleEvents, point0ByModel, tally, verdict, type ReviewEvent } from "../scripts/concept-flip-check.ts";

const rev = (t: string, over: Partial<ReviewEvent> = {}): ReviewEvent => ({
	kind: "review", t, concept: "c.a", iid: `i-${t}`, answer: "x", grader: "app:sonnet:g5", points: [{ point: "p", hit: true }], ...over,
});

test("eligibleEvents keeps model-graded reviews, drops script, surrender, voided, no iid", () => {
	const events: ReviewEvent[] = [
		rev("2026-11-28T10:00:00+02:00"),
		rev("2026-11-28T09:00:00+02:00", { grader: "app:script" }),
		rev("2026-11-28T09:30:00+02:00", { grader: "app:surrender" }),
		rev("2026-11-28T11:00:00+02:00", { concept: "c.b" }),
		{ kind: "review-void", t: "2026-11-28T12:00:00+02:00", concept: "c.b", review_t: "2026-11-28T11:00:00+02:00" },
		rev("2026-11-28T08:00:00+02:00", { iid: undefined }),
		rev("2026-11-28T07:00:00+02:00", { concept: "c.b" }),
	];
	assert.deepEqual(eligibleEvents(events, 20).map((e) => e.t), ["2026-11-28T07:00:00+02:00", "2026-11-28T10:00:00+02:00"]);
});

test("eligibleEvents takes the oldest n", () => {
	const events = [rev("2026-11-28T12:00:00+02:00"), rev("2026-11-28T10:00:00+02:00"), rev("2026-11-28T11:00:00+02:00")];
	assert.deepEqual(eligibleEvents(events, 2).map((e) => e.t), ["2026-11-28T10:00:00+02:00", "2026-11-28T11:00:00+02:00"]);
});

test("differingPoints skips point 0 of a predict item", () => {
	assert.deepEqual(differingPoints("explain", [true, true, false], [false, true, true]), { compared: 3, differing: [0, 2] });
	assert.deepEqual(differingPoints("predict", [true, true, false], [false, true, true]), { compared: 2, differing: [2] });
});

test("verdict switches above 10 percent", () => {
	assert.equal(verdict(40, 4), "verdict: one call holds");
	assert.equal(verdict(40, 5), "verdict: bring back three votes");
	assert.equal(verdict(0, 0), "verdict: one call holds");
});

test("eligibleEvents keeps only reviews graded by the current prompt version", () => {
	const events = [rev("2026-11-28T10:00:00+02:00", { grader: "app:sonnet:g4" }), rev("2026-11-28T11:00:00+02:00", { grader: "app:sonnet:g5" })];
	assert.deepEqual(eligibleEvents(events, 20).map((e) => e.t), ["2026-11-28T11:00:00+02:00"]);
});

test("tally leaves failed reruns out of the denominator and counts them", () => {
	const t = tally([
		{ format: "explain", stored: [true, true], runs: [[true, false], null] },
		{ format: "predict", stored: [true, true, false], runs: [null, null] },
		{ format: "explain", stored: [true], runs: [[true], [true]] },
	]);
	assert.deepEqual(t, { compared: 4, differing: 1, failedRuns: 3, totalRuns: 6 });
});

test("a predict point 0 the model decided is compared; a script-decided one is not", () => {
	assert.deepEqual(differingPoints("predict", [true, true], [false, true], true), { compared: 2, differing: [0] });
	assert.deepEqual(differingPoints("predict", [true, true], [false, true]), { compared: 1, differing: [] });
	assert.equal(point0ByModel([{ point: "3", hit: true, note: "model: n" }]), true);
	assert.equal(point0ByModel([{ point: "3", hit: true, note: "n" }]), false);
	assert.equal(tally([{ format: "predict", stored: [true, true], runs: [[false, true]], point0Model: true }]).differing, 1);
});

test("eligibleEvents keeps a +m0 review", () => {
	assert.equal(eligibleEvents([rev("2026-11-28T10:00:00+02:00", { grader: "app:sonnet:g5+m0" })], 5).length, 1);
});
