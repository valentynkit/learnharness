// Quiz items on the cards (spec 2026-11-28 coherent UX §5.2, phase 3 plan Tasks 3-4).
import React from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { QuestionDock } from "../components/question-dock.tsx";
import { AnsweredCard } from "../components/answered-card.tsx";
import { ConcludeCard, ProblemCard } from "../components/practice-cards.tsx";
import { PracticeDock } from "../components/practice-dock.tsx";
import { EndMarker } from "../components/kit/index.ts";
import { quizHeaderLabel } from "../src/core/quiz-run.ts";
import type { ArtifactPartProps } from "../src/core";
import type { QuestionAnswerData } from "../src/core/question-core.ts";

const run = { item: 3, of: 9 };
const probeInput = { question: "Which?", options: [{ label: "A", value: "a" }, { label: "B", value: "b" }], explanation: "e", correctAnswer: "a" };
const part = (over: Partial<ArtifactPartProps["part"]>): ArtifactPartProps["part"] => ({ type: "tool-problem", state: "input-available", toolCallId: "p1", ...over });
const dock = (input: unknown) =>
	renderToStaticMarkup(<QuestionDock toolName="probe" toolCallId="q1" input={input as never} expanded onExpand={() => {}} onSubmit={() => {}} />);
const answer = { kind: "quiz", tool: "probe", questionText: "Which?", options: [{ index: 1, label: "A" }], answers: [{ index: 1, label: "A", value: "a" }], correct: true, correctIndices: [1], dontKnow: false, explanation: "e" } as QuestionAnswerData;

describe("the quiz eyebrow", () => {
	it("dock and answered card read Quiz · 3 of 9 instead of Probe", () => {
		for (const html of [dock({ ...probeInput, run }), renderToStaticMarkup(<AnsweredCard answer={answer} input={{ ...probeInput, run }} />)]) {
			assert.match(html, /Quiz · 3 of 9/);
			assert.doesNotMatch(html, />Probe</);
		}
	});
	it("without run nothing changes", () => {
		assert.match(dock(probeInput), />Probe</);
		assert.doesNotMatch(dock(probeInput), /Quiz ·/);
	});
	it("problem card, practice dock and conclude card take the run from the pose", () => {
		assert.match(renderToStaticMarkup(<ProblemCard part={part({ input: { statement: "s", run } })} />), /Quiz · 3 of 9/);
		assert.match(
			renderToStaticMarkup(<PracticeDock problemCallId="p1" input={{ statement: "s", run }} expanded onExpand={() => {}} onSubmit={() => {}} />),
			/Quiz · 3 of 9/,
		);
		const conclude = renderToStaticMarkup(
			<ConcludeCard part={part({ type: "tool-conclude", input: { outcome: "surrendered", verdict: "v", missClass: "cue" }, problemInput: { mode: "recall", run }, reveal: "m" })} />,
		);
		assert.match(conclude, /Quiz · 3 of 9/);
		assert.match(conclude, /data-tone="miss"[^>]*>Missed</);
		assert.match(conclude, /Miss: cue/, "the miss class is a visible chrome line");
		assert.ok(conclude.indexOf("Miss: cue") < conclude.indexOf('data-testid="details"'), "outside the Details fold");
	});
	it("a plain practice conclude shows no miss line", () => {
		const html = renderToStaticMarkup(<ConcludeCard part={part({ type: "tool-conclude", input: { outcome: "surrendered", verdict: "v", missClass: "cue" }, problemInput: { mode: "recall" }, reveal: "m" })} />);
		assert.doesNotMatch(html, /Miss: cue/);
		assert.match(html, /Concluded/);
	});
});

describe("header and end", () => {
	it("the header reads Quiz · N of M until the run is done", () => {
		assert.equal(quizHeaderLabel({ item: 2, of: 6, done: false }), "Quiz · 2 of 6");
		assert.equal(quizHeaderLabel({ item: 6, of: 6, done: true }), null);
		assert.equal(quizHeaderLabel(null), null);
	});
	it("the end marker reads Quiz done · …", () => {
		assert.match(renderToStaticMarkup(<EndMarker mode="Quiz" lines={["1 of 3 right · 8 min"]} />), /Quiz done · 1 of 3 right · 8 min/);
	});
});
