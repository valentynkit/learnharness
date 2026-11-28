// A Learn session ends when its topic closes (spec 2026-11-28 coherent UX §5.6, phase 5 plan Task 2).
import assert from "node:assert/strict";
import { test } from "node:test";
import { learnTopicClosed } from "../src/core/learn-end.ts";
import type { LhMessage } from "../src/core/native-messages.ts";

const msg = (id: string, text: string, stopReason?: string) =>
	({ id, role: "assistant", content: [{ type: "text", text }], ...(stopReason ? { stopReason } : {}), timestamp: 1 }) as unknown as LhMessage;
const block = "Done.\n\n```learn\n~/PersonalOS/learning/bin/learn teach done algo.prefix-key-meaning\n```";

test("the complete message that closes the topic", () => {
	assert.deepEqual(learnTopicClosed([msg("a", "hi", "stop"), msg("b", block, "stop")]), { messageId: "b" });
});
test("a streaming message or no close line: nothing", () => {
	assert.equal(learnTopicClosed([msg("b", block)]), null);
	assert.equal(learnTopicClosed([msg("a", "learn teach add algo.x", "stop")]), null);
	assert.equal(learnTopicClosed([]), null);
});

// Phase 5 review fixes.
import { projectView } from "../src/core/view.ts";
import { learnEndViewId } from "../src/core/learn-end.ts";

test("a live partial (stopReason pending) is not complete", () => {
	assert.equal(learnTopicClosed([msg("b", block, "pending")]), null);
	assert.equal(learnTopicClosed([msg("b", block, "error")]), null);
	assert.equal(learnTopicClosed([msg("b", block, "aborted")]), null);
});

test("the end line anchors to the rendered message that holds the closing one", () => {
	const user = { id: "u1", role: "user", content: [{ type: "text", text: "teach algo.x: X" }], timestamp: 1 } as unknown as LhMessage;
	const call = { id: "a1", role: "assistant", content: [{ type: "toolCall", id: "t1", name: "read", arguments: {} }], stopReason: "toolUse", timestamp: 2 } as unknown as LhMessage;
	const res = { id: "r1", role: "toolResult", toolCallId: "t1", toolName: "read", content: [{ type: "text", text: "ok" }], isError: false, timestamp: 3 } as unknown as LhMessage;
	const close = msg("a2", block, "stop");
	const native = [user, call, res, close];
	const view = projectView(native);
	const id = learnEndViewId(view, native);
	assert.ok(id, "found");
	assert.ok(view.some((v) => v.id === id), "it is a rendered id");
	assert.notEqual(id, "a2", "the turn's group keeps its first message's id");
});
