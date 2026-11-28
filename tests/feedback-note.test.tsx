// The feedback ladder in the chat (learning spec 2026-11-28 §6): the note
// on his previous answer, empty reasoning rows, and the Why fallback.
import React from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { FeedbackNote } from "../components/feedback-note.tsx";
import { feedbackLayout, reasoningVisible } from "../src/core/feedback-layout.ts";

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

	it("uses the label and reading roles (spec 2026-11-28 coherent UX §4.2)", () => {
		const html = renderToStaticMarkup(<FeedbackNote text="Seed is 0 -> 1." />);
		assert.match(html, /<div class="font-ui text-xs text-muted-foreground">On your answer<\/div>/);
		assert.match(html, /data-testid="feedback-note-body"[^>]*class="[^"]*font-prose|class="[^"]*font-prose[^"]*"[^>]*data-testid="feedback-note-body"/);
	});

	it("renders nothing for blank text", () => {
		assert.equal(renderToStaticMarkup(<FeedbackNote text="  " />), "");
	});
});

describe("feedbackLayout", () => {
	it("attaches a call's feedback under the answered card it is about, across messages", () => {
		const layout = feedbackLayout([
			msg(quizPart("q1", { question: "a" }, true)),
			msg({ type: "text", text: "teaching prose" }, quizPart("q2", { question: "b", feedback: "Close: the seed is missing.", rung: 2 }, false)),
		]);
		assert.equal(layout.get("q1")?.noteAfter, "Close: the seed is missing.");
		assert.equal(layout.get("q2")?.noteAfter, undefined);
	});

	it("drops feedback on the chat's first quizzing call", () => {
		const layout = feedbackLayout([msg(quizPart("q1", { question: "a", feedback: "nothing to attach to" }, false))]);
		assert.equal([...layout.values()].some(s => s.noteAfter), false);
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


