/**
 * Sending into an archived chat moves it out of Archived (Review design
 * 2026-11-27 §10): the unarchive is server-side, at the write-ahead persist
 * of a learner input; opening a chat or a server-origin turn never does it.
 */

import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { after, describe, it } from "node:test";
import { createFauxCore, fauxAssistantMessage, fauxText } from "@earendil-works/pi-ai";
import { createTeacherAgent } from "../src/agent/teacher-agent.ts";
import { handleChatRequest } from "../src/server/chat-handler.ts";
import { runningTurn } from "../src/server/turn-runs.ts";
import { chatStore } from "../src/store/chats.ts";
import { PATHS } from "../config.ts";
import type { PiEngine } from "../src/agent/models.ts";

process.env.OPENROUTER_API_KEY ??= "test-key-presence-gate";

const created: string[] = [];
after(() => {
	for (const id of created) {
		try {
			fs.unlinkSync(path.join(PATHS.chats, `${id}.json`));
		} catch {
			/* already gone */
		}
	}
});

function engine(): PiEngine {
	const faux = createFauxCore({});
	faux.setResponses([() => fauxAssistantMessage([fauxText("ok")])]);
	return { model: faux.getModel(), streamFn: faux.streamSimple };
}

function archivedChat(title: string, archived = true) {
	const chat = chatStore.createChat(title, "practice");
	chatStore.saveSettings(chat.id, { model: { provider: "openrouter", id: "z-ai/glm-5.3-flash" } });
	if (archived) chatStore.setArchived(chat.id, true);
	created.push(chat.id);
	return chat;
}

async function send(chatId: string, input: unknown): Promise<Response> {
	const e = engine();
	const res = await handleChatRequest(
		new Request("http://test/api/chat", { method: "POST", body: JSON.stringify({ chatId, input }) }),
		(opts) => createTeacherAgent(undefined, { engine: e, messages: opts.messages }),
	);
	const handle = runningTurn(chatId);
	if (handle) await new Response(handle.subscribe()).text();
	return res;
}

describe("sending into an archived chat", () => {
	it("a text message clears archived and keeps the message", async () => {
		const chat = archivedChat("quiz: ownership");
		const res = await send(chat.id, { type: "text", text: "one more question" });
		assert.equal(res.status, 200);
		const saved = chatStore.getChat(chat.id)!;
		assert.equal(saved.archived, undefined);
		assert.ok(saved.messages.length >= 1);
		assert.equal(chatStore.listChats().find((c) => c.id === chat.id)?.archived, undefined);
	});

	it("a refused input leaves the chat archived", async () => {
		const chat = archivedChat("quiz: refused");
		const res = await send(chat.id, { type: "text" });
		assert.equal(res.status, 400);
		assert.equal(chatStore.getChat(chat.id)!.archived, true);
	});

	it("a chat that was not archived stays unmarked", async () => {
		const chat = archivedChat("plain", false);
		await send(chat.id, { type: "text", text: "hi" });
		assert.equal(chatStore.getChat(chat.id)!.archived, undefined);
	});
});
