// One question layout for quiz and concept items (spec 2026-11-28 coherent UX §5.5, §6 phase 4 done criterion).
import React from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { QuestionDock } from "../components/question-dock.tsx";
import { ConceptDock } from "../components/concept-dock.tsx";
import { AnsweredCard } from "../components/answered-card.tsx";
import { RequiredPoints } from "../components/required-points.tsx";
import type { QuestionAnswerData } from "../src/core/question-core.ts";

const count = (html: string) => html.match(/data-testid="item-question"/g)?.length ?? 0;

test("a quiz choice item and a concept item render through one question component", () => {
	const quiz = renderToStaticMarkup(
		<QuestionDock toolName="probe" toolCallId="q1" input={{ question: "Which?", options: [{ label: "A", value: "a" }, { label: "B", value: "b" }], explanation: "e", correctAnswer: "a" } as never} expanded onExpand={() => {}} onSubmit={() => {}} />,
	);
	const concept = renderToStaticMarkup(
		<ConceptDock chatId="c" pending={{ toolCallId: "k1", pose: { id: "algo.a", probe: "Which wall moves?", give: ["the side"], code: "let x = 1;", lang: "rust" } as never, posedAt: Date.now() }} revealed={null} onNext={() => {}} onEnd={() => {}} />,
	);
	const answered = renderToStaticMarkup(<AnsweredCard answer={{ kind: "quiz", questionText: "Which?", answers: [], dontKnow: true, explanation: "e" } as unknown as QuestionAnswerData} />);
	assert.equal(count(quiz), 1);
	assert.equal(count(concept), 1);
	assert.equal(count(answered), 1);
	assert.match(concept, /Give: the side/);
	assert.match(concept, /language-rust|let x = 1;/);
});

test("RequiredPoints keeps hit and missed rows in their tones", () => {
	const html = renderToStaticMarkup(<RequiredPoints points={[{ point: "names the base case", hit: true, note: "" }, { point: "the step", hit: false, note: "absent" }]} />);
	assert.match(html, /--result-good[^>]*>✓ hit/);
	assert.match(html, /--result-miss[^>]*>✗ missed/);
	assert.match(html, /Required points/);
});

test("concept probes and setups are plain text, so Rust types survive (phase 4 review fix)", () => {
	const html = renderToStaticMarkup(
		<ConceptDock chatId="c" pending={{ toolCallId: "k2", pose: { id: "algo.a", probe: "nums is Vec<i32> and you add each n", setup: "# of swaps in Mutex<i32>" } as never, posedAt: Date.now() }} revealed={null} onNext={() => {}} onEnd={() => {}} />,
	);
	assert.match(html, /nums is Vec&lt;i32&gt; and you add each n/);
	assert.match(html, /# of swaps in Mutex&lt;i32&gt;/);
	assert.doesNotMatch(html, /<h1/);
});
