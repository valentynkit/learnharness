// Why opens on every miss; a prediction is a guess, never red (spec 2026-11-28 coherent UX §5.1, §7a).
import React from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AnsweredCard } from "../components/answered-card.tsx";
import type { QuestionAnswerData } from "../src/core/question-core.ts";

const base = {
	kind: "quiz",
	questionText: "Seed?",
	options: [{ index: 1, label: "0 -> 1" }, { index: 2, label: "0 -> 0" }],
	dontKnow: false,
	answers: [{ index: 2, label: "0 -> 0", value: "b" }],
	correct: false,
	correctIndices: [1],
	explanation: "The empty prefix occurs once.",
} as QuestionAnswerData;

describe("Why on a miss", () => {
	it("is open on a missed check", () => {
		assert.match(renderToStaticMarkup(<AnsweredCard answer={base} />), /The empty prefix occurs once\./);
	});
	it("is open on a don't-know", () => {
		assert.match(renderToStaticMarkup(<AnsweredCard answer={{ ...base, dontKnow: true, answers: [], correct: undefined }} />), /The empty prefix occurs once\./);
	});
	it("stays folded on a right answer", () => {
		const right = { ...base, answers: [{ index: 1, label: "0 -> 1", value: "a" }], correct: true } as QuestionAnswerData;
		assert.doesNotMatch(renderToStaticMarkup(<AnsweredCard answer={right} />), /The empty prefix occurs once\./);
	});
});

describe("a prediction", () => {
	const guess = { ...base, questionType: "predict" } as QuestionAnswerData;
	it("reads Your guess, never incorrect or red", () => {
		const html = renderToStaticMarkup(<AnsweredCard answer={guess} />);
		assert.match(html, /Your guess/);
		assert.doesNotMatch(html, /incorrect/);
		assert.doesNotMatch(html, /red-500/);
	});
	it("keeps its explanation folded", () => {
		assert.doesNotMatch(renderToStaticMarkup(<AnsweredCard answer={guess} />), /The empty prefix occurs once\./);
	});
});

// Phase 2: the answered check on the foundation (spec 2026-11-28 coherent UX §5.1, plan Task 4).
describe("the answered check card on the foundation", () => {
	const right = { ...base, answers: [{ index: 1, label: "0 -> 1", value: "a" }], correct: true } as QuestionAnswerData;
	const render = (a: QuestionAnswerData) => renderToStaticMarkup(<AnsweredCard answer={a} />);
	it("a miss reads Missed in the miss tone, a right answer Right in good", () => {
		assert.match(render(base), /data-tone="miss"[^>]*>Missed</);
		assert.match(render(right), /data-tone="good"[^>]*>Right</);
	});
	it("says calibration only when off", () => {
		assert.match(render({ ...base, confidence: 80 }), /you were 80% sure/);
		assert.doesNotMatch(render({ ...right, confidence: 100 }), /sure/);
		assert.match(render({ ...right, confidence: 40 }), /you were only 40% sure/);
	});
	it("a prediction with a pick is Your guess and nothing on it is the miss tone", () => {
		const html = render({ ...base, questionType: "predict" } as QuestionAnswerData);
		assert.match(html, /Your guess/);
		assert.doesNotMatch(html, /data-tone="miss"|--result-miss/);
	});
	it("a prediction answered Don't know says Don't know, not Your guess (ruling 1)", () => {
		const html = render({ ...base, questionType: "predict", dontKnow: true, answers: [], correct: undefined } as QuestionAnswerData);
		assert.match(html, /Don&#x27;t know/);
		assert.doesNotMatch(html, /Your guess/);
	});
	it("a don't-know check has one Don't know, no extra line", () => {
		const html = render({ ...base, dontKnow: true, answers: [], correct: undefined });
		assert.equal(html.match(/Don&#x27;t know/g)?.length, 1);
		assert.doesNotMatch(html, /I don&#x27;t know|didn&#x27;t know/);
	});
	it("uses no Tailwind result colours and no faded content", () => {
		for (const a of [base, right, { ...base, questionType: "predict" } as QuestionAnswerData, { ...base, dontKnow: true, answers: [], correct: undefined }]) {
			assert.doesNotMatch(render(a), /green-500|red-500|text-foreground\/50|text-\[15px\]/);
		}
	});
	it("question and options are in prose at his reading size", () => {
		const html = render(base);
		assert.match(html, /data-testid="answered-question"[^>]*class="[^"]*font-prose|class="[^"]*font-prose[^"]*"[^>]*data-testid="answered-question"/);
	});
	it("the Why trigger reads Why in both states", () => {
		assert.match(render(base), /▾ Why/);
		assert.match(render(right), /▸ Why/);
		assert.doesNotMatch(render(base), /Hide why/);
	});
});
