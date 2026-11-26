import React, { act } from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import type { FlashAnswer, FlashItem, FlashResultDetails } from "../src/core/flash.ts";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, { window: dom.window, document: dom.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
// react-dom checks for oninput when it loads, so it is imported after the stub.
Object.assign(dom.document, { oninput: null });
const { createRoot } = await import("react-dom/client");
const { FlashDock } = await import("../components/flash-dock.tsx");

const ITEM: FlashItem = {
	token: "t1", gist: "Sliding window", phrasing: "Longest run without repeats", kind: "pattern", recall: false, multi: false,
	options: [{ n: 1, text: "Two pointers" }, { n: 2, text: "Heap" }, { n: 3, text: "Stack" }], minutes: 5,
};
const ANSWER: FlashAnswer = { correct: true, recalled: null, key: ["Two pointers"], why: "Window shrinks on a repeat.", rebuttal: null, title: "Sliding window", rating: 3, recall: null, fade: false };
const ID = "call_flash_00000001";

type Call = Record<string, unknown>;
function setup(responses: Record<string, unknown> = {}) {
	const calls: Call[] = [];
	(globalThis as Record<string, unknown>).fetch = async (_u: string, init: { body: string }) => {
		const body = JSON.parse(init.body) as Call;
		calls.push(body);
		return new Response(JSON.stringify(responses[body.action as string] ?? {}), { status: 200 });
	};
	return calls;
}

async function mount(el: React.ReactElement) {
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	await act(async () => root.render(el));
	return { host, done: async () => { await act(async () => root.unmount()); host.remove(); } };
}
// linkedom has no KeyboardEvent: a plain Event carrying the fields the handlers read.
const keyEvent = (k: string, mods: { altKey?: boolean; shiftKey?: boolean } = {}) => Object.assign(new dom.window.Event("keydown", { bubbles: true, cancelable: true }), { key: k, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods });
const key = async (k: string) => { await act(async () => { window.dispatchEvent(keyEvent(k)); }); };
const noop = () => {};
const dock = (over: Partial<React.ComponentProps<typeof FlashDock>> = {}) => (
	<FlashDock chatId="c1" pending={{ toolCallId: ID, item: ITEM }} revealed={null} onNext={noop} onAsk={noop} onEnd={noop} {...over} />
);
const details = (over: Partial<FlashResultDetails> = {}, answer: Partial<FlashAnswer> = {}): FlashResultDetails => ({
	item: ITEM, answer: { ...ANSWER, ...answer }, picks: [2], dontKnow: false, conf: 70, secs: 8, ...over,
});

test("recall item shows no options until recall fails", async () => {
	const calls = setup({ recall: { recall: "wrong", why: "no" } });
	const recallItem = { ...ITEM, recall: true };
	const { host, done } = await mount(dock({ pending: { toolCallId: ID, item: recallItem } }));
	try {
		assert.equal(host.querySelector('[data-testid="flash-option-1"]'), null);
		const input = host.querySelector<HTMLInputElement>('[data-testid="flash-recall-input"]')!;
		input.value = "a heap";
		await act(async () => { input.dispatchEvent(keyEvent("Enter")); });
		assert.equal(calls[0]!.action, "recall");
		assert.ok(host.querySelector('[data-testid="flash-option-1"]'));
		assert.match(host.textContent!, /a heap/);
	} finally { await done(); }
});

test("fallback resets confidence to 50 and the answer carries the recall step", async () => {
	const calls = setup({ recall: { recall: "partial", why: "close" }, answer: { answer: ANSWER } });
	const { host, done } = await mount(dock({ pending: { toolCallId: ID, item: { ...ITEM, recall: true } } }));
	try {
		const input = host.querySelector<HTMLInputElement>('[data-testid="flash-recall-input"]')!;
		input.value = "windows";
		await key("ArrowRight");
		await key("ArrowRight");
		assert.equal(host.querySelector('[data-testid="confidence-value"]')!.textContent, "90%");
		await act(async () => { input.dispatchEvent(keyEvent("Enter")); });
		assert.equal(host.querySelector('[data-testid="confidence-value"]')!.textContent, "50%");
		await key("2");
		await key("Enter");
		const a = calls.find((c) => c.action === "answer")!;
		assert.deepEqual([a.picks, a.said, a.recall, a.recallWhy, a.confRecall, a.conf], [[2], "windows", "partial", "close", 90, 50]);
	} finally { await done(); }
});

test("digit keys select and Enter submits with confidence", async () => {
	const calls = setup({ answer: { answer: ANSWER } });
	const { host, done } = await mount(dock());
	try {
		await key("2");
		assert.equal(host.querySelector('[data-testid="flash-option-2"]')!.getAttribute("aria-checked"), "true");
		await key("ArrowRight");
		await key("Enter");
		const a = calls[0]!;
		assert.deepEqual([a.action, a.picks, a.dontKnow, a.conf, a.toolCallId], ["answer", [2], false, 70, ID]);
	} finally { await done(); }
});

test("0 is don't know", async () => {
	const calls = setup({ answer: { answer: ANSWER } });
	const { done } = await mount(dock());
	try {
		await key("0");
		await key("Enter");
		const a = calls[0]!;
		assert.deepEqual([a.picks, a.dontKnow], [[], true]);
	} finally { await done(); }
});

test("multi toggles", async () => {
	const calls = setup({ answer: { answer: ANSWER } });
	const { host, done } = await mount(dock({ pending: { toolCallId: ID, item: { ...ITEM, multi: true } } }));
	try {
		await key("1"); await key("3"); await key("1");
		assert.equal(host.querySelector('[data-testid="flash-option-1"]')!.getAttribute("aria-checked"), "false");
		await key("Enter");
		assert.deepEqual(calls[0]!.picks, [3]);
	} finally { await done(); }
});

test("reveal shows key, why, rebuttal and title, and hides e when fade and correct", async () => {
	setup();
	const miss = await mount(dock({ pending: null, revealed: { toolCallId: ID, details: details({}, { correct: false, rebuttal: "Heap ignores order.", fade: true }) } }));
	try {
		for (const t of ["Two pointers", "Window shrinks", "Heap ignores order.", "Sliding window"]) assert.match(miss.host.textContent!, new RegExp(t));
		assert.match(miss.host.textContent!, /explain/);
	} finally { await miss.done(); }
	const hit = await mount(dock({ pending: null, revealed: { toolCallId: ID, details: details({}, { fade: true }) } }));
	try {
		assert.doesNotMatch(hit.host.textContent!, /explain/);
		assert.doesNotMatch(hit.host.textContent!, /similar/);
	} finally { await hit.done(); }
});

test("s only on a miss", async () => {
	setup();
	const asks: string[] = [];
	const hit = await mount(dock({ pending: null, onAsk: (a) => asks.push(a), revealed: { toolCallId: ID, details: details() } }));
	try { await key("s"); await key("e"); assert.deepEqual(asks, ["explain"]); } finally { await hit.done(); }
	const asks2: string[] = [];
	const miss = await mount(dock({ pending: null, onAsk: (a) => asks2.push(a), revealed: { toolCallId: ID, details: details({}, { correct: false }) } }));
	try { await key("s"); assert.deepEqual(asks2, ["similar"]); } finally { await miss.done(); }
});

test("c asks for the code on a hit, a faded hit and a miss", async () => {
	setup();
	for (const ans of [{}, { fade: true }, { correct: false }]) {
		const asks: string[] = [];
		const h = await mount(dock({ pending: null, onAsk: (a) => asks.push(a), revealed: { toolCallId: ID, details: details({}, ans) } }));
		try {
			assert.match(h.host.textContent!, /code/);
			await key("c");
			assert.deepEqual(asks, ["code"]);
		} finally { await h.done(); }
	}
});

test("b opens the note field", async () => {
	const calls = setup({ flag: { ok: true } });
	const { host, done } = await mount(dock({ pending: null, revealed: { toolCallId: ID, details: details() } }));
	try {
		assert.equal(host.querySelector('[data-testid="flash-note-input"]'), null);
		await key("b");
		assert.ok(host.querySelector('[data-testid="flash-note-input"]'));
		assert.equal(calls.length, 0);
	} finally { await done(); }
});

// Real focus: the event's target is the focused element, not the window.
const keyOn = async (el: Element, k: string, mods: { altKey?: boolean; shiftKey?: boolean } = {}) => { await act(async () => { el.dispatchEvent(keyEvent(k, mods)); }); };

test("recall box: several lines, Alt+arrows set confidence, plain arrows move the caret, Enter submits", async () => {
	const calls = setup({ recall: { recall: "wrong" } });
	const { host, done } = await mount(dock({ pending: { toolCallId: ID, item: { ...ITEM, recall: true } } }));
	try {
		const input = host.querySelector<HTMLTextAreaElement>('[data-testid="flash-recall-input"]')!;
		assert.equal(input.tagName, "TEXTAREA");
		assert.equal(input.hasAttribute("maxlength"), false);
		await keyOn(input, "ArrowLeft");
		assert.equal(host.querySelector('[data-testid="confidence-value"]')!.textContent, "50%");
		await keyOn(input, "ArrowRight", { altKey: true });
		await keyOn(input, "ArrowLeft", { altKey: true });
		await keyOn(input, "ArrowLeft", { altKey: true });
		assert.equal(host.querySelector('[data-testid="confidence-value"]')!.textContent, "30%");
		await keyOn(input, "Enter", { shiftKey: true });
		assert.equal(calls.length, 0);
		const long = `first line\nsecond line ${"x".repeat(2000)}`;
		input.value = long;
		await keyOn(input, "Enter");
		assert.equal(calls[0]!.action, "recall");
		assert.equal(calls[0]!.said, long);
	} finally { await done(); }
});

test("a focused range keeps the dock's digits, arrows and Enter", async () => {
	const calls = setup({ answer: { answer: ANSWER } });
	const { host, done } = await mount(dock());
	try {
		// A range outside React's root stands in for the slider's focus: React's own keydown polyfill throws under linkedom.
		const range = document.createElement("input");
		range.setAttribute("type", "range");
		document.body.append(range);
		await keyOn(range, "2");
		assert.equal(host.querySelector('[data-testid="flash-option-2"]')!.getAttribute("aria-checked"), "true");
		await keyOn(range, "ArrowRight");
		assert.equal(host.querySelector('[data-testid="confidence-value"]')!.textContent, "70%");
		await keyOn(range, "Enter");
		assert.deepEqual([calls[0]!.picks, calls[0]!.conf], [[2], 70]);
		range.remove();
	} finally { await done(); }
});

test("a second Enter while the answer is in flight sends one request", async () => {
	const calls = setup({ answer: { answer: ANSWER } });
	const { done } = await mount(dock());
	try {
		await key("1");
		await act(async () => { window.dispatchEvent(keyEvent("Enter")); window.dispatchEvent(keyEvent("Enter")); });
		assert.equal(calls.filter((c) => c.action === "answer").length, 1);
	} finally { await done(); }
});

test("q and Esc end a pending card, Esc also from the recall input, and a button does too", async () => {
	setup();
	let ended = 0;
	const { host, done } = await mount(dock({ onEnd: () => { ended++; } }));
	try {
		await key("q");
		await key("Escape");
		assert.equal(ended, 2);
		await act(async () => { host.querySelector<HTMLElement>('[data-testid="flash-end"]')!.dispatchEvent(new dom.window.Event("click", { bubbles: true })); });
		assert.equal(ended, 3);
	} finally { await done(); }
	const typing = await mount(dock({ pending: { toolCallId: ID, item: { ...ITEM, recall: true } }, onEnd: () => { ended++; } }));
	try {
		const input = typing.host.querySelector<HTMLInputElement>('[data-testid="flash-recall-input"]')!;
		await keyOn(input, "q");
		assert.equal(ended, 3);
		await keyOn(input, "Escape");
		assert.equal(ended, 4);
	} finally { await typing.done(); }
});

test("a stale answer asks for the next card", async () => {
	setup({ answer: { stale: true } });
	let next = 0;
	const { done } = await mount(dock({ onNext: () => { next++; } }));
	try {
		await key("1");
		await key("Enter");
		assert.equal(next, 1);
	} finally { await done(); }
});

test("a stale recall asks for the next card", async () => {
	setup({ recall: { stale: true } });
	let next = 0;
	const { host, done } = await mount(dock({ pending: { toolCallId: ID, item: { ...ITEM, recall: true } }, onNext: () => { next++; } }));
	try {
		const input = host.querySelector<HTMLInputElement>('[data-testid="flash-recall-input"]')!;
		input.value = "x";
		await keyOn(input, "Enter");
		assert.equal(next, 1);
	} finally { await done(); }
});

test("a judge outage says the choice step counts as a choice-only review", async () => {
	setup({ recall: { recall: "ungraded", fallback: true }, answer: { answer: ANSWER } });
	const { host, done } = await mount(dock({ pending: { toolCallId: ID, item: { ...ITEM, recall: true } } }));
	try {
		const input = host.querySelector<HTMLInputElement>('[data-testid="flash-recall-input"]')!;
		input.value = "x";
		await keyOn(input, "Enter");
		const notice = host.querySelector('[data-testid="flash-judge-out"]');
		assert.ok(notice, "notice shown");
		assert.match(notice!.textContent ?? "", /judge out/i);
		assert.match(notice!.textContent ?? "", /choice-only/i);
	} finally { await done(); }
	setup({ recall: { recall: "wrong", why: "reversed" }, answer: { answer: ANSWER } });
	const m = await mount(dock({ pending: { toolCallId: ID, item: { ...ITEM, recall: true } } }));
	try {
		const input = m.host.querySelector<HTMLInputElement>('[data-testid="flash-recall-input"]')!;
		input.value = "x";
		await keyOn(input, "Enter");
		assert.equal(m.host.querySelector('[data-testid="flash-judge-out"]'), null, "no notice on a real verdict");
	} finally { await m.done(); }
});

test("a keyword fallback verdict records that the judge was unavailable", async () => {
	const calls = setup({ recall: { recall: "right", fallback: true }, answer: { answer: ANSWER } });
	const { host, done } = await mount(dock({ pending: { toolCallId: ID, item: { ...ITEM, recall: true } } }));
	try {
		const input = host.querySelector<HTMLInputElement>('[data-testid="flash-recall-input"]')!;
		input.value = "x";
		await keyOn(input, "Enter");
		assert.equal(calls.find((c) => c.action === "answer")!.recallWhy, "judge unavailable");
	} finally { await done(); }
	const calls2 = setup({ recall: { recall: "ungraded", fallback: true }, answer: { answer: ANSWER } });
	const m = await mount(dock({ pending: { toolCallId: ID, item: { ...ITEM, recall: true } } }));
	try {
		const input = m.host.querySelector<HTMLInputElement>('[data-testid="flash-recall-input"]')!;
		input.value = "x";
		await keyOn(input, "Enter");
		await key("2");
		await key("Enter");
		assert.equal(calls2.find((c) => c.action === "answer")!.recallWhy, "judge unavailable");
	} finally { await m.done(); }
});
