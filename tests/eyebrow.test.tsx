// One eyebrow word per question, on the card, the dock and its collapsed bar (spec 2026-11-28 coherent UX §4.3, phase 6 plan Task 1).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { eyebrowFor } from "../src/core/eyebrow.ts";
import { QuestionDock } from "../components/question-dock.tsx";

describe("eyebrowFor", () => {
	it("names the tool's own phase first, then the kind", () => {
		assert.equal(eyebrowFor("probe"), "Probe");
		assert.equal(eyebrowFor("recall"), "Recall");
		assert.equal(eyebrowFor("quiz"), "Check");
		assert.equal(eyebrowFor("quiz", { predict: true }), "Prediction");
		assert.equal(eyebrowFor("explain"), "Explain");
		assert.equal(eyebrowFor("ask_user_question"), "Question");
	});
	it("a quiz run item says its place in the run", () => {
		assert.equal(eyebrowFor("probe", { quizRun: { item: 2, of: 6 } }), "Quiz · 2 of 6");
	});
});

describe("collapsed question bar", () => {
	it("a quiz item's bar says Quiz · N of M, not Probe", () => {
		const html = renderToStaticMarkup(
			<QuestionDock
				toolName="probe"
				toolCallId="c1"
				input={{ question: "Which?", options: [{ label: "a" }, { label: "b" }], explanation: "e", correctAnswer: "a", run: { item: 2, of: 6 } } as never}
				expanded={false}
				onExpand={() => {}}
				onSubmit={() => {}}
			/>,
		);
		const bar = html.slice(html.indexOf('data-testid="question-dock-bar"'));
		assert.ok(bar.includes("Quiz · 2 of 6"), bar.slice(0, 400));
		assert.ok(!bar.slice(0, 400).includes(">Probe<"));
	});
});
