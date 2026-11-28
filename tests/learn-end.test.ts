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
