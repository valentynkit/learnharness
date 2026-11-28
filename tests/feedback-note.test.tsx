// The feedback ladder in the chat (learning spec 2026-11-28 §6): the note
// on his previous answer, empty reasoning rows, and the Why fallback.
import React from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { FeedbackNote } from "../components/feedback-note.tsx";
import { AnsweredCard } from "../components/answered-card.tsx";
import { feedbackLayout, reasoningVisible } from "../src/core/feedback-layout.ts";
import type { QuestionAnswerData } from "../src/core/question-core.ts";

const quizPart = (id: string, input: Record<string, unknown>, answered: boolean) => ({
	type: "tool-quiz",
	toolCallId: id,
	state: answered ? "output-available" : "input-available",
	input,
});
const msg = (...parts: { type: string; toolCallId?: string; state?: string; input?: unknown; text?: string }[]) => ({ role: "assistant", parts });

describe("FeedbackNote", () => {
	it("renders the label and the text", () => {
		const html = renderToStaticMarkup(<FeedbackNote text="Seed is 0 -> 1." />);
		assert.match(html, /data-testid="feedback-note"/);
		assert.match(html, /On your answer/);
		assert.match(html, /Seed is 0 -&gt; 1\./);
	});

	it("renders nothing for blank text", () => {
		assert.equal(renderToStaticMarkup(<FeedbackNote text="  " />), "");
	});
});

describe("feedbackLayout", () => {
	it("shows feedback on a call that follows an answered question, across messages", () => {
		const layout = feedbackLayout([
			msg(quizPart("q1", { question: "a" }, true)),
			msg(quizPart("q2", { question: "b", feedback: "Close: the seed is missing.", rung: 2 }, false)),
		]);
		assert.equal(layout.get("q2")?.feedback, "Close: the seed is missing.");
	});

	it("drops feedback on the chat's first quizzing call", () => {
		const layout = feedbackLayout([msg(quizPart("q1", { question: "a", feedback: "nothing to attach to" }, false))]);
		assert.equal(layout.get("q1")?.feedback, undefined);
	});

	it("marks an answered card whose next quizzing call carries feedback", () => {
		const layout = feedbackLayout([
			msg(quizPart("q1", { question: "a" }, true)),
			msg({ type: "text", text: "prose" }, quizPart("q2", { question: "b", feedback: "x" }, true)),
			msg(quizPart("q3", { question: "c" }, false)),
		]);
		assert.equal(layout.get("q1")?.nextHasFeedback, true);
		assert.equal(layout.get("q2")?.nextHasFeedback, false);
	});
});

describe("reasoning rows", () => {
	it("hide when the text is empty or blank", () => {
		assert.equal(reasoningVisible(""), false);
		assert.equal(reasoningVisible("  \n"), false);
		assert.equal(reasoningVisible(undefined), false);
		assert.equal(reasoningVisible("Lines 1-3 are right."), true);
	});
});

describe("AnsweredCard Why fallback", () => {
	const base: QuestionAnswerData = {
		kind: "quiz",
		questionText: "Seed?",
		options: [{ index: 1, label: "0 -> 1" }, { index: 2, label: "0 -> 0" }],
		dontKnow: false,
		answers: [{ index: 2, label: "0 -> 0", value: "b" }],
		correct: false,
		correctIndices: [1],
		explanation: "The empty prefix occurs once.",
	} as QuestionAnswerData;

	it("opens on a miss with no feedback after it", () => {
		const html = renderToStaticMarkup(<AnsweredCard answer={base} nextHasFeedback={false} />);
		assert.match(html, /The empty prefix occurs once\./);
	});

	it("stays tucked on a miss that the next call explains", () => {
		const html = renderToStaticMarkup(<AnsweredCard answer={base} nextHasFeedback={true} />);
		assert.doesNotMatch(html, /The empty prefix occurs once\./);
	});

	it("stays tucked on a right answer", () => {
		const right: QuestionAnswerData = { ...base, answers: [{ index: 1, label: "0 -> 1", value: "a" }], correct: true };
		const html = renderToStaticMarkup(<AnsweredCard answer={right} nextHasFeedback={false} />);
		assert.doesNotMatch(html, /The empty prefix occurs once\./);
	});
});
