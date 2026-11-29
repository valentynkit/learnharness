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

test("reveal shows key, why, rebuttal and title; e shows on a faded right card too (spec learning 2026-11-29 §5.4)", async () => {
	setup();
	const miss = await mount(dock({ pending: null, revealed: { toolCallId: ID, details: details({}, { correct: false, rebuttal: "Heap ignores order.", fade: true }) } }));
	try {
		for (const t of ["Two pointers", "Window shrinks", "Heap ignores order.", "Sliding window"]) assert.match(miss.host.textContent!, new RegExp(t));
		assert.match(miss.host.textContent!, /explain/);
	} finally { await miss.done(); }
	const hit = await mount(dock({ pending: null, revealed: { toolCallId: ID, details: details({}, { fade: true }) } }));
	try {
		assert.match(hit.host.textContent!, /explain/);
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

test("q stops a pending card and a button does too; Esc never ends the deck", async () => {
	setup();
	let ended = 0;
	const { host, done } = await mount(dock({ onEnd: () => { ended++; } }));
	try {
		await key("q");
		assert.equal(ended, 1);
		await key("Escape");
		assert.equal(ended, 1);
		await act(async () => { host.querySelector<HTMLElement>('[data-testid="flash-end"]')!.dispatchEvent(new dom.window.Event("click", { bubbles: true })); });
		assert.equal(ended, 2);
		assert.match(host.querySelector('[data-testid="flash-end"]')!.textContent!, /stop/);
	} finally { await done(); }
	const typing = await mount(dock({ pending: { toolCallId: ID, item: { ...ITEM, recall: true } }, onEnd: () => { ended++; } }));
	try {
		const input = typing.host.querySelector<HTMLInputElement>('[data-testid="flash-recall-input"]')!;
		await keyOn(input, "q");
		assert.equal(ended, 2);
		input.value = "half an answer";
		await keyOn(input, "Escape");
		assert.equal(ended, 2);
		assert.equal(input.value, "half an answer");
	} finally { await typing.done(); }
});

test("answer time runs from the pose timestamp, so a reload does not shorten it", async () => {
	const calls = setup({ answer: { answer: ANSWER } });
	const { done } = await mount(dock({ pending: { toolCallId: ID, item: ITEM, posedAt: Date.now() - 90_000 } }));
	try {
		await key("1");
		await key("Enter");
		const secs = calls[0]!.secs as number;
		assert.ok(secs >= 90 && secs <= 92, `secs ${secs}`);
	} finally { await done(); }
});

test("the typed answer survives a remount and is dropped once submitted", async () => {
	const store = new Map<string, string>();
	Object.assign(globalThis, { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } } });
	const calls = setup({ recall: { recall: "wrong" } });
	const recallItem = { ...ITEM, recall: true };
	const first = await mount(dock({ pending: { toolCallId: ID, item: recallItem } }));
	const input = first.host.querySelector<HTMLTextAreaElement>('[data-testid="flash-recall-input"]')!;
	input.value = "two pointers and a set";
	await first.done();
	const second = await mount(dock({ pending: { toolCallId: ID, item: recallItem } }));
	try {
		const again = second.host.querySelector<HTMLTextAreaElement>('[data-testid="flash-recall-input"]')!;
		assert.equal(again.value || again.textContent, "two pointers and a set");
		await act(async () => { again.dispatchEvent(keyEvent("Enter")); });
		assert.equal(calls[0]!.said, "two pointers and a set");
	} finally { await second.done(); }
	assert.equal([...store.keys()].some((k) => k.includes(ID)), false, "draft cleared after submit");
	Reflect.deleteProperty(globalThis, "localStorage");
});

test("the answer response's today block goes to onToday", async () => {
	const t = { date: "2026-11-27" };
	setup({ answer: { answer: ANSWER, today: t } });
	const seen: unknown[] = [];
	const { done } = await mount(dock({ onToday: (b: unknown) => seen.push(b) }));
	try {
		await key("1");
		await key("Enter");
		assert.deepEqual(seen, [t]);
	} finally { await done(); }
});

const crossed = {
	date: "2026-11-27",
	problems: { plan: 15, target: 15, pace: 50, done: 15, recalled: 11, helped: 3, missed: 1, confident_errors: 0, flagged: 0, left: 20, minutes_left: 0, secs: 610, state: "plan_done" },
	concepts: { plan: 4, target: 4, pace: 260, done: 0, recalled: 0, helped: 0, missed: 0, confident_errors: 0, flagged: 0, left: 8, minutes_left: 18, secs: 0, state: "in_plan" },
	practice: { logged: 0, solved: 0, helped: 0, gave_up: 0 },
	next_problem: null,
	remember: null,
};

test("hand-off: Enter starts the next deck, k asks for more problems, q stops; the card keys stay", async () => {
	setup();
	const log: string[] = [];
	const props = { pending: null, review: true, today: crossed as never, conceptsEnabled: true, revealed: { toolCallId: ID, details: details({}, { correct: false }) }, onNext: () => log.push("next"), onEnd: () => log.push("end"), onHandoff: () => log.push("handoff"), onAsk: (a: string) => log.push(a) };
	const { host, done } = await mount(dock(props));
	try {
		assert.ok(host.querySelector('[data-testid="review-handoff"]'));
		await key("Enter"); await key("k"); await key("q"); await key("e");
		assert.deepEqual(log, ["handoff", "next", "end", "explain"]);
	} finally { await done(); }
});

test("past the plan or in it, Enter is next and k only counts past the plan", async () => {
	setup();
	const log: string[] = [];
	const inPlan = { ...crossed, problems: { ...crossed.problems, state: "in_plan", done: 10 } };
	const { host, done } = await mount(dock({ pending: null, review: true, today: inPlan as never, revealed: { toolCallId: ID, details: details() }, onNext: () => log.push("next"), onHandoff: () => log.push("handoff") }));
	try {
		assert.equal(host.querySelector('[data-testid="review-handoff"]'), null);
		await key("k");
		assert.deepEqual(log, []);
		await key("Enter");
		assert.deepEqual(log, ["next"]);
	} finally { await done(); }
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

test("a grader outage says the choice step counts as a choice-only review", async () => {
	setup({ recall: { recall: "ungraded", fallback: true }, answer: { answer: ANSWER } });
	const { host, done } = await mount(dock({ pending: { toolCallId: ID, item: { ...ITEM, recall: true } } }));
	try {
		const input = host.querySelector<HTMLInputElement>('[data-testid="flash-recall-input"]')!;
		input.value = "x";
		await keyOn(input, "Enter");
		const notice = host.querySelector('[data-testid="flash-judge-out"]');
		assert.ok(notice, "notice shown");
		assert.match(notice!.textContent ?? "", /grader unavailable/i);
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

test("a keyword fallback verdict records that the grader was unavailable", async () => {
	const calls = setup({ recall: { recall: "right", fallback: true }, answer: { answer: ANSWER } });
	const { host, done } = await mount(dock({ pending: { toolCallId: ID, item: { ...ITEM, recall: true } } }));
	try {
		const input = host.querySelector<HTMLInputElement>('[data-testid="flash-recall-input"]')!;
		input.value = "x";
		await keyOn(input, "Enter");
		assert.equal(calls.find((c) => c.action === "answer")!.recallWhy, "grader unavailable");
	} finally { await done(); }
	const calls2 = setup({ recall: { recall: "ungraded", fallback: true }, answer: { answer: ANSWER } });
	const m = await mount(dock({ pending: { toolCallId: ID, item: { ...ITEM, recall: true } } }));
	try {
		const input = m.host.querySelector<HTMLInputElement>('[data-testid="flash-recall-input"]')!;
		input.value = "x";
		await keyOn(input, "Enter");
		await key("2");
		await key("Enter");
		assert.equal(calls2.find((c) => c.action === "answer")!.recallWhy, "grader unavailable");
	} finally { await m.done(); }
});

test("the reveal footer says when the next card is coming (spec 2026-11-28 coherent UX §5.4)", async () => {
	setup();
	const loading = await mount(dock({ pending: null, loadingNext: true, revealed: { toolCallId: ID, details: details() } }));
	try { assert.match(loading.host.textContent!, /Loading next…/); } finally { await loading.done(); }
});

const sw = (log: string[]) => ({ pending: null, review: true, conceptsEnabled: true, revealed: { toolCallId: ID, details: details() }, onNext: () => log.push("next"), onHandoff: () => log.push("handoff"), onSwitch: () => log.push("switch"), onEnd: () => log.push("end") });
const inPlanToday = { ...crossed, problems: { ...crossed.problems, state: "in_plan", done: 10 } };

test("d switches to the concept deck when it has cards left; the chip names it and is clickable", async () => {
	setup();
	const log: string[] = [];
	const { host, done } = await mount(dock({ ...sw(log), today: inPlanToday as never }));
	try {
		assert.match(host.querySelector('[data-testid="flash-footer"]')!.textContent!, /d concept cards · 8 left/);
		await key("d");
		await act(async () => { host.querySelector<HTMLElement>('[data-testid="flash-switch"]')!.dispatchEvent(new dom.window.Event("click", { bubbles: true })); });
		assert.deepEqual(log, ["switch", "switch"]);
	} finally { await done(); }
});

test("d is hidden and inert when the other deck has nothing left, is paused, or concepts are off", async () => {
	for (const [concepts, enabled] of [[{ left: 0, state: "done" }, true], [{ state: "paused" }, true], [{}, false]] as const) {
		setup();
		const log: string[] = [];
		const today = { ...inPlanToday, concepts: { ...inPlanToday.concepts, ...concepts } };
		const { host, done } = await mount(dock({ ...sw(log), today: today as never, conceptsEnabled: enabled }));
		try {
			assert.equal(host.querySelector('[data-testid="flash-switch"]'), null);
			await key("d");
			assert.deepEqual(log, []);
		} finally { await done(); }
	}
});

test("d is ignored while typing and while a card awaits its answer", async () => {
	setup();
	const log: string[] = [];
	const { host, done } = await mount(dock({ ...sw(log), today: inPlanToday as never }));
	try {
		const input = document.createElement("input");
		host.append(input);
		await act(async () => { input.dispatchEvent(keyEvent("d")); });
		assert.deepEqual(log, []);
	} finally { await done(); }
	const pend = await mount(dock({ ...sw(log), pending: { toolCallId: ID, item: ITEM }, revealed: null, today: inPlanToday as never }));
	try {
		await key("d");
		assert.deepEqual(log, []);
	} finally { await pend.done(); }
});

test("Enter past the problem plan with concepts in plan goes to concepts; k stays more problems", async () => {
	setup();
	const log: string[] = [];
	const past = { ...crossed, problems: { ...crossed.problems, done: 17 } };
	const { host, done } = await mount(dock({ ...sw(log), today: past as never }));
	try {
		assert.equal(host.querySelector('[data-testid="review-handoff"]'), null);
		await key("Enter"); await key("k");
		assert.deepEqual(log, ["switch", "next"]);
	} finally { await done(); }
});

// Phase 4: the problem-card dock on the foundation (spec 2026-11-28 coherent UX §5.4).
test("recall step: Problem card eyebrow, Show options, reading text, no No idea", async () => {
	setup();
	const { host, done } = await mount(dock({ pending: { toolCallId: ID, item: { ...ITEM, recall: true } } }));
	try {
		const t = host.textContent!;
		assert.match(t, /Problem card/);
		assert.match(t, /Show options/);
		assert.doesNotMatch(t, /No idea/);
		assert.match(host.innerHTML, /--lh-prose-size/);
		assert.doesNotMatch(host.innerHTML, /text-destructive|font-prose text-sm/);
	} finally { await done(); }
});

test("options step reads Don't know; the grader outage is an info notice", async () => {
	setup({ recall: { recall: "ungraded", fallback: true } });
	const { host, done } = await mount(dock({ pending: { toolCallId: ID, item: { ...ITEM, recall: true } } }));
	try {
		const input = host.querySelector<HTMLInputElement>('[data-testid="flash-recall-input"]')!;
		input.value = "x";
		await keyOn(input, "Enter");
		assert.match(host.textContent!, /Don't know/);
		assert.equal(host.querySelector('[data-testid="flash-judge-out"] [data-testid="notice"]')?.getAttribute("data-level"), "info");
		assert.doesNotMatch(host.textContent!, /You said/);
	} finally { await done(); }
});

test("Esc leaves the recall box and Enter brings focus back without checking", async () => {
	const calls = setup();
	const { host, done } = await mount(dock({ pending: { toolCallId: ID, item: { ...ITEM, recall: true } } }));
	try {
		const input = host.querySelector<HTMLTextAreaElement>('[data-testid="flash-recall-input"]')!;
		// linkedom tracks no focus: spy on the calls instead.
		let focused = 0;
		input.focus = () => { focused++; };
		await key("Enter");
		assert.equal(focused, 1, "Enter outside the box refocuses it");
		assert.equal(calls.length, 0, "and checks nothing");
	} finally { await done(); }
});

test("the reveal footer is the shared key row", async () => {
	setup();
	const { host, done } = await mount(dock({ pending: null, revealed: { toolCallId: ID, details: details() } }));
	try {
		const footer = host.querySelector('[data-testid="flash-footer"]')!;
		assert.ok(footer.querySelector('[data-testid="footer-keys"]'));
		assert.match(footer.textContent!, /next/);
		assert.match(footer.textContent!, /code/);
	} finally { await done(); }
});

test("Enter on a focused button keeps its native action; the refocus is only for a blank target (review fix)", async () => {
	setup();
	const { host, done } = await mount(dock({ pending: { toolCallId: ID, item: { ...ITEM, recall: true } } }));
	try {
		const input = host.querySelector<HTMLTextAreaElement>('[data-testid="flash-recall-input"]')!;
		let focused = 0;
		input.focus = () => { focused++; };
		const button = host.querySelector<HTMLButtonElement>('[data-testid="flash-no-idea"]')!;
		const ev = keyEvent("Enter");
		await act(async () => { button.dispatchEvent(ev); });
		assert.equal(focused, 0);
		assert.equal(ev.defaultPrevented, false);
	} finally { await done(); }
});

// Phase 6 review fixes: Review keys on any layout, and not behind a layer.
const layoutKey = async (k: string, code: string) => { await act(async () => { window.dispatchEvent(Object.assign(keyEvent(k), { code })); }); };
test("q on a Ukrainian layout (й on KeyQ) stops the deck from the reveal", async () => {
	setup();
	let ends = 0;
	const { done } = await mount(dock({ pending: null, onEnd: () => ends++, revealed: { toolCallId: ID, details: details() } }));
	try {
		await layoutKey("й", "KeyQ");
		assert.equal(ends, 1);
	} finally { await done(); }
});
test("with a dialog open, Enter and q leave the reveal alone", async () => {
	setup();
	let nexts = 0;
	let ends = 0;
	const layer = document.createElement("div");
	layer.setAttribute("role", "dialog");
	document.body.append(layer);
	const { done } = await mount(dock({ pending: null, onNext: () => nexts++, onEnd: () => ends++, revealed: { toolCallId: ID, details: details() } }));
	try {
		await key("Enter");
		await key("q");
		assert.deepEqual([nexts, ends], [0, 0]);
	} finally { await done(); layer.remove(); }
});
