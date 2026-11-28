// A Learn chat remembers its queued topic by id (phase 6 plan Task 8).
import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, describe, it } from "node:test";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lh-topic-link-"));
process.env.LH_DATA_DIR = TMP_DATA;
after(() => fs.rmSync(TMP_DATA, { recursive: true, force: true }));

const { chatStore } = await import("../src/store/chats.ts");
const listRoute = await import("../app/api/chats/route.ts");
const { chatTitleFor } = await import("../src/core/chat-title.ts");
const { teachChatFor } = await import("../components/teach-queue.tsx");

const post = async (body: Record<string, unknown>) => {
	const res = await listRoute.POST(new Request("http://x", { method: "POST", body: JSON.stringify(body) }));
	return chatStore.getChat(((await res.json()) as { id: string }).id)!;
};
const topic = (title: string) => ({ id: "algo.x", title, lane: "algorithms", evidence: [], confident: false, added: "2026-11-01" }) as never;
const chat = (title: string, topicId?: string) => ({ id: `${title}-${topicId ?? "none"}`, title, kind: "teach", createdAt: "2026-11-02T00:00:00Z", ...(topicId ? { topicId } : {}) });

describe("topic link", () => {
	it("the opening gives the topic id", () => {
		assert.equal(chatTitleFor("teach algo.x: Two pointers").topicId, "algo.x");
		assert.equal(chatTitleFor("two pointers").topicId, undefined);
	});
	it("the route stores a string topic id and ignores anything else", async () => {
		assert.equal((await post({ title: "Two pointers", topicId: "algo.x" })).topicId, "algo.x");
		assert.equal((await post({ title: "Two pointers", topicId: 7 })).topicId, undefined);
		assert.equal((await post({ title: "Two pointers", topicId: "x".repeat(201) })).topicId, undefined);
		assert.equal(chatStore.listChats().some((c) => c.topicId === "algo.x"), true, "the list carries it");
	});
	it("a renamed topic keeps its chat by id", () => {
		assert.equal(teachChatFor(topic("Two pointers, renamed"), [chat("Two pointers", "algo.x")])?.topicId, "algo.x");
	});
	it("an old chat without an id still matches by title", () => {
		assert.ok(teachChatFor(topic("Two pointers"), [chat("Two pointers")]));
	});
	it("a chat for another topic with the same title does not match", () => {
		assert.equal(teachChatFor(topic("Two pointers"), [chat("Two pointers", "algo.y")]), undefined);
	});
});
