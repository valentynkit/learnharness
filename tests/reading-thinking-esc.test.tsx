// Esc leaves the reading-thinking field too (spec 2026-11-28 coherent UX §5.7, phase 6 plan Task 4).
import React, { act } from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, { window: dom.window, document: dom.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
const { createRoot } = await import("react-dom/client");
const { ReadingThinkingField } = await import("../components/reading-thinking.tsx");

test("Esc in the field stops dictation and blurs it", async () => {
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	let escaped = 0;
	try {
		await act(async () => root.render(<ReadingThinkingField value="" revision={0} onChange={() => {}} onEscape={() => escaped++} claim={false} />));
		const ta = host.querySelector<HTMLElement>("[data-file-path-input]")!;
		let blurred = 0;
		ta.blur = () => { blurred++; };
		const e = Object.assign(new dom.window.Event("keydown", { bubbles: true, cancelable: true }), { key: "Escape", code: "Escape", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false });
		await act(async () => { ta.dispatchEvent(e); });
		assert.equal(escaped, 1);
		assert.equal(blurred, 1);
	} finally {
		await act(async () => root.unmount());
		host.remove();
	}
});
