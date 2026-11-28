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
