import React, { act } from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import type { ConceptPose, ConceptResultDetails } from "../src/core/concept.ts";
import type { LhMessage } from "../src/core/native-messages.ts";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, { window: dom.window, document: dom.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(dom.document, { oninput: null });
const { createRoot } = await import("react-dom/client");
const { ConceptDock } = await import("../components/concept-dock.tsx");
const { useFlash } = await import("../components/use-flash.ts");
const { newConceptPose, newConceptResult } = await import("../src/core/concept.ts");
const { newFlashPose, newFlashResult } = await import("../src/core/flash.ts");

const TODAY = JSON.parse(readFileSync(path.join(import.meta.dirname, "fixtures", "learn", "today.json"), "utf-8"));
const ID = "call_concept_00000001";
const POSE: ConceptPose = { id: "algo.alpha", cue: "near", mode: "recall", probe: "Which wall moves, and what does that buy?", hintAvailable: true };

type Call = { url: string; body: Record<string, unknown> };
function setup(responses: Record<string, unknown> = {}) {
	const calls: Call[] = [];
	(globalThis as Record<string, unknown>).fetch = async (u: string, init?: { body?: string }) => {
		if (String(u).startsWith("/api/today")) return new Response(JSON.stringify(responses.today ?? TODAY), { status: 200 });
		const body = JSON.parse(init!.body!) as Record<string, unknown>;
		calls.push({ url: String(u), body });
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
const keyEvent = (k: string, mods: { altKey?: boolean; code?: string } = {}) =>
	Object.assign(new dom.window.Event("keydown", { bubbles: true, cancelable: true }), { key: k, code: "", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods });
const key = async (k: string) => { await act(async () => { window.dispatchEvent(keyEvent(k)); }); };
const noop = () => {};
const dock = (over: Partial<React.ComponentProps<typeof ConceptDock>> = {}) => (
	<ConceptDock chatId="c1" pending={{ toolCallId: ID, pose: POSE, posedAt: Date.now() - 30_000 }} revealed={null} onNext={noop} onEnd={noop} {...over} />
);
const graded = (over: Partial<ConceptResultDetails> = {}, g: Partial<NonNullable<ConceptResultDetails["graded"]>> = {}): ConceptResultDetails => ({
	pose: POSE, answer: "the smaller wall", conf: 70, secs: 30, hints: 0, failures: 0,
	graded: { outcome: "solved", rating: 3, feedback: "Right: the smaller wall caps the area.", miss: null, target: "shrink the smaller side", key: "Rule: shrink the smaller side because the wall caps the area.", title: "Two pointers", ...g },
	...over,
});

test("Alt+H in the answer box asks for the hint once and shows it", async () => {
	const calls = setup({ hint: { hint: "Think about what limits the area." } });
	const { host, done } = await mount(dock());
	try {
		const box = host.querySelector<HTMLTextAreaElement>('[data-testid="concept-answer"]')!;
		await act(async () => { box.dispatchEvent(keyEvent("¬", { altKey: true, code: "KeyH" })); });
		await act(async () => { box.dispatchEvent(keyEvent("¬", { altKey: true, code: "KeyH" })); });
		assert.deepEqual(calls.map((c) => c.body.action), ["hint"]);
		assert.match(host.querySelector('[data-testid="concept-hint-text"]')!.textContent!, /limits the area/);
		assert.equal(host.querySelector('[data-testid="concept-hint"]'), null);
	} finally { await done(); }
});

test("Enter submits the answer with confidence and seconds from the pose time", async () => {
	const calls = setup({ answer: {} });
	const { host, done } = await mount(dock());
	try {
		const box = host.querySelector<HTMLTextAreaElement>('[data-testid="concept-answer"]')!;
		box.value = "the smaller wall";
		await act(async () => { box.dispatchEvent(keyEvent("Enter")); });
		const a = calls[0]!;
		assert.equal(a.url, "/api/concepts");
		assert.deepEqual([a.body.action, a.body.answer, a.body.conf, a.body.toolCallId], ["answer", "the smaller wall", 50, ID]);
		assert.ok((a.body.secs as number) >= 30 && (a.body.secs as number) < 40);
	} finally { await done(); }
});

test("Don't know surrenders without an answer (spec 2026-11-28 coherent UX §4.3)", async () => {
	const calls = setup();
	const { host, done } = await mount(dock());
	try {
		await act(async () => { host.querySelector<HTMLButtonElement>('[data-testid="concept-no-idea"]')!.dispatchEvent(new dom.window.Event("click", { bubbles: true })); });
		assert.equal(calls[0]!.body.action, "surrender");
		assert.equal(calls[0]!.body.answer, undefined);
	} finally { await done(); }
});

test("reveal shows the target line, feedback and rating; a wrong answer at 80+ is a confident error", async () => {
	setup();
	const ok = await mount(dock({ pending: null, revealed: { toolCallId: ID, details: graded() } }));
	try {
		const t = ok.host.textContent!;
		// The grader's line is On your answer (spec 2026-11-28 coherent UX §4.3, phase 4 ruling 2).
		for (const part of ["Asked about", "shrink the smaller side", "On your answer", "Right: the smaller wall", "Good", "Whole idea"]) assert.match(t, new RegExp(part));
		assert.doesNotMatch(t, /confident error/);
	} finally { await ok.done(); }
	const miss = await mount(dock({ pending: null, revealed: { toolCallId: ID, details: graded({ conf: 90 }, { outcome: "wrong", rating: 1 }) } }));
	try { assert.match(miss.host.textContent!, /Again.*confident error · you were 90% sure/); } finally { await miss.done(); }
});

test("n opens the note on a right concept card", async () => {
	setup();
	const ok = await mount(dock({ pending: null, revealed: { toolCallId: ID, details: { ...graded(), note: "Held: x. Gap: y. Next time: z." } } }));
	try {
		assert.match(ok.host.textContent!, /n note/);
		assert.doesNotMatch(ok.host.textContent!, /Gap: y/);
		await key("n");
		assert.match(ok.host.textContent!, /Gap: y/);
	} finally { await ok.done(); }
});

test("a failed grade shows grader unavailable and r retries once", async () => {
	const calls = setup({ retry: { graded: true } });
	const ungraded: ConceptResultDetails = { pose: POSE, answer: "x", conf: 50, secs: 9, hints: 0, failures: 1 };
	const { host, done } = await mount(dock({ pending: null, revealed: { toolCallId: ID, details: ungraded } }));
	try {
		// A warn notice with its next action (spec §5.5, §5.7).
		const notice = host.querySelector('[data-testid="concept-grader-out"] [data-testid="notice"]')!;
		assert.equal(notice.getAttribute("data-level"), "warn");
		assert.match(notice.textContent!, /Grader unavailable/);
		assert.match(notice.textContent!, /Retry/);
		assert.match(host.textContent!, /r retry/);
		await key("r");
		assert.deepEqual([calls[0]!.body.action, calls[0]!.body.toolCallId], ["retry", ID]);
	} finally { await done(); }
	const second = await mount(dock({ pending: null, revealed: { toolCallId: ID, details: { ...ungraded, failures: 2 } } }));
	try {
		assert.doesNotMatch(second.host.textContent!, /r retry/);
		assert.equal(second.host.querySelector('[data-testid="concept-grader-out"] [data-testid="notice"]')!.getAttribute("data-level"), "info");
	} finally { await second.done(); }
});

test("the end-of-plan line offers finish and more concepts; k asks for the next card", async () => {
	setup();
	let nexts = 0;
	let handoffs = 0;
	const today = { ...TODAY, concepts: { ...TODAY.concepts, state: "plan_done", plan: 4, done: 4, recalled: 3, helped: 1, missed: 0, left: 3, secs: 600 } };
	const { host, done } = await mount(dock({ pending: null, review: true, today, onNext: () => nexts++, onHandoff: () => handoffs++, revealed: { toolCallId: ID, details: graded() } }));
	try {
		assert.match(host.querySelector('[data-testid="concepts-handoff"]')!.textContent!, /Concept cards 4 done in 10 min/);
		// The shared footer keys (spec 2026-11-28 coherent UX §4.6).
		const keys = host.querySelector('[data-testid="concepts-handoff"] [data-testid="footer-keys"]')!.textContent!;
		assert.equal(keys, "Enter finishk more concept cardsq stop");
		await key("k");
		await key("Enter");
		assert.deepEqual([nexts, handoffs], [1, 1]);
	} finally { await done(); }
});

// ─── Hand-off from Problems and Start ─────────────────────────────────────────

const ITEM = { token: "t1", gist: "Sliding window", phrasing: "p", kind: "k", recall: false, multi: false, options: [{ n: 1, text: "a" }], minutes: 3 };
const flashPose = newFlashPose(ITEM) as unknown as LhMessage;
const flashId = ((flashPose as unknown as { content: { id: string }[] }).content[0]!).id;
const flashDone = newFlashResult(flashId, { item: ITEM, answer: { correct: true, recalled: null, key: ["a"], why: "w", rebuttal: null, title: "T", rating: 3, recall: null, fade: false }, picks: [1], dontKnow: false, conf: 70, secs: 3 }) as unknown as LhMessage;
const planDone = { ...TODAY, problems: { ...TODAY.problems, state: "plan_done", done: 15, plan: 15 } };

function harness(messages: LhMessage[], opts: { autoStart?: boolean } = {}) {
	let api!: ReturnType<typeof useFlash>;
	const Probe = () => {
		api = useFlash({ chatId: "c1", practice: true, nativeMessages: messages, send: () => undefined, review: true, autoStart: opts.autoStart, conceptsEnabled: true });
		return null;
	};
	return { Probe, get api() { return api; } };
}

test("Enter at the Problems hand-off starts Concepts", async () => {
	const calls = setup({ today: planDone });
	const h = harness([flashPose, flashDone]);
	const { done } = await mount(<h.Probe />);
	try {
		await act(async () => { h.api.handoff(); });
		assert.deepEqual(calls.map((c) => [c.url, c.body.action]), [["/api/concepts", "next"]]);
	} finally { await done(); }
});

test("Start serves Concepts when Problems is past its plan, and grades saved answers first", async () => {
	const saved = newConceptResult(ID, { pose: POSE, answer: "x", conf: 50, secs: 9, hints: 0, failures: 1 }) as unknown as LhMessage;
	const calls = setup({ today: planDone });
	const h = harness([saved], { autoStart: true });
	const { done } = await mount(<h.Probe />);
	try {
		await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
		assert.deepEqual(calls.map((c) => [c.url, c.body.action]), [["/api/concepts", "retry"], ["/api/concepts", "next"]]);
	} finally { await done(); }
});

test("Start serves Problems while it is in its plan", async () => {
	const calls = setup({ today: TODAY });
	const h = harness([], { autoStart: true });
	const { done } = await mount(<h.Probe />);
	try {
		await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
		assert.deepEqual(calls.map((c) => [c.url, c.body.action]), [["/api/flash", "next"]]);
	} finally { await done(); }
});

test("the pose never carries the key, target or hint to the browser", () => {
	const m = newConceptPose(ID, POSE);
	assert.deepEqual(Object.keys((m.content[0] as { arguments: object }).arguments).sort(), ["cue", "hintAvailable", "id", "mode", "probe"]);
});

// ─── Stored items (v2) ────────────────────────────────────────────────────────

const V2: ConceptPose = {
	id: "algo.alpha", cue: "near", mode: "recall", probe: "What does this return?", hintAvailable: false,
	iid: "algo.alpha.i1", format: "predict", setup: "Given nums = [1, 2]", code: "def f(x):\n    return x[0]", lang: "python", give: ["the value", "why"],
};
const clickEl = async (el: Element) => { await act(async () => { el.dispatchEvent(new dom.window.Event("click", { bubbles: true })); }); };

test("dock renders code block and give line", async () => {
	setup();
	const { host, done } = await mount(dock({ pending: { toolCallId: ID, pose: V2, posedAt: Date.now() } }));
	try {
		const t = host.textContent!;
		assert.match(t, /Given nums = \[1, 2\]/);
		assert.match(t, /def f\(x\):/);
		assert.match(t, /What does this return\?/);
		assert.match(t, /Give: the value · why/);
	} finally { await done(); }
});

test("pick shows options and keys", async () => {
	const calls = setup({ answer: {} });
	const pose: ConceptPose = { ...V2, format: "pick", options: ["alpha", "beta", "gamma"], give: undefined, code: undefined };
	const { host, done } = await mount(dock({ pending: { toolCallId: ID, pose, posedAt: Date.now() } }));
	try {
		const opts = [...host.querySelectorAll('[data-testid="concept-option"]')];
		assert.equal(opts.length, 3);
		assert.equal(host.querySelector('[data-testid="concept-answer"]'), null);
		await key("2");
		assert.deepEqual([calls[0]!.body.action, calls[0]!.body.answer], ["answer", "beta"]);
	} finally { await done(); }
});

test("an open item with options offers them on request", async () => {
	const calls = setup({ options: { options: ["x", "y"] }, answer: {} });
	const pose: ConceptPose = { ...V2, hasOptions: true };
	const { host, done } = await mount(dock({ pending: { toolCallId: ID, pose, posedAt: Date.now() } }));
	try {
		assert.equal(host.querySelectorAll('[data-testid="concept-option"]').length, 0);
		await clickEl(host.querySelector('[data-testid="concept-show-options"]')!);
		assert.equal(calls[0]!.body.action, "options");
		assert.equal(host.querySelectorAll('[data-testid="concept-option"]').length, 2);
		await key("1");
		assert.equal(calls[1]!.body.answer, "x");
	} finally { await done(); }
});

const V2G = (over: Partial<NonNullable<ConceptResultDetails["graded"]>> = {}): ConceptResultDetails => ({
	pose: V2, answer: "returns the first", conf: 70, secs: 20, hints: 0, failures: 0,
	graded: {
		outcome: "solved_with_hints", rating: 2, feedback: "", miss: null, key: "Key line", title: "Predict f",
		points: [{ point: "returns x[0]", hit: true, note: "named it" }, { point: "empty list raises", hit: false, note: "not mentioned" }],
		modelAnswer: "It returns 1 and raises on empty.", why: "Index zero is the head.", hisWords: "the first one", ...over,
	},
});

test("reveal lists points with words", async () => {
	setup();
	const { host, done } = await mount(dock({ pending: null, revealed: { toolCallId: ID, details: V2G() } }));
	try {
		const t = host.textContent!;
		assert.match(t, /Required points/);
		assert.match(t, /✓ hit.*returns x\[0\].*named it/);
		assert.match(t, /✗ missed.*empty list raises.*not mentioned/);
		assert.match(t, /It returns 1 and raises on empty\./);
		assert.doesNotMatch(t, /Index zero is the head/);
		assert.ok(t.indexOf("Required points") < t.indexOf("It returns 1"));
		await clickEl(host.querySelector('[data-fold-id="idea"]')!);
		assert.match(host.textContent!, /Key line.*Index zero is the head/);
		await clickEl(host.querySelector('[data-fold-id="words"]')!);
		assert.match(host.textContent!, /Your words.*the first one/);
		assert.doesNotMatch(host.textContent!, /His words/);
	} finally { await done(); }
});

test("reveal renders a v1 result", async () => {
	setup();
	const { host, done } = await mount(dock({ pending: null, revealed: { toolCallId: ID, details: graded() } }));
	try {
		assert.match(host.textContent!, /Asked about/);
		assert.doesNotMatch(host.textContent!, /Required points/);
	} finally { await done(); }
});

test("flag shows four reasons", async () => {
	const calls = setup({ flag: { ok: true, voided: true } });
	const { host, done } = await mount(dock({ pending: null, revealed: { toolCallId: ID, details: V2G() } }));
	try {
		await key("b");
		const chips = [...host.querySelectorAll('[data-testid="flag-reason"]')].map((c) => c.textContent!.replace(/^\d\s*/, ""));
		assert.deepEqual(chips, ["Question unclear", "Answer key wrong", "Grader misjudged me", "Fine, I missed"]);
		await key("1");
		assert.deepEqual([calls[0]!.body.action, calls[0]!.body.reason], ["flag", "unclear"]);
		assert.match(host.textContent!, /Not counted/);
	} finally { await done(); }
});

test("Alt+H works anywhere on the page, not only in the answer box", async () => {
	const calls = setup({ hint: { hint: "Think about what limits the area." } });
	const { host, done } = await mount(dock());
	try {
		await act(async () => { window.dispatchEvent(keyEvent("¬", { altKey: true, code: "KeyH" })); });
		assert.deepEqual(calls.map((c) => c.body.action), ["hint"]);
		assert.match(host.querySelector('[data-testid="concept-hint-text"]')!.textContent!, /limits the area/);
	} finally { await done(); }
});

test("the hint reads at reading size", async () => {
	setup({ hint: { hint: "Think about what limits the area." } });
	const { host, done } = await mount(dock());
	try {
		await act(async () => { window.dispatchEvent(keyEvent("¬", { altKey: true, code: "KeyH" })); });
		const cls = host.querySelector('[data-testid="concept-hint-text"]')!.getAttribute("class")!;
		// Reading size is his setting (spec 2026-11-28 coherent UX §7a.1), not a fixed text-lg.
		assert.match(cls, /--lh-prose-size/);
		assert.doesNotMatch(cls, /text-sm|italic/);
	} finally { await done(); }
});

test("o shows the options; focus moves to the first option and the no-idea button is a new element", async () => {
	const calls = setup({ options: { options: ["smaller", "taller"] } });
	const pose: ConceptPose = { ...POSE, hasOptions: true };
	const { host, done } = await mount(dock({ pending: { toolCallId: ID, pose, posedAt: Date.now() } }));
	try {
		assert.match(host.querySelector('[data-testid="concept-show-options"]')!.textContent!, /o/);
		const before = host.querySelector('[data-testid="concept-show-options"]')!;
		// linkedom keeps no activeElement, so record who gets focus().
		const focused: unknown[] = [];
		const proto = dom.window.HTMLElement.prototype as unknown as { focus?: () => void };
		const orig = proto.focus;
		proto.focus = function (this: unknown) { focused.push(this); };
		await act(async () => { window.dispatchEvent(keyEvent("o")); });
		assert.deepEqual(calls.map((c) => c.body.action), ["options"]);
		const noIdea = host.querySelector('[data-testid="concept-no-idea"]')!;
		assert.ok(noIdea !== before, "distinct buttons, so focus cannot stay on a surrender");
		proto.focus = orig;
		assert.ok(focused.at(-1) === host.querySelector('[data-testid="concept-option"]'), "first option is focused");
	} finally { await done(); }
});

test("n opens the note on a missed card too, matching the reveal", async () => {
	setup();
	const miss = await mount(dock({ pending: null, revealed: { toolCallId: ID, details: { ...graded({}, { outcome: "wrong", rating: 1, points: [{ point: "p", hit: false, note: "" }], modelAnswer: "m" }), note: "Held: x. Gap: y. Next time: z." } } }));
	try {
		assert.match(miss.host.textContent!, /n note/);
		await key("n");
		assert.match(miss.host.textContent!, /Gap: y/);
	} finally { await miss.done(); }
});

test("d switches to problem cards when they have cards left; hidden when none", async () => {
	setup();
	const log: string[] = [];
	const today = { ...TODAY, concepts: { ...TODAY.concepts, state: "in_plan", done: 2 }, problems: { ...TODAY.problems, state: "plan_done", done: 15, left: 30 } };
	const props = { pending: null, review: true, today, conceptsEnabled: true, onNext: () => log.push("next"), onSwitch: () => log.push("switch"), revealed: { toolCallId: ID, details: graded() } };
	const { host, done } = await mount(dock(props as never));
	try {
		assert.match(host.querySelector('[data-testid="concept-footer"]')!.textContent!, /d problem cards · 30 left/);
		await key("d");
		assert.deepEqual(log, ["switch"]);
	} finally { await done(); }
	const none = { ...props, today: { ...today, problems: { ...today.problems, left: 0, state: "done" } } };
	const second = await mount(dock(none as never));
	try {
		assert.doesNotMatch(second.host.textContent!, /d problem cards/);
		await key("d");
		assert.deepEqual(log, ["switch"]);
	} finally { await second.done(); }
});

// Phase 4: the concept-card dock on the foundation (spec 2026-11-28 coherent UX §5.5).
test("pending card: eyebrow with the format, reading text, Show options and Don't know, no No idea", async () => {
	setup();
	const { host, done } = await mount(dock({ pending: { toolCallId: ID, pose: { ...POSE, format: "predict", hasOptions: true }, posedAt: Date.now() } }));
	try {
		const t = host.textContent!;
		assert.match(t, /Concept card · predict/);
		assert.match(t, /Show options/);
		assert.doesNotMatch(t, /No idea/);
		assert.match(host.innerHTML, /--lh-prose-size/);
		assert.doesNotMatch(host.innerHTML, /text-lg|text-destructive/);
	} finally { await done(); }
});

test("0 outside the box is Don't know; inside the box it types", async () => {
	const calls = setup();
	const { host, done } = await mount(dock());
	try {
		const box = host.querySelector<HTMLTextAreaElement>('[data-testid="concept-answer"]')!;
		await act(async () => { box.dispatchEvent(keyEvent("0")); });
		assert.equal(calls.length, 0, "typing a 0 sends nothing");
		await key("0");
		assert.equal(calls[0]!.body.action, "surrender");
	} finally { await done(); }
});

test("while grading the slider is disabled and arrows and 0 do nothing", async () => {
	let release: () => void = () => {};
	const calls: Record<string, unknown>[] = [];
	(globalThis as Record<string, unknown>).fetch = (_u: string, init: { body: string }) => {
		calls.push(JSON.parse(init.body));
		return new Promise<Response>((r) => { release = () => r(new Response("{}", { status: 200 })); });
	};
	const { host, done } = await mount(dock());
	try {
		const box = host.querySelector<HTMLTextAreaElement>('[data-testid="concept-answer"]')!;
		box.value = "an answer";
		await act(async () => { box.dispatchEvent(keyEvent("Enter")); });
		assert.ok(host.querySelector('input[type="range"]')!.hasAttribute("disabled"));
		await key("0");
		assert.equal(calls.length, 1, "0 sends nothing while grading");
		release();
	} finally { await done(); }
});

test("an answer being graded says Grading and Enter waits; after the pause it says when it is graded (review fix)", async () => {
	setup();
	let nexts = 0;
	const grading: ConceptResultDetails = { pose: POSE, answer: "x", conf: 50, secs: 9, hints: 0, failures: 0 };
	const a = await mount(dock({ pending: null, onNext: () => nexts++, revealed: { toolCallId: ID, details: grading } }));
	try {
		assert.match(a.host.textContent!, /Grading…/);
		assert.equal(a.host.querySelector('[data-testid="notice"]'), null);
		await key("Enter");
		assert.equal(nexts, 0);
	} finally { await a.done(); }
	const b = await mount(dock({ pending: null, revealed: { toolCallId: ID, details: { ...grading, failures: 2 } } }));
	try { assert.match(b.host.textContent!, /graded at the next Start review/); } finally { await b.done(); }
});

// Phase 6 plan Task 4.
test("0 does nothing while Show options is the offered control", async () => {
	const calls = setup();
	const { host, done } = await mount(dock({ pending: { toolCallId: ID, pose: { ...POSE, hasOptions: true }, posedAt: Date.now() } }));
	try {
		assert.ok(host.querySelector('[data-testid="concept-show-options"]'));
		await key("0");
		assert.equal(calls.filter((c) => c.body.action === "surrender").length, 0);
	} finally { await done(); }
});

test("Enter on a focused Retry button retries, it does not move on", async () => {
	setup({ retry: { graded: true } });
	let nexts = 0;
	const ungraded: ConceptResultDetails = { pose: POSE, answer: "x", conf: 50, secs: 9, hints: 0, failures: 1 };
	const { host, done } = await mount(dock({ pending: null, onNext: () => nexts++, revealed: { toolCallId: ID, details: ungraded } }));
	try {
		const btn = host.querySelector('[data-testid="concept-grader-out"] [data-testid="notice"] button')!;
		await act(async () => { btn.dispatchEvent(keyEvent("Enter")); });
		assert.equal(nexts, 0);
	} finally { await done(); }
});

test("Enter on a focused fold trigger still moves on (only Retry and flag reasons keep their Enter)", async () => {
	setup();
	let nexts = 0;
	const { host, done } = await mount(dock({ pending: null, onNext: () => nexts++, revealed: { toolCallId: ID, details: graded() } }));
	try {
		const fold = host.querySelector('[data-testid="concept-reveal"] [aria-expanded]')!;
		await act(async () => { fold.dispatchEvent(keyEvent("Enter")); });
		assert.equal(nexts, 1);
	} finally { await done(); }
});

test("b on a Ukrainian layout (и on KeyB) opens the flag reasons", async () => {
	setup();
	const { host, done } = await mount(dock({ pending: null, revealed: { toolCallId: ID, details: graded() } }));
	try {
		await act(async () => { window.dispatchEvent(keyEvent("и", { code: "KeyB" })); });
		assert.ok(host.querySelector('[data-testid="flag-reasons"]'));
	} finally { await done(); }
});

// Step out and back (spec learning 2026-11-29 §5.4): e on a graded concept card.
test("e on a graded concept card steps out; the footer lists it", async () => {
	setup();
	let explained = 0;
	const { host, done } = await mount(dock({ pending: null, revealed: { toolCallId: ID, details: graded() }, onExplain: () => explained++ }));
	try {
		assert.match(host.querySelector('[data-testid="concept-footer"]')!.textContent!, /e\s*explain/);
		await key("e");
		assert.equal(explained, 1);
	} finally { await done(); }
});

test("e does nothing while the card is ungraded or the flag reasons are open", async () => {
	setup();
	let explained = 0;
	const ungraded = await mount(dock({ pending: null, revealed: { toolCallId: ID, details: graded({ graded: undefined, failures: 1 }) }, onExplain: () => explained++ }));
	try {
		assert.doesNotMatch(ungraded.host.textContent!, /explain/);
		await key("e");
	} finally { await ungraded.done(); }
	const flagging = await mount(dock({ pending: null, revealed: { toolCallId: ID, details: graded() }, onExplain: () => explained++ }));
	try {
		await key("b");
		await key("e");
	} finally { await flagging.done(); }
	assert.equal(explained, 0);
});
