// Where "back" goes after he steps out of a deck or quiz (spec learning 2026-11-29 step out and back §5.2).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { resumeHint, resumeOf } from "../src/core/resume.ts";
import { newFlashPose, newFlashResult, type FlashItem } from "../src/core/flash.ts";
import { newConceptPose, newConceptResult, type ConceptResultDetails } from "../src/core/concept.ts";
import type { DeckBlock, TodayBlock } from "../src/core/contracts/review.ts";
import type { LhMessage } from "../src/core/native-messages.ts";

const TODAY = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "learn", "today.json"), "utf-8")) as TodayBlock;
const today = (problems: Partial<DeckBlock> = {}, concepts: Partial<DeckBlock> = {}): TodayBlock => ({
	...TODAY,
	problems: { ...TODAY.problems, ...problems },
	concepts: { ...TODAY.concepts, ...concepts },
});

const ITEM: FlashItem = { token: "t1", gist: "g", phrasing: "p", kind: "k", recall: false, multi: false, options: [{ n: 1, text: "a" }], minutes: 3 };
const flashCard = (): LhMessage[] => {
	const pose = newFlashPose(ITEM) as unknown as LhMessage;
	const id = (pose as unknown as { content: { id: string }[] }).content[0]!.id;
	const answer = { correct: true, recalled: null, key: ["a"], why: "w", rebuttal: "", title: "T", rating: 3, recall: null, fade: false };
	return [pose, newFlashResult(id, { item: ITEM, answer, picks: [1], dontKnow: false, conf: 70, secs: 3 }) as unknown as LhMessage];
};
const conceptCard = (id = "cc1"): LhMessage[] => {
	const details: ConceptResultDetails = {
		pose: { id: "algo.x", cue: "c", mode: "m", probe: "why?", hintAvailable: false },
		answer: "because",
		conf: 70,
		secs: 60,
		hints: 0,
		failures: 0,
		graded: { outcome: "solved", rating: 3, feedback: "f", miss: null, key: "k", title: "X" },
	};
	return [newConceptPose(id, details.pose), newConceptResult(id, details)];
};
let n = 0;
const marker = (): LhMessage => ({ id: `mk${n++}`, role: "custom", customType: "flash-context", content: "x", display: false, details: { ask: "explain" }, timestamp: 1 }) as unknown as LhMessage;
const reply = (): LhMessage => ({ id: `r${n++}`, role: "assistant", content: [{ type: "text", text: "because" }], stopReason: "stop", timestamp: 2 }) as unknown as LhMessage;
const call = (id: string, name: string, args: Record<string, unknown>): LhMessage =>
	({ id: `c${n++}`, role: "assistant", content: [{ type: "toolCall", id, name, arguments: args }], stopReason: "toolUse", timestamp: 3 }) as unknown as LhMessage;
const toolResult = (id: string, name: string, details: unknown): LhMessage =>
	({ id: `t${n++}`, role: "toolResult", toolCallId: id, toolName: name, content: [{ type: "text", text: "ok" }], details, isError: false, timestamp: 4 }) as unknown as LhMessage;

const base = { review: true, conceptsEnabled: true, cardOnScreen: false, practiceNextReady: false };

describe("resumeOf", () => {
	it("problem deck, stepped out: next problem card with the plan's cards left", () => {
		const r = resumeOf({ ...base, messages: [...flashCard(), marker(), reply()], today: today() });
		assert.deepEqual(r, { kind: "card", deck: "problems", go: "next", label: "Next problem card", count: "5 left" });
	});

	it("concept deck last: next concept card, counted from the concepts block", () => {
		const r = resumeOf({ ...base, messages: [...flashCard(), ...conceptCard(), marker(), reply()], today: today({}, { done: 1 }) });
		assert.deepEqual(r, { kind: "card", deck: "concepts", go: "next", label: "Next concept card", count: "3 left" });
	});

	it("past the plan, more taken with k: the count reads extra", () => {
		const r = resumeOf({ ...base, messages: [...flashCard(), reply()], today: today({ done: 16, state: "plan_done" }, { state: "done", done: 4, plan: 4, left: 0 }) });
		assert.equal(r?.kind, "card");
		assert.equal(r?.count, "extra");
	});

	it("no count when the deck is paused or has nothing left", () => {
		const paused = resumeOf({ ...base, messages: [...flashCard(), ...conceptCard(), reply()], today: today({}, { state: "paused", plan: 0, done: 2, left: 5 }) });
		assert.equal(paused?.label, "Next concept card");
		assert.equal(paused?.count, null);
		const empty = resumeOf({ ...base, messages: [...flashCard(), reply()], today: today({ done: 16, state: "done", left: 0 }, { state: "done", done: 4, plan: 4, left: 0 }) });
		assert.equal(empty?.count, null);
	});

	it("problems plan reached with concepts offered: Start concept cards", () => {
		const r = resumeOf({ ...base, messages: [...flashCard(), reply()], today: today({ done: 15, state: "plan_done" }) });
		assert.deepEqual(r, { kind: "handoff", deck: "problems", go: "handoff", label: "Start concept cards", count: null });
	});

	it("problems past plan while concepts are still in theirs: Enter switches, as on the reveal", () => {
		const r = resumeOf({ ...base, messages: [...flashCard(), reply()], today: today({ done: 17, state: "plan_done" }) });
		assert.deepEqual(r, { kind: "handoff", deck: "problems", go: "switch", label: "Start concept cards", count: null });
	});

	it("problems plan reached, nothing offered: Finish review", () => {
		const r = resumeOf({ ...base, messages: [...flashCard(), reply()], today: today({ done: 15, state: "plan_done" }, { state: "done", done: 4 }) });
		assert.deepEqual(r, { kind: "handoff", deck: "problems", go: "handoff", label: "Finish review", count: null });
	});

	it("concepts plan reached: Finish review", () => {
		const r = resumeOf({ ...base, messages: [...conceptCard(), reply()], today: today({}, { done: 4, state: "plan_done" }) });
		assert.deepEqual(r, { kind: "handoff", deck: "concepts", go: "end", label: "Finish review", count: null });
	});

	it("flash typed in a Practice chat: no count", () => {
		const r = resumeOf({ ...base, review: false, messages: [...flashCard(), reply()], today: null });
		assert.deepEqual(r, { kind: "card", deck: "problems", go: "next", label: "Next problem card", count: null });
	});

	it("a quiz run with item 3 of 6 graded: next quiz item, 4 of 6", () => {
		const msgs = [call("q3", "probe", { question: "q", options: [], explanation: "e", correctAnswer: "a", run: { item: 3, of: 6 } }), toolResult("q3", "probe", { kind: "quiz", answers: [], dontKnow: false, correct: true }), reply()];
		const r = resumeOf({ ...base, review: false, messages: msgs, today: null, practiceNextReady: true });
		assert.deepEqual(r, { kind: "quiz", go: "send-next", label: "Next quiz item", count: "4 of 6" });
	});

	it("a finished quiz run falls through to practice", () => {
		const msgs = [call("q6", "probe", { question: "q", options: [], explanation: "e", correctAnswer: "a", run: { item: 6, of: 6 } }), toolResult("q6", "probe", { kind: "quiz", answers: [], dontKnow: false, correct: true })];
		const r = resumeOf({ ...base, review: false, messages: msgs, today: null, practiceNextReady: true });
		assert.equal(r?.kind, "practice");
	});

	it("practice only: Next problem", () => {
		const r = resumeOf({ ...base, review: false, messages: [reply()], today: null, practiceNextReady: true });
		assert.deepEqual(r, { kind: "practice", go: "send-next", label: "Next problem", count: null });
	});

	it("nothing to resume: a pending question, a card on screen, or nothing open", () => {
		const pending = [...flashCard(), call("p1", "probe", { question: "q", options: [{ label: "a" }, { label: "b" }], explanation: "e", correctAnswer: "a" })];
		assert.equal(resumeOf({ ...base, messages: pending, today: today() }), null);
		assert.equal(resumeOf({ ...base, messages: flashCard(), today: today(), cardOnScreen: true }), null);
		assert.equal(resumeOf({ ...base, review: false, messages: [reply()], today: null }), null);
	});

	it("resume returns after a posed probe is answered (he asked for a practice item mid step-out)", () => {
		const posed = [...flashCard(), marker(), call("p2", "probe", { question: "q", options: [{ label: "a" }, { label: "b" }], explanation: "e", correctAnswer: "a" })];
		assert.equal(resumeOf({ ...base, messages: posed, today: today() }), null);
		const answered = [...posed, toolResult("p2", "probe", { kind: "quiz", answers: [], dontKnow: false, correct: true })];
		assert.equal(resumeOf({ ...base, messages: answered, today: today() })?.label, "Next problem card");
	});

	it("an active written problem blocks the way back", () => {
		const msgs = [...flashCard(), call("w1", "problem", { statement: "s", mode: "recall", modelSolution: "m" }), toolResult("w1", "problem", null)];
		assert.equal(resumeOf({ ...base, messages: msgs, today: today(), practiceNextReady: true }), null);
	});
});

describe("resumeHint", () => {
	it("names the deck, the count and the key", () => {
		assert.equal(resumeHint({ kind: "card", deck: "concepts", go: "next", label: "Next concept card", count: "3 left" }), "Concept cards · 3 left · ↵ on empty to go back");
		assert.equal(resumeHint({ kind: "quiz", go: "send-next", label: "Next quiz item", count: "4 of 6" }), "Quiz · 4 of 6 · ↵ on empty to go back");
		assert.equal(resumeHint({ kind: "card", deck: "problems", go: "next", label: "Next problem card", count: null }), "Problem cards · ↵ on empty to go back");
		assert.equal(resumeHint({ kind: "handoff", deck: "problems", go: "handoff", label: "Start concept cards", count: null }), "Start concept cards · ↵ on empty");
		assert.equal(resumeHint({ kind: "practice", go: "send-next", label: "Next problem", count: null }), "Next problem · ↵ on empty");
	});
});
