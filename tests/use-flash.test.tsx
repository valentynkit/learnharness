import React, { act } from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { useFlash } from "../components/use-flash.ts";
import { ReviewProgress } from "../components/review-progress.tsx";
import { FlashCardLine, FlashPoseRow, isFlashOnly } from "../components/flash-card-line.tsx";
import { newFlashPose, newFlashResult, type FlashItem } from "../src/core/flash.ts";
import type { LhMessage } from "../src/core/native-messages.ts";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, { window: dom.window, document: dom.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });

const ITEM: FlashItem = { token: "t1", gist: "Sliding window", phrasing: "p", kind: "k", recall: false, multi: false, options: [{ n: 1, text: "a" }, { n: 2, text: "b" }], minutes: 3 };
const ANSWER = { correct: false, recalled: null, key: ["a"], why: "w", rebuttal: "r", title: "T", rating: 1, recall: null, fade: false };
const pose = newFlashPose(ITEM) as unknown as LhMessage;
const callId = ((pose as unknown as { content: { id: string }[] }).content[0]!).id;
const result = (over: { conf?: number; correct?: boolean } = {}) =>
	newFlashResult(callId, { item: ITEM, answer: { ...ANSWER, correct: over.correct ?? false }, picks: [2], dontKnow: false, conf: over.conf ?? 100, secs: 3 }) as unknown as LhMessage;

type Flash = ReturnType<typeof useFlash>;
const TODAY = JSON.parse(readFileSync(path.join(import.meta.dirname, "fixtures", "learn", "today.json"), "utf-8"));

function harness(opts: { practice?: boolean; messages: LhMessage[]; busy?: boolean; review?: boolean; chatDate?: string; autoStart?: boolean }) {
	const sent: unknown[] = [];
	const posts: Record<string, unknown>[] = [];
	let status = 200;
	let okBody: unknown = {};
	let gate: Promise<void> | null = null;
	let sendResult: unknown = undefined;
	const todayFetches: string[] = [];
	const fetched: string[] = [];
	let todayBody: { status: number; json: unknown } = { status: 200, json: TODAY };
	(globalThis as Record<string, unknown>).fetch = async (u: string, init: { body: string }) => {
		if (String(u).startsWith("/api/today")) {
			todayFetches.push(String(u));
			return new Response(JSON.stringify(todayBody.json), { status: todayBody.status });
		}
		posts.push(JSON.parse(init.body));
		fetched.push(String(u));
		if (gate) await gate;
		return new Response(JSON.stringify(status === 200 ? okBody : { error: "finish or dismiss the problem first" }), { status });
	};
	let api!: Flash;
	const Probe = (p: { messages: LhMessage[]; busy?: boolean }) => {
		api = useFlash({ chatId: "c1", practice: opts.practice ?? true, nativeMessages: p.messages, send: (i) => { sent.push(i); return sendResult; }, busy: p.busy, review: opts.review, autoStart: opts.autoStart });
		return (
			<>
				<p data-testid="notice">{api.notice}</p>
				{opts.review && <ReviewProgress today={api.today} error={api.todayError} chatDate={opts.chatDate} conceptsEnabled compact={false} />}
			</>
		);
	};
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	return {
		sent, posts, fetched, host, todayFetches, setToday: (status: number, json: unknown) => { todayBody = { status, json }; }, setStatus: (s: number) => { status = s; },
		setOkBody: (b: unknown) => { okBody = b; },
		holdFetch: () => { let open!: () => void; gate = new Promise<void>((r) => { open = r; }); return () => { gate = null; open(); }; },
		setSendResult: (r: unknown) => { sendResult = r; },
		get api() { return api; },
		render: async (messages: LhMessage[], busy = opts.busy) => act(async () => root.render(<Probe messages={messages} busy={busy} />)),
		done: async () => { await act(async () => root.unmount()); host.remove(); },
	};
}

test("intercept: `flash` posts next in practice, other text and non-practice chats are left alone", async () => {
	const h = harness({ messages: [] });
	await h.render([]);
	try {
		assert.equal(h.api.intercept("hello"), false);
		await act(async () => { assert.equal(h.api.intercept("  Flash "), true); });
		assert.deepEqual(h.posts, [{ chatId: "c1", action: "next" }]);
	} finally { await h.done(); }
	const other = harness({ practice: false, messages: [] });
	await other.render([]);
	try {
		assert.equal(other.api.intercept("flash"), false);
		assert.equal(other.posts.length, 0);
	} finally { await other.done(); }
});

test("a 409 from next shows the route's error as the notice", async () => {
	const h = harness({ messages: [] });
	h.setStatus(409);
	await h.render([]);
	try {
		await act(async () => { h.api.intercept("flash"); });
		assert.equal(h.host.querySelector('[data-testid="notice"]')!.textContent, "finish or dismiss the problem first");
	} finally { await h.done(); }
});

test("a confident miss answered in this mount is probed once", async () => {
	const h = harness({ messages: [pose] });
	await h.render([pose]);
	try {
		await h.render([pose, result()]);
		await h.render([pose, result()]);
		assert.deepEqual(h.sent, [{ type: "card-context", deck: "problems", toolCallId: callId, ask: "confident-error" }]);
	} finally { await h.done(); }
});

test("no probe for a card already revealed on mount, a hit, or lower confidence", async () => {
	const mounted = harness({ messages: [pose, result()] });
	await mounted.render([pose, result()]);
	const hit = harness({ messages: [pose] });
	await hit.render([pose]);
	const low = harness({ messages: [pose] });
	await low.render([pose]);
	try {
		await hit.render([pose, result({ correct: true })]);
		await low.render([pose, result({ conf: 70 })]);
		assert.deepEqual([mounted.sent, hit.sent, low.sent], [[], [], []]);
	} finally { await mounted.done(); await hit.done(); await low.done(); }
});

test("the probe fires at the confident-error line, 80, not only at 100 (phase 6 plan Task 2)", async () => {
	const at = harness({ messages: [pose] });
	await at.render([pose]);
	const below = harness({ messages: [pose] });
	await below.render([pose]);
	try {
		await at.render([pose, result({ conf: 80 })]);
		await below.render([pose, result({ conf: 79 })]);
		assert.equal(at.sent.length, 1);
		assert.deepEqual(below.sent, []);
	} finally { await at.done(); await below.done(); }
});

test("ask sends the context for the revealed card, and is a no-op while busy", async () => {
	const h = harness({ messages: [pose, result({ conf: 50 })] });
	await h.render([pose, result({ conf: 50 })]);
	try {
		await h.render([pose, result({ conf: 50 })], true);
		h.api.ask("explain");
		assert.deepEqual(h.sent, []);
		await h.render([pose, result({ conf: 50 })], false);
		await act(async () => { h.api.ask("explain"); });
		assert.deepEqual(h.sent, [{ type: "card-context", deck: "problems", toolCallId: callId, ask: "explain" }]);
	} finally { await h.done(); }
});

test("ask code posts the code action first, then sends the context", async () => {
	const h = harness({ messages: [pose, result({ conf: 50 })] });
	await h.render([pose, result({ conf: 50 })]);
	try {
		await act(async () => { h.api.ask("code"); });
		await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
		assert.deepEqual(h.posts, [{ chatId: "c1", action: "code", toolCallId: callId }]);
		assert.deepEqual(h.sent, [{ type: "card-context", deck: "problems", toolCallId: callId, ask: "code" }]);
	} finally { await h.done(); }
});

test("a pending flash pose renders nothing; an answered one renders only its card line", async () => {
	const part = (state: string, output?: unknown) => ({ type: "tool-flash", state, output });
	assert.equal(isFlashOnly([part("input-available")]), true);
	assert.equal(isFlashOnly([{ type: "text" }, part("input-available")]), false);
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	try {
		await act(async () => root.render(<FlashPoseRow parts={[part("input-available")]} />));
		assert.equal(host.children.length, 0);
		const details = { item: ITEM, answer: { ...ANSWER, correct: true }, picks: [1], dontKnow: false, conf: 50, secs: 2 };
		await act(async () => root.render(<FlashPoseRow parts={[part("output-available", details)]} />));
		assert.equal(host.children.length, 1);
		assert.ok(host.querySelector('[data-testid="flash-card-line"]'));
		assert.match(host.textContent!, /Sliding window/);
		await act(async () => root.render(<FlashCardLine output={{ item: ITEM, picks: [], dontKnow: false, conf: 50, secs: 0, ended: true }} />));
		assert.equal(host.children.length, 0);
	} finally { await act(async () => root.unmount()); host.remove(); }
});

test("a 409 notice clears when the record changes", async () => {
	const h = harness({ messages: [] });
	h.setStatus(409);
	await h.render([]);
	try {
		await act(async () => { h.api.intercept("flash"); });
		assert.notEqual(h.host.querySelector('[data-testid="notice"]')!.textContent, "");
		await h.render([pose]);
		assert.equal(h.host.querySelector('[data-testid="notice"]')!.textContent, "");
	} finally { await h.done(); }
});

test("`flash` with nothing due says so", async () => {
	const h = harness({ messages: [] });
	h.setOkBody({ end: null });
	await h.render([]);
	try {
		await act(async () => { h.api.intercept("flash"); });
		assert.equal(h.host.querySelector('[data-testid="notice"]')!.textContent, "Review: nothing due");
	} finally { await h.done(); }
});

test("the confident-error probe waits for an action in flight", async () => {
	const h = harness({ messages: [pose] });
	await h.render([pose]);
	try {
		const release = h.holdFetch();
		await act(async () => { void h.api.next(); });
		await h.render([pose, result()]);
		assert.deepEqual(h.sent, []);
		release();
		await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
		assert.deepEqual(h.sent, [{ type: "card-context", deck: "problems", toolCallId: callId, ask: "confident-error" }]);
	} finally { await h.done(); }
});

test("a refused confident-error probe is retried once", async () => {
	const h = harness({ messages: [pose] });
	h.setSendResult(false);
	await h.render([pose]);
	try {
		await h.render([pose, result()]);
		await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
		await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
		assert.equal(h.sent.length, 2);
	} finally { await h.done(); }
});

test("the end line is two lines, singular for one item", async () => {
	const { FlashEndLine } = await import("../components/flash-card-line.tsx");
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	try {
		await act(async () => root.render(<FlashEndLine data={{ items: 1, minutes: 2 }} />));
		// Through the shared end marker (spec 2026-11-28 coherent UX §5.6).
		const first = () => host.querySelector("[data-testid='flash-end-line'] [data-testid='end-marker'] > *")!.textContent;
		assert.equal(first(), "Problem cards done · 1 item, 2 min");
		await act(async () => root.render(<FlashEndLine data={{ items: 3, minutes: 1 }} />));
		assert.equal(first(), "Problem cards done · 3 items, 1 min");
	} finally { await act(async () => root.unmount()); host.remove(); }
});

test("a Review chat loads today on mount and again when the record moves; the line stays through an explain turn", async () => {
	const h = harness({ messages: [pose], review: true, chatDate: "2026-11-27" });
	await h.render([pose]);
	try {
		await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
		assert.equal(h.todayFetches.length, 1);
		assert.match(h.host.textContent!, /Problem cards.*10 of 15 in today(&#x27;|')s set · ~5 min left/);
		const marker = { id: "m1", role: "custom", customType: "flash-context", content: "x", display: false, details: { ask: "explain" }, timestamp: 1 } as unknown as LhMessage;
		await h.render([pose, result({ conf: 50 }), marker]);
		await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
		assert.equal(h.api.revealed, null);
		assert.match(h.host.textContent!, /Problem cards.*10 of 15/);
		assert.ok(h.todayFetches.length >= 2);
	} finally { await h.done(); }
});

test("a plain practice chat never asks for today", async () => {
	const h = harness({ messages: [pose] });
	await h.render([pose]);
	try {
		await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
		assert.deepEqual(h.todayFetches, []);
	} finally { await h.done(); }
});

test("a CLI failure shows Review unavailable with the first stderr line", async () => {
	const h = harness({ messages: [pose], review: true });
	h.setToday(503, { error: "learn: no store" });
	await h.render([pose]);
	try {
		await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
		assert.match(h.host.textContent!, /Review unavailable: learn: no store/);
	} finally { await h.done(); }
});

test("a later fetch after midnight shows new day", async () => {
	const h = harness({ messages: [pose], review: true, chatDate: "2026-11-26" });
	await h.render([pose]);
	try {
		await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
		assert.match(h.host.textContent!, /A new day\. ?Start review/);
	} finally { await h.done(); }
});

test("setToday replaces the block with the one an answer returned", async () => {
	const h = harness({ messages: [pose], review: true });
	await h.render([pose]);
	try {
		await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
		await act(async () => { h.api.setToday({ ...TODAY, problems: { ...TODAY.problems, done: 11 } }); });
		assert.match(h.host.textContent!, /11 of 15/);
	} finally { await h.done(); }
});

test("Enter while a turn runs queues next, shows it, and sends it when the turn ends", async () => {
	const marker = { id: "m1", role: "custom", customType: "flash-context", content: "x", display: false, details: { ask: "explain" }, timestamp: 1 } as unknown as LhMessage;
	const g = harness({ messages: [pose, result({ conf: 50 }), marker] });
	await g.render([pose, result({ conf: 50 }), marker], true);
	try {
		assert.equal(g.api.deckOpen, true);
		await act(async () => { g.api.requestNext(); });
		assert.equal(g.api.queued, true);
		assert.deepEqual(g.posts, []);
		await g.render([pose, result({ conf: 50 }), marker], false);
		await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
		assert.deepEqual(g.posts, [{ chatId: "c1", action: "next" }]);
		assert.equal(g.api.queued, false);
	} finally { await g.done(); }
});

test("Enter with no turn running goes straight to next", async () => {
	const marker = { id: "m1", role: "custom", customType: "flash-context", content: "x", display: false, details: { ask: "explain" }, timestamp: 1 } as unknown as LhMessage;
	const g = harness({ messages: [pose, result({ conf: 50 }), marker] });
	await g.render([pose, result({ conf: 50 }), marker], false);
	try {
		await act(async () => { g.api.requestNext(); });
		assert.deepEqual(g.posts, [{ chatId: "c1", action: "next" }]);
		assert.equal(g.api.queued, false);
	} finally { await g.done(); }
});

test("?start=1 serves the first card once, then drops the param", async () => {
	const replaced: string[] = [];
	Object.assign(dom.window, { location: { href: "http://x/chat/c1?start=1", pathname: "/chat/c1", search: "?start=1", hash: "" }, history: { replaceState: (_s: unknown, _t: string, url: string) => { replaced.push(String(url)); } } });
	const h = harness({ messages: [], autoStart: true });
	await h.render([]);
	try {
		await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
		assert.deepEqual(h.posts, [{ chatId: "c1", action: "next" }]);
		await h.render([]);
		assert.equal(h.posts.length, 1);
		assert.deepEqual(replaced, ["/chat/c1"]);
	} finally { await h.done(); }
});

test("no autoStart, no start", async () => {
	const h = harness({ messages: [] });
	await h.render([]);
	try {
		await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
		assert.deepEqual(h.posts, []);
	} finally { await h.done(); }
});

test("Enter on a revealed card during a reply waits, then sends one next (spec 2026-11-28 coherent UX §5.4)", async () => {
	const msgs = [pose, result({ conf: 50 })];
	const h = harness({ messages: msgs, busy: true });
	await h.render(msgs, true);
	try {
		await act(async () => { h.api.requestNext(); });
		assert.equal(h.posts.filter((p) => p.action === "next").length, 0, "nothing sent while the reply runs");
		await h.render(msgs, false);
		assert.equal(h.posts.filter((p) => p.action === "next").length, 1, "one next once the reply ends");
	} finally { await h.done(); }
});

test("loadingNext is true while the next card is being fetched", async () => {
	const msgs = [pose, result({ conf: 50 })];
	const h = harness({ messages: msgs });
	await h.render(msgs);
	try {
		const open = h.holdFetch();
		let pending!: Promise<void>;
		await act(async () => { pending = h.api.next(); });
		assert.equal(h.api.loadingNext, true);
		await act(async () => { open(); await pending; });
		assert.equal(h.api.loadingNext, false);
	} finally { await h.done(); }
});

test("a queued next gives up when a question or problem arrives with the reply", async () => {
	const msgs = [pose, result({ conf: 50 })];
	const question = { role: "assistant", id: "m_q", content: [{ type: "toolCall", id: "call_probe_1", name: "probe", arguments: { question: "Similar?", options: [{ label: "a", value: "a" }, { label: "b", value: "b" }], explanation: "e", correctAnswer: "a" } }], timestamp: 2 } as unknown as LhMessage;
	const h = harness({ messages: msgs, busy: true });
	await h.render(msgs, true);
	try {
		await act(async () => { h.api.requestNext(); });
		await h.render([...msgs, question], false);
		assert.equal(h.posts.filter((p) => p.action === "next").length, 0, "no next behind an unanswered question");
		assert.equal(h.api.queued, false, "the queue is dropped");
	} finally { await h.done(); }
});

test("switchDeck serves a concept card from a problem card", async () => {
	const h = harness({ messages: [pose, result({ conf: 50 })], review: true });
	await h.render([pose, result({ conf: 50 })]);
	try {
		await act(async () => { h.api.switchDeck(); });
		assert.equal(h.posts.length, 1);
		assert.equal(h.posts[0]!.action, "next");
		assert.equal(h.fetched.at(-1), "/api/concepts");
	} finally { await h.done(); }
});

test("Enter-switch while a turn runs waits, then serves a concept card when the turn ends", async () => {
	const marker = { id: "m1", role: "custom", customType: "flash-context", content: "x", display: false, details: { ask: "explain" }, timestamp: 1 } as unknown as LhMessage;
	const msgs = [pose, result({ conf: 50 }), marker];
	const g = harness({ messages: msgs, review: true });
	await g.render(msgs, true);
	try {
		await act(async () => { g.api.requestSwitch(); });
		assert.equal(g.api.queued, true);
		assert.deepEqual(g.posts, []);
		await g.render(msgs, false);
		await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
		assert.equal(g.posts.length, 1);
		assert.equal((g.posts as Record<string, unknown>[])[0]!.action, "next");
		assert.equal(g.fetched.at(-1), "/api/concepts");
		assert.equal(g.api.queued, false);
	} finally { await g.done(); }
});

// Phase 6 plan Task 6.
test("a queued next behind a revealed concept card is sent when the reply ends", async () => {
	const { newConceptPose, newConceptResult } = await import("../src/core/concept.ts");
	const cpose = { id: "algo.alpha", cue: "near", mode: "recall", probe: "Why?", hintAvailable: false } as never;
	const cp = newConceptPose("call_concept_q1", cpose) as unknown as LhMessage;
	const cr = newConceptResult("call_concept_q1", { pose: cpose, answer: "x", conf: 50, secs: 9, hints: 0, failures: 0, graded: { outcome: "solved", rating: 3, feedback: "Right: x.", miss: null, target: "t", key: "k", title: "T" } } as never) as unknown as LhMessage;
	const msgs = [cp, cr];
	const g = harness({ messages: msgs, review: true });
	await g.render(msgs, true);
	try {
		await act(async () => { g.api.requestNext(); });
		assert.equal(g.api.queued, true);
		await g.render(msgs, false);
		await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
		assert.ok(g.api.concepts.revealed, "the concept card is the revealed one");
		assert.equal(g.api.queued, false, "the queue drained");
		assert.equal(g.posts.length, 1);
	} finally { await g.done(); }
});

// The way back (spec learning 2026-11-29 step out and back §5.2): one action for every Resume.
test("resumeNow: a quiz or practice resume sends Next, never while a turn runs", async () => {
	const g = harness({ messages: [] });
	await g.render([], true);
	try {
		g.api.resumeNow({ kind: "quiz", go: "send-next", label: "Next quiz item", count: "4 of 6" });
		assert.deepEqual(g.sent, []);
		await g.render([], false);
		g.api.resumeNow({ kind: "quiz", go: "send-next", label: "Next quiz item", count: "4 of 6" });
		assert.deepEqual(g.sent, [{ type: "next" }]);
	} finally { await g.done(); }
});

test("resumeNow: a problem card resume serves the next card, queued while the reply runs", async () => {
	const marker = { id: "m1", role: "custom", customType: "flash-context", content: "x", display: false, details: { ask: "explain" }, timestamp: 1 } as unknown as LhMessage;
	const msgs = [pose, result({ conf: 50 }), marker];
	const g = harness({ messages: msgs });
	await g.render(msgs, true);
	try {
		await act(async () => { g.api.resumeNow({ kind: "card", deck: "problems", go: "next", label: "Next problem card", count: null }); });
		assert.equal(g.api.queued, true);
		await g.render(msgs, false);
		await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
		assert.deepEqual(g.posts, [{ chatId: "c1", action: "next" }]);
	} finally { await g.done(); }
});

test("explainConcept sends the revealed concept card's context, one at a time, never while busy", async () => {
	const { newConceptPose, newConceptResult } = await import("../src/core/concept.ts");
	const cpose = { id: "a.one", cue: "near", mode: "recall", probe: "p", hintAvailable: false };
	const cres = newConceptResult("cc1", { pose: cpose, answer: "x", conf: 50, secs: 9, hints: 0, failures: 0, graded: { outcome: "wrong", rating: 1, feedback: "f", miss: null, key: "k", title: "T" } }) as unknown as LhMessage;
	const msgs = [newConceptPose("cc1", cpose) as unknown as LhMessage, cres];
	const h = harness({ messages: msgs, review: true });
	await h.render(msgs, true);
	try {
		h.api.explainConcept();
		assert.deepEqual(h.sent, []);
		await h.render(msgs, false);
		await act(async () => { h.api.explainConcept(); h.api.explainConcept(); });
		assert.deepEqual(h.sent, [{ type: "card-context", deck: "concepts", toolCallId: "cc1", ask: "explain" }]);
	} finally { await h.done(); }
});

test("queued next after a concept explain serves a concept card (final review Important 3)", async () => {
	const { newConceptPose, newConceptResult } = await import("../src/core/concept.ts");
	const cpose = { id: "a.one", cue: "near", mode: "recall", probe: "p", hintAvailable: false };
	const cres = newConceptResult("cc1", { pose: cpose, answer: "x", conf: 50, secs: 9, hints: 0, failures: 0, graded: { outcome: "wrong", rating: 1, feedback: "f", miss: null, key: "k", title: "T" } }) as unknown as LhMessage;
	const marker = { id: "mk", role: "custom", customType: "card-context", content: "x", display: false, details: { deck: "concepts", ask: "explain" }, timestamp: 1 } as unknown as LhMessage;
	const reply = { id: "r1", role: "assistant", content: [{ type: "text", text: "because" }], stopReason: "stop", timestamp: 2 } as unknown as LhMessage;
	const msgs = [pose, result({ conf: 50 }), newConceptPose("cc1", cpose) as unknown as LhMessage, cres, marker, reply];
	const g = harness({ messages: msgs, review: true });
	await g.render(msgs, true);
	try {
		await act(async () => { g.api.resumeNow({ kind: "card", deck: "concepts", go: "next", label: "Next concept card", count: "3 left" }); });
		assert.equal(g.api.queued, true);
		await g.render(msgs, false);
		await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
		assert.deepEqual(g.fetched, ["/api/concepts"]);
		assert.equal(g.posts[0]!.action, "next");
	} finally { await g.done(); }
});

test("resumeNow: a hand-off pressed while the reply runs is queued, then taken", async () => {
	const marker = { id: "m1", role: "custom", customType: "card-context", content: "x", display: false, details: { deck: "problems", ask: "explain" }, timestamp: 1 } as unknown as LhMessage;
	const msgs = [pose, result({ conf: 50 }), marker];
	const g = harness({ messages: msgs, review: true });
	await g.render(msgs, true);
	try {
		await act(async () => { g.api.resumeNow({ kind: "handoff", deck: "problems", go: "handoff", label: "Finish review", count: null }); });
		assert.equal(g.api.queued, true);
		assert.deepEqual(g.posts, []);
		await g.render(msgs, false);
		await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
		assert.deepEqual(g.posts, [{ chatId: "c1", action: "end" }]);
	} finally { await g.done(); }
});
