// `w` toggles the latest Why (spec 2026-11-28 coherent UX §5.1; phase 2 plan Task 7, ruling 5).
import React, { act } from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { test } from "node:test";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { KEYBOARD_ACTIONS, isTypingSurface } from "../src/core/keyboard.ts";
import { AnsweredCard } from "../components/answered-card.tsx";
import { toggleLatestWhy } from "../components/why-registry.ts";
import type { QuestionAnswerData } from "../src/core/question-core.ts";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, {
	window: dom.window, document: dom.document, HTMLElement: dom.window.HTMLElement,
	IS_REACT_ACT_ENVIRONMENT: true,
});

test("the registry binds toggle-why to w, and nothing else takes w", () => {
	const w = KEYBOARD_ACTIONS.filter((a) => a.binding === "w");
	assert.deepEqual(w.map((a) => a.id), ["toggle-why"]);
	assert.ok(!w[0]!.displayOnly, "dispatched, so the typing guard applies");
});

test("a bare w typed in a textarea is a typing surface, so the dispatcher drops it", () => {
	const ta = document.createElement("textarea");
	assert.equal(isTypingSurface({ target: ta } as unknown as KeyboardEvent), true);
});

const card = (explanation: string, correct: boolean) =>
	({
		kind: "quiz",
		questionText: "Seed?",
		options: [{ index: 1, label: "0 -> 1" }, { index: 2, label: "0 -> 0" }],
		dontKnow: false,
		answers: [{ index: correct ? 1 : 2, label: "x", value: "x" }],
		correct,
		correctIndices: [1],
		explanation,
	}) as QuestionAnswerData;

test("w opens the last card's Why and leaves the earlier one as it was", async () => {
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	try {
		await act(async () => root.render(<><AnsweredCard answer={card("FIRST-WHY", false)} /><AnsweredCard answer={card("SECOND-WHY", true)} /></>));
		assert.match(host.innerHTML, /FIRST-WHY/, "the miss arrives open");
		assert.doesNotMatch(host.innerHTML, /SECOND-WHY/, "the right one arrives folded");
		await act(async () => { assert.equal(toggleLatestWhy(), true); });
		assert.match(host.innerHTML, /SECOND-WHY/, "w opened the latest");
		assert.match(host.innerHTML, /FIRST-WHY/, "the earlier one is untouched");
		await act(async () => { toggleLatestWhy(); });
		assert.doesNotMatch(host.innerHTML, /SECOND-WHY/, "w again folds it");
	} finally {
		await act(async () => root.unmount());
		host.remove();
	}
	assert.equal(toggleLatestWhy(), false, "unmounted cards leave the registry");
});

test("w does nothing when the newest answered card has no Why (review fix, spec §5.1 'latest answered card')", async () => {
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	const explain = { kind: "explain", questionText: "Explain.", answers: [], text: "mine", committed: "KEY-TEXT", dontKnow: false } as unknown as QuestionAnswerData;
	try {
		await act(async () => root.render(<><AnsweredCard answer={card("RIGHT-WHY", true)} /><AnsweredCard answer={explain} /></>));
		await act(async () => { assert.equal(toggleLatestWhy(), false); });
		assert.doesNotMatch(host.innerHTML, /RIGHT-WHY/, "the older check stays folded");
	} finally {
		await act(async () => root.unmount());
		host.remove();
	}
});
