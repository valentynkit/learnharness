// One reveal card for both Review decks (learning spec 2026-11-28 review reveal).
import React from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ReviewReveal } from "../components/review-reveal.tsx";
import { conceptReveal, flashReveal, splitNote } from "../src/core/reveal-model.ts";

const graded = { outcome: "solved_with_hints", rating: 2, feedback: "Right: base case. Add: an equation.", miss: null, target: "holds before the loop", key: "A loop invariant holds before the loop and after each pass.", title: "Loop invariant", next: "2026-12-01T09:00:00Z" } as const;
const concept = { pose: { id: "algo.inv", probe: "p" } as never, answer: "base case, induction", conf: 60, secs: 5, hints: 0 as const, failures: 0, graded };
const item = { token: "t", gist: "g", phrasing: "q", kind: "trap", recall: true, multi: false, options: [{ n: 1, text: "a sorted copy" }, { n: 2, text: "a count table" }], minutes: 1 };
const answer = (correct: boolean) => ({ correct, recalled: correct, key: ["a count table"], why: "sums pass wrong multiplicities", rebuttal: correct ? null : "a sorted copy costs n log n", title: "Check if Array is Good", rating: correct ? 3 : 1, recall: null, fade: false });

describe("conceptReveal", () => {
	it("labels the asked part and the grader, and keeps the whole key apart", () => {
		const m = conceptReveal(concept)!;
		// The grader's line is the visible On your answer row (spec 2026-11-28 coherent UX §4.3, phase 4 ruling 2).
		assert.deepEqual(m.rows.map((r) => r.label), ["Asked about"]);
		assert.equal(m.rows[0]!.text, "holds before the loop");
		assert.equal(m.onYourAnswer, graded.feedback);
		assert.equal(m.wholeIdea, graded.key);
		assert.equal(m.answer, "base case, induction");
	});
	it("shows Don't know for a surrendered card (spec §4.3)", () => {
		assert.equal(conceptReveal({ ...concept, surrendered: true, answer: "" })!.answer, "Don't know");
	});
});

describe("conceptReveal, surrendered v2 card", () => {
	const v2 = { pose: { id: "algo.inv", probe: "p", iid: "algo.inv-1" } as never, answer: "", conf: 0, secs: 5, hints: 0 as const, failures: 0, surrendered: true };
	it("shows the required points as missed and the model answer", () => {
		const points = [{ point: "names the base case", hit: false, note: "" }];
		const m = conceptReveal({ ...v2, graded: { ...graded, outcome: "surrendered", rating: 1, points, modelAnswer: "The base case plus induction." } })!;
		assert.deepEqual(m.points, points);
		assert.equal(m.modelAnswer, "The base case plus induction.");
		assert.equal(m.rows.length, 0);
		assert.equal(m.answer, "Don't know");
	});
	it("puts the v2 grader line in On your answer", () => {
		const m = conceptReveal({ ...v2, surrendered: false, answer: "x", graded: { ...graded, points: [], modelAnswer: "M", feedback: "You named the base case; the step is missing." } })!;
		assert.equal(m.onYourAnswer, "You named the base case; the step is missing.");
	});
	it("takes the v2 branch from the iid even when no points were stored", () => {
		const m = conceptReveal({ ...v2, graded: { ...graded, outcome: "surrendered", rating: 1, modelAnswer: "The base case plus induction." } })!;
		assert.equal(m.modelAnswer, "The base case plus induction.");
		assert.equal(m.rows.length, 0);
		assert.ok(m.keyWhy);
	});
});

describe("flashReveal", () => {
	it("leads a single-pick miss with the pick and why not", () => {
		const m = flashReveal({ item, answer: answer(false), picks: [1], dontKnow: false, conf: 90, secs: 3 })!;
		assert.deepEqual(m.rows.map((r) => r.label), ["Your pick", "Why not", "Key", "Why"]);
		assert.equal(m.rows[0]!.text, "a sorted copy");
	});
	it("shows what he chose on any miss, rebuttal or not", () => {
		const noRebuttal = { ...answer(false), rebuttal: null };
		assert.deepEqual(flashReveal({ item, answer: noRebuttal, picks: [1], dontKnow: false, conf: 90, secs: 3 })!.rows.slice(0, 1), [{ label: "Your pick", text: "a sorted copy" }]);
		assert.deepEqual(flashReveal({ item, answer: noRebuttal, picks: [1, 2], dontKnow: false, conf: 90, secs: 3 })!.rows[0], { label: "Your pick", text: "a sorted copy; a count table" });
		assert.deepEqual(flashReveal({ item, answer: noRebuttal, picks: [], dontKnow: true, conf: 90, secs: 3 })!.rows[0], { label: "Your pick", text: "Don't know" });
		assert.equal(flashReveal({ item, answer: noRebuttal, picks: [1], dontKnow: false, conf: 90, secs: 3 })!.rows.some((r) => r.label === "Why not"), false);
	});

	it("has no answer toggle for a choice-only card", () => {
		assert.equal(flashReveal({ item, answer: answer(true), picks: [2], dontKnow: false, conf: 90, secs: 3 })!.answer, undefined);
	});
	it("keeps his words apart from the judge's reason (spec §5.4)", () => {
		const m = flashReveal({ item, answer: answer(true), picks: [], dontKnow: false, conf: 90, secs: 3, said: "count each value", recall: "right", recallWhy: "names the count table" })!;
		assert.equal(m.answer, "count each value");
		assert.equal(m.onYourAnswer, "names the count table");
	});
});

describe("ReviewReveal", () => {
	const now = new Date(2026, 10, 28, 15, 0);
	it("shows the rating word with its tone, meaning, back-in and calibration", () => {
		const html = renderToStaticMarkup(<ReviewReveal model={conceptReveal({ ...concept, conf: 40 })!} now={now} />);
		assert.match(html, /data-testid="result-chip"[^>]*data-tone="help"[^>]*>Hard</, "Hard reads in the help tone (spec §4.1)");
		assert.match(html, /right, with gaps/);
		assert.match(html, /back in 3 days/);
		assert.match(html, /you were only 40% sure/);
		assert.match(html, /Loop invariant/);
	});
	it("keeps the toggles closed by default", () => {
		const html = renderToStaticMarkup(<ReviewReveal model={conceptReveal(concept)!} now={now} />);
		assert.match(html, /data-fold-id="answer"[^>]*aria-expanded="false"|aria-expanded="false"[^>]*data-fold-id="answer"/);
		assert.doesNotMatch(html, /base case, induction/);
	});
});

describe("the reveal on the foundation", () => {
	const now = new Date(2026, 10, 28, 15, 0);
	const tone = (rating: number) => renderToStaticMarkup(<ReviewReveal model={{ ...conceptReveal(concept)!, rating }} now={now} />).match(/data-testid="result-chip"[^>]*data-tone="(\w+)"/)?.[1];
	it("maps ratings to result tones", () => {
		assert.deepEqual([1, 2, 3, 4].map(tone), ["miss", "help", "good", "easy"]);
	});
	it("shows On your answer as a visible row, reading text at his size, no rate tokens", () => {
		const html = renderToStaticMarkup(<ReviewReveal model={conceptReveal(concept)!} now={now} />);
		assert.match(html, /On your answer/);
		assert.match(html, /Right: base case\. Add: an equation\./);
		assert.doesNotMatch(html, /text-lg|--rate-/);
		assert.match(html, /--lh-prose-size/);
	});
	it("splitNote breaks both label sets", () => {
		assert.equal(splitNote("Held: a. Gap: b. Next time: c."), "Held: a.\nGap: b.\nNext time: c.");
		assert.equal(splitNote("Right: a. Missing: b. Next time: c."), "Right: a.\nMissing: b.\nNext time: c.");
	});
});

describe("header counts and line colors", async () => {
	const { countText } = await import("../components/review-progress.tsx");
	const { FlashCardLine } = await import("../components/flash-card-line.tsx");
	const deck = (done: number, plan: number, state: string) => ({ done, plan, state }) as never;

	it("reads 'set done' past the plan, never X of P", () => {
		assert.equal(countText(deck(3, 10, "in_plan")), "3 of 10 in today's set");
		assert.equal(countText(deck(10, 8, "plan_done")), "10 · set done");
		assert.equal(countText(deck(10, 8, "done")), "10 · set done");
	});

	it("colors a transcript tick by its rating", () => {
		const html = renderToStaticMarkup(<FlashCardLine output={{ item, answer: answer(true), picks: [2], dontKnow: false, conf: 90, secs: 3 }} />);
		// The rating word in its result tone (spec 2026-11-28 coherent UX §5.4).
		assert.match(html, /var\(--result-good\)/);
		assert.match(html, />✓ Good</);
	});
});

describe("a stated wrong idea on the reveal", () => {
	const v2 = { pose: { id: "algo.inv", probe: "p", iid: "algo.inv-1" } as never, answer: "load factor fixes it", conf: 90, secs: 5, hints: 0 as const, failures: 0 };
	const points = [{ point: "names the base case", hit: true, note: "" }];
	it("carries the trap that made the answer wrong", () => {
		const m = conceptReveal({ ...v2, graded: { ...graded, outcome: "wrong", rating: 1, points, modelAnswer: "M", trap: "load factor fixes the worst case" } })!;
		assert.equal(m.trap, "load factor fixes the worst case");
	});
	it("lists it under the required points as the wrong idea", () => {
		const m = conceptReveal({ ...v2, graded: { ...graded, outcome: "wrong", rating: 1, points, modelAnswer: "M", trap: "load factor fixes the worst case" } })!;
		const html = renderToStaticMarkup(<ReviewReveal model={m} />);
		assert.match(html, /data-testid="reveal-trap"/);
		assert.match(html, /✗ wrong idea<\/span>load factor fixes the worst case/);
		assert.ok(html.indexOf("names the base case") < html.indexOf("wrong idea"));
	});
	it("shows no wrong-idea row without a trap", () => {
		const m = conceptReveal({ ...v2, graded: { ...graded, outcome: "solved", rating: 3, points, modelAnswer: "M" } })!;
		assert.doesNotMatch(renderToStaticMarkup(<ReviewReveal model={m} />), /wrong idea/);
	});
});
