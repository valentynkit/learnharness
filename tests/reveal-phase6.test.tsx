// Reveal leftovers (spec 2026-11-28 coherent UX §5.4, phase 6 plan Task 6).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { conceptReveal, flashReveal } from "../src/core/reveal-model.ts";
import { JUDGE_OUT } from "../src/core/flash.ts";
import { ReviewReveal } from "../components/review-reveal.tsx";
import { AnsweredCard } from "../components/answered-card.tsx";

const POSE = { id: "a", cue: "near", mode: "recall", probe: "Why?" };

describe("reveal", () => {
	it("a v1 concept surrender shows no On your answer", () => {
		const m = conceptReveal({ pose: POSE, answer: "", conf: 0, secs: 3, hints: 0, failures: 0, surrendered: true, graded: { outcome: "surrendered", rating: 1, feedback: "Missing: everything.", miss: null, target: "t", key: "k", title: "T" } } as never)!;
		assert.equal(m.onYourAnswer, undefined);
	});
	it("a judge-out recall shows a warn notice, not On your answer", () => {
		const item = { id: "i", title: "T", options: [{ n: 1, text: "a" }], recall: true } as never;
		const m = flashReveal({ item, answer: { correct: true, rating: 3, key: ["k"], why: "w", title: "T" }, picks: [1], dontKnow: false, conf: 70, secs: 5, recall: "wrong", recallWhy: JUDGE_OUT } as never)!;
		assert.equal(m.onYourAnswer, undefined);
		assert.equal(m.graderOut, true);
		const html = renderToStaticMarkup(<ReviewReveal model={m} />);
		assert.match(html, /data-testid="notice" data-level="warn"/);
		assert.ok(!html.includes("grader unavailable</dd>"));
	});
});

describe("answered card, one predicate", () => {
	it("correct undefined on a quiz answer: Missed and Why open, together", () => {
		const html = renderToStaticMarkup(
			<AnsweredCard answer={{ kind: "quiz", questionText: "Q?", options: [{ index: 1, label: "a" }, { index: 2, label: "b" }], dontKnow: false, answers: [{ index: 2, label: "b", value: "b" }], correctIndices: [1], explanation: "THE-WHY" } as never} />,
		);
		assert.match(html, /Missed/);
		assert.match(html, /THE-WHY/);
	});
});
