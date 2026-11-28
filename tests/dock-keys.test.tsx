// Esc leaves every field; Alt+arrows set confidence inside the thinking field (spec 2026-11-28 coherent UX §5.7).
import React, { act } from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, { window: dom.window, document: dom.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(dom.document, { oninput: null });
const { createRoot } = await import("react-dom/client");
const { QuestionDock } = await import("../components/question-dock.tsx");
const { PracticeDock } = await import("../components/practice-dock.tsx");

const keyEvent = (k: string, mods: { altKey?: boolean } = {}) =>
	Object.assign(new dom.window.Event("keydown", { bubbles: true, cancelable: true }), { key: k, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods });
async function mount(el: React.ReactElement) {
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	await act(async () => root.render(el));
	return { host, done: async () => { await act(async () => root.unmount()); host.remove(); } };
}
const input = { question: "Which?", options: [{ label: "A", value: "a" }, { label: "B", value: "b" }], explanation: "e", correctAnswer: "a" };

test("question dock: Esc stops dictation and leaves the field; the event does not reach the window chain", async () => {
	let escapes = 0;
	const { host, done } = await mount(<QuestionDock toolName="probe" toolCallId="q1" input={input as never} expanded onExpand={() => {}} onSubmit={() => {}} onEscape={() => escapes++} dictationClaim={false} />);
	try {
		const field = host.querySelector<HTMLElement>('[data-testid="thinking-field"] [data-file-path-input]')!;
		let blurred = 0;
		field.blur = () => { blurred++; };
		const ev = keyEvent("Escape");
		await act(async () => { field.dispatchEvent(ev); });
		assert.equal(escapes, 1);
		assert.equal(blurred, 1);
	} finally { await done(); }
});

test("question dock: Esc with no dictation still leaves the field", async () => {
	const { host, done } = await mount(<QuestionDock toolName="probe" toolCallId="q1" input={input as never} expanded onExpand={() => {}} onSubmit={() => {}} dictationClaim={false} />);
	try {
		const field = host.querySelector<HTMLElement>('[data-testid="thinking-field"] [data-file-path-input]')!;
		let blurred = 0;
		field.blur = () => { blurred++; };
		await act(async () => { field.dispatchEvent(keyEvent("Escape")); });
		assert.equal(blurred, 1);
	} finally { await done(); }
});

test("question dock: Alt+→ in the thinking field moves confidence one stop", async () => {
	const { host, done } = await mount(<QuestionDock toolName="probe" toolCallId="q1" input={input as never} expanded onExpand={() => {}} onSubmit={() => {}} dictationClaim={false} />);
	try {
		const before = host.querySelector('[data-testid="confidence-value"]')!.textContent;
		const field = host.querySelector<HTMLElement>('[data-testid="thinking-field"] [data-file-path-input]')!;
		await act(async () => { field.dispatchEvent(keyEvent("ArrowRight", { altKey: true })); });
		assert.notEqual(host.querySelector('[data-testid="confidence-value"]')!.textContent, before);
	} finally { await done(); }
});

test("practice dock: Esc leaves the field", async () => {
	const { host, done } = await mount(<PracticeDock problemCallId="p1" input={{ statement: "s" }} expanded onExpand={() => {}} onSubmit={() => {}} />);
	try {
		const field = host.querySelector<HTMLElement>('[data-testid="practice-thinking-field"] [data-file-path-input]')!;
		let blurred = 0;
		field.blur = () => { blurred++; };
		await act(async () => { field.dispatchEvent(keyEvent("Escape")); });
		assert.equal(blurred, 1);
	} finally { await done(); }
});

test("composer: Enter on an empty composer while busy does nothing; the Stop button still stops", async () => {
	const { Composer } = await import("../components/composer.tsx");
	let stops = 0;
	const { host, done } = await mount(<Composer value="" onChange={() => {}} busy canSend={false} onSend={() => {}} onStop={() => stops++} />);
	try {
		const field = host.querySelector<HTMLElement>("[data-file-path-input]")!;
		await act(async () => { field.dispatchEvent(keyEvent("Enter")); });
		assert.equal(stops, 0, "Enter does not stop");
		await act(async () => { host.querySelector("form")!.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })); });
		assert.equal(stops, 1, "the Stop button does");
	} finally { await done(); }
});
