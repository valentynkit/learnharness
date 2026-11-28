// Session names (spec 2026-11-28 coherent UX §5.6, phase 5 plan Task 1).
import assert from "node:assert/strict";
import { test } from "node:test";
import { chatTitleFor } from "../src/core/chat-title.ts";
import { sessionLabel } from "../components/session-type.ts";
import { teachChatFor } from "../components/teach-queue.tsx";
import { titleFromPrompt } from "../src/core/contracts/graph.ts";

test("a queued Learn chat is titled by its topic and keeps the id in its first message", () => {
	assert.deepEqual(chatTitleFor("teach algo.x: Prefix lookups"), { title: "Prefix lookups", openingPrompt: "teach algo.x: Prefix lookups", topicId: "algo.x" });
	assert.deepEqual(chatTitleFor("binary search on answers"), { title: "binary search on answers" });
});

test("the topic's chat is found by its new title and by the old prefix", () => {
	const topic = { id: "algo.x", title: "Prefix lookups", lane: "algorithms", evidence: [], confident: false, added: "2026-11-01" } as never;
	const chat = (title: string) => ({ id: title, title, kind: "teach", createdAt: "2026-11-02T00:00:00Z" });
	assert.equal(teachChatFor(topic, [chat("Prefix lookups")])?.id, "Prefix lookups");
	assert.equal(teachChatFor(topic, [chat("teach algo.x: Prefix lookups")])?.id, "teach algo.x: Prefix lookups");
});

test("the header says Review, Quiz, Practice or Learn", () => {
	assert.equal(sessionLabel({ kind: "practice", review: true }), "Review");
	assert.equal(sessionLabel({ kind: "practice", quiz: "Quiz · 2 of 6" }), "Quiz · 2 of 6");
	assert.equal(sessionLabel({ kind: "practice" }), "Practice");
	assert.equal(sessionLabel({ kind: "teach" }), "Learn");
});

test("a long topic title still finds its chat after the server cuts the title (review fix)", () => {
	const long = "Boundaries vs elements: type every index once, read each plus or minus one off the type";
	const topic = { id: "algo.b", title: long, lane: "algorithms", evidence: [], confident: false, added: "2026-11-01" } as never;
	const stored = { id: "c", title: titleFromPrompt(long), kind: "teach", createdAt: "2026-11-02T00:00:00Z" };
	assert.equal(teachChatFor(topic, [stored])?.id, "c");
});
