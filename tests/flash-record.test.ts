import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ChatInputError, inputAppends, parseChatInput } from "../src/core/input-events.ts";
import { estimateMessageTokens, serializeForSummary } from "../src/core/compaction.ts";
import {
	activeProblemOf,
	flashDeckOpen,
	flashRunStats,
	needsContinuation,
	newCardContextMarker,
	newFlashEndMarker,
	newFlashPose,
	newFlashResult,
	nativeInputCause,
	pendingFlashOf,
	questionCallsOf,
	reconstructRequestCause,
	revealedFlashOf,
	toLlmMessages,
	newMessageId,
	type FlashItem,
	type FlashResultDetails,
	type LhMessage,
} from "../src/core/index.ts";

const item = (token = "tok1"): FlashItem => ({
	token,
	gist: "two-sum hash map",
	phrasing: "What does the map store?",
	kind: "pattern",
	recall: false,
	multi: false,
	options: [{ n: 1, text: "value to index" }, { n: 2, text: "index to value" }],
	minutes: 1,
});
const details = (it_ = item()): FlashResultDetails => ({
	item: it_,
	answer: { correct: true, recalled: null, key: ["SECRETKEY"], why: "complement lookup", rebuttal: null, title: "t", rating: 3, recall: null, fade: false },
	picks: [1],
	dontKnow: false,
	conf: 4,
	secs: 12,
});
const user = (text: string): LhMessage => ({ id: newMessageId(), role: "user", content: [{ type: "text", text }], timestamp: Date.now() });
const callIdOf = (pose: ReturnType<typeof newFlashPose>) => (pose.content[0] as { id: string }).id;

describe("flash record", () => {
	it("a pending pose is found again after a reload", () => {
		const pose = newFlashPose(item());
		const reloaded = JSON.parse(JSON.stringify([user("go"), pose])) as LhMessage[];
		const pending = pendingFlashOf(reloaded);
		assert.equal(pending?.toolCallId, callIdOf(pose));
		assert.match(pending!.toolCallId, /^call_flash_[0-9a-f]{8}$/);
		assert.equal(pending!.item.token, "tok1");
	});

	it("a record ending in a flash result owes no continuation", () => {
		const pose = newFlashPose(item());
		assert.equal(needsContinuation([user("go"), pose, newFlashResult(callIdOf(pose), details())]), false);
	});

	it("a record ending in flash-end owes no continuation", () => {
		const pose = newFlashPose(item());
		assert.equal(needsContinuation([user("go"), pose, newFlashResult(callIdOf(pose), details()), newFlashEndMarker(1, 1)]), false);
	});

	it("the model never sees the deck", () => {
		const pose = newFlashPose(item());
		const pending = newFlashPose(item("tok2"));
		const msgs = [user("hi"), pose, newFlashResult(callIdOf(pose), details()), newFlashEndMarker(1, 1), newCardContextMarker("problems", details(), "explain"), pending];
		const out = toLlmMessages(msgs);
		assert.equal(out.length, 2);
		assert.equal(out[0]!.role, "user");
		assert.equal(out[1]!.role, "user");
		const wire = JSON.stringify(out);
		assert.ok(!wire.includes('"flash"'));
		assert.ok(!wire.includes("call_flash_"));
		assert.ok(wire.includes("SECRETKEY"));
		assert.ok(!wire.includes("INTERRUPTED") && !out.some((m) => m.role === "toolResult"));
	});

	it("flash messages do not touch the question and problem gates", () => {
		const probId = "call_prob1";
		const problem: LhMessage = {
			id: newMessageId(), role: "assistant", timestamp: 1, api: "faux", provider: "synthetic", model: "m",
			usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
			stopReason: "toolUse",
			content: [{ type: "toolCall", id: probId, name: "problem", arguments: {} }],
		} as LhMessage;
		const ack: LhMessage = { id: newMessageId(), role: "toolResult", toolCallId: probId, toolName: "problem", content: [{ type: "text", text: "Problem posed" }], details: null, isError: false, timestamp: 2 } as LhMessage;
		const ask: LhMessage = {
			id: newMessageId(), role: "assistant", timestamp: 3, api: "faux", provider: "synthetic", model: "m",
			usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
			stopReason: "toolUse",
			content: [{ type: "toolCall", id: "call_ask1", name: "ask_user_question", arguments: { question: "why?" } }],
		} as LhMessage;
		const base = [user("go"), problem, ack, ask];
		const before = { q: questionCallsOf(base), p: activeProblemOf(base) };
		assert.equal(before.p?.toolCallId, probId);
		assert.equal(before.q.length, 1);
		assert.equal(before.q[0]!.toolCallId, "call_ask1");
		const withFlash = [...base, newFlashPose(item())];
		assert.deepEqual(questionCallsOf(withFlash), before.q);
		assert.deepEqual(activeProblemOf(withFlash), before.p);
	});

	it("flash-context counts as learner input and the pose keeps the inherited cause", () => {
		const ctx = newCardContextMarker("problems", details(), "similar");
		assert.equal(nativeInputCause(ctx as never, []), "learner");
		assert.equal(nativeInputCause(newFlashEndMarker(1, 1) as never, []), "neutral");
		const pose = newFlashPose(item());
		assert.equal(reconstructRequestCause([user("go"), pose, newFlashResult(callIdOf(pose), details()), ctx]), "foreground");
		// without the allow-list the pose would reset the window to ambiguous
		assert.equal(reconstructRequestCause([user("go"), pose]), "foreground");
	});

	it("flashDeckOpen and flashRunStats", () => {
		const a = newFlashPose(item("a"));
		const b = newFlashPose(item("b"));
		const closed = [user("go"), a, newFlashResult(callIdOf(a), details(item("a"))), b, newFlashResult(callIdOf(b), details(item("b"))), newFlashEndMarker(2, 1)];
		assert.equal(flashDeckOpen(closed), false);
		const c = newFlashPose(item("c"));
		assert.equal(flashDeckOpen([...closed, c]), false);
		const open = [...closed, c, newFlashResult(callIdOf(c), details(item("c")))];
		assert.equal(flashDeckOpen(open), true);
		const stats = flashRunStats(open);
		assert.equal(stats.items, 1);
		assert.equal(stats.minutes, 1);
	});

	it("revealedFlashOf ignores an ended result", () => {
		const pose = newFlashPose(item());
		const id = callIdOf(pose);
		assert.equal(revealedFlashOf([user("go"), pose, newFlashResult(id, details())])?.toolCallId, id);
		assert.equal(revealedFlashOf([user("go"), pose, newFlashResult(id, { ...details(), ended: true })]), null);
		assert.equal(revealedFlashOf([user("go"), pose]), null);
	});

	it("the compaction summary and estimate skip the deck", () => {
		const pose = newFlashPose(item());
		const deck = [{ ...user("hi"), content: "hi" } as LhMessage, pose, newFlashResult(callIdOf(pose), details()), newFlashEndMarker(1, 1)];
		const text = serializeForSummary(deck);
		assert.ok(!text.includes("flash") && !text.includes("SECRETKEY"));
		assert.ok(text.includes("hi"));
		assert.equal(estimateMessageTokens(pose), 0);
		assert.equal(estimateMessageTokens(deck[2]!), 0);
	});
});

describe("flash-context input", () => {
	const answered = (d = details()) => {
		const pose = newFlashPose(item());
		return { id: callIdOf(pose), messages: [user("go"), pose, newFlashResult(callIdOf(pose), d)] as LhMessage[] };
	};

	it("parses and appends one marker", () => {
		const { id, messages } = answered();
		const input = parseChatInput({ type: "flash-context", toolCallId: id, ask: "explain" });
		assert.deepEqual(input, { type: "card-context", deck: "problems", toolCallId: id, ask: "explain" });
		const out = inputAppends({ messages, kind: "practice" }, input);
		assert.equal(out.length, 1);
		assert.equal(nativeInputCause(out[0]!, messages), "learner");
		assert.ok(toLlmMessages(out).some((m) => JSON.stringify(m).includes("SECRETKEY")));
	});

	it("refuses an unknown or ended card", () => {
		const { id, messages } = answered();
		const input = parseChatInput({ type: "flash-context", toolCallId: "nope", ask: "similar" });
		assert.throws(() => inputAppends({ messages }, input), ChatInputError);
		const ended = answered({ ...details(), ended: true } as FlashResultDetails);
		assert.throws(
			() => inputAppends({ messages: ended.messages }, { type: "card-context", deck: "problems", toolCallId: ended.id, ask: "similar" }),
			ChatInputError,
		);
		const noAnswer = answered({ ...details(), answer: undefined });
		assert.throws(
			() => inputAppends({ messages: noAnswer.messages }, { type: "card-context", deck: "problems", toolCallId: noAnswer.id, ask: "explain" }),
			ChatInputError,
		);
		assert.ok(id);
	});

	it("a code ask carries the problem id and his crate source", () => {
		const it_ = item("lc.car-fleet:recognize:0:0000abcd");
		const withCode = { ...details(it_), code: { crate: "stack/car_fleet", source: "pub fn car_fleet() {}", truncated: false } };
		const input = parseChatInput({ type: "flash-context", toolCallId: "x", ask: "code" });
		assert.deepEqual(input, { type: "card-context", deck: "problems", toolCallId: "x", ask: "code" });
		const text = newCardContextMarker("problems", withCode, "code").content as string;
		assert.match(text, /^Problem: lc\.car-fleet$/m);
		assert.match(text, /His crate stack\/car_fleet, src\/lib\.rs/);
		assert.ok(text.includes("pub fn car_fleet() {}"));
		assert.match(text, /He asks to see the code for this card\./);
		const none = newCardContextMarker("problems", details(it_), "code").content as string;
		assert.match(none, /No crate source was found/);
	});

	it("refuses a bad ask", () => {
		assert.throws(() => parseChatInput({ type: "flash-context", toolCallId: "x", ask: "nope" }), ChatInputError);
		assert.throws(() => parseChatInput({ type: "flash-context", ask: "explain" }), ChatInputError);
	});
});
