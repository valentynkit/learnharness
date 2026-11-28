// The folded note row on right Review answers (learning spec 2026-11-28 review notes).
import React from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ReviewNote } from "../components/review-note.tsx";
import { ConceptCardLine, FlashCardLine } from "../components/flash-card-line.tsx";

const NOTE = "Held: you named the map. Gap: the seed. Next time: check [k].";
const item = { token: "t", gist: "Count runs", phrasing: "q", kind: "recognize", recall: true, multi: false, options: [], minutes: 1 };
const answer = (correct: boolean) => ({ correct, recalled: true, key: ["k"], why: "w", rebuttal: null, title: "Subarray Sum", rating: 3, recall: "right", fade: false });

describe("ReviewNote", () => {
	it("renders nothing without a note", () => {
		assert.equal(renderToStaticMarkup(<ReviewNote />), "");
	});
	it("starts folded and opens on request", () => {
		assert.doesNotMatch(renderToStaticMarkup(<ReviewNote note={NOTE} />), /Gap: the seed/);
		assert.match(renderToStaticMarkup(<ReviewNote note={NOTE} open />), /Gap: the seed/);
	});
});

describe("card lines", () => {
	it("show the folded note on a right flash answer only", () => {
		const right = renderToStaticMarkup(<FlashCardLine output={{ item, answer: answer(true), picks: [], dontKnow: false, conf: 60, secs: 1, note: NOTE }} />);
		assert.match(right, /data-testid="review-note"/);
		const wrong = renderToStaticMarkup(<FlashCardLine output={{ item, answer: answer(false), picks: [], dontKnow: false, conf: 60, secs: 1, note: NOTE }} />);
		assert.doesNotMatch(wrong, /review-note/);
	});
	it("show the folded note on a solved concept answer", () => {
		const graded = { outcome: "solved", rating: 3, feedback: "f", miss: null, target: "t", key: "k", title: "T" };
		const html = renderToStaticMarkup(<ConceptCardLine output={{ pose: { id: "a", probe: "p" }, answer: "a", conf: 60, secs: 1, hints: 0, failures: 0, graded, note: NOTE }} />);
		assert.match(html, /data-testid="review-note"/);
	});
});
