/**
 * Flash deck flow through the route and the chat handler: a deck of three
 * (recall judged right, miss then explain, then a third card), then `q`. The
 * fake learn CLI owns the cards; the faux model sees only the explain marker.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { createFauxCore, fauxAssistantMessage, fauxText, type AssistantMessage, type TranscriptContext } from "@earendil-works/pi-ai";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "lh-flash-flow-"));
process.env.LH_DATA_DIR = root;
process.env.OPENROUTER_API_KEY ??= "test-key-presence-gate";
const { POST: flashPost } = await import("../app/api/flash/route.ts");
const { handleChatRequest } = await import("../src/server/chat-handler.ts");
const { createPracticeAgent } = await import("../src/agent/teacher-agent.ts");
const { runningTurn } = await import("../src/server/turn-runs.ts");
const { chatStore } = await import("../src/store/chats.ts");
const { setFlashJudgeEngine } = await import("../src/server/flash-cli.ts");
const { needsContinuation, pendingFlashOf, flashDeckOpen, revealedFlashOf } = await import("../src/core/index.ts");

const item = (n: number, recall: boolean) => ({
	token: `tok-${n}`, gist: `gist-${n}`, phrasing: `phrasing-${n}`, kind: "k", recall, multi: false,
	options: [{ n: 1, text: `right-${n}` }, { n: 2, text: `wrong-${n}` }], minutes: 3,
});
const answer = (correct: boolean) => ({ correct, recalled: null, key: ["k"], why: "w", rebuttal: correct ? null : "r", title: "t", rating: 3, recall: null, fade: false });
const cmd = path.join(root, "fake-learn");
fs.writeFileSync(
	cmd,
	`#!/bin/sh
cnt="${root}/cnt"
case "$2" in
  next) n=$(( $(cat "$cnt" 2>/dev/null || echo 0) + 1 )); echo $n > "$cnt"
    case $n in 1) echo '${JSON.stringify({ item: item(1, true) })}';; 2) echo '${JSON.stringify({ item: item(2, false) })}';; 3) echo '${JSON.stringify({ item: item(3, false) })}';; *) echo '{"item": null}';; esac;;
  recall) echo '{"recall":"judge"}';;
  judge-input) echo '{"gist":"g","phrasing":"p","keys":["k"],"why":"w","accept":[["x"]],"distractors":["d"]}';;
  answer) case "$*" in *--choice=1*|*--recall=right*) echo '${JSON.stringify(answer(true))}';; *) echo '${JSON.stringify(answer(false))}';; esac;;
esac
`,
	{ mode: 0o755 },
);
process.env.LH_QUEUE_CMD = cmd;
after(() => {
	setFlashJudgeEngine(null);
	fs.rmSync(root, { recursive: true, force: true });
});

const act = async (chatId: string, body: Record<string, unknown>) =>
	(await flashPost(new Request("http://x/api/flash", { method: "POST", body: JSON.stringify({ chatId, ...body }) }))).json() as Promise<Record<string, any>>;
const record = (id: string) => chatStore.getChat(id)!.messages;

describe("flash chat flow", () => {
	it("recall judged right, miss then explain, Enter returns to the deck, q ends the run", async () => {
		const chat = chatStore.createChat("flash flow", "practice");
		chatStore.saveSettings(chat.id, { model: { provider: "openrouter", id: "z-ai/glm-5.3-flash" } });
		const seen: string[] = [];
		const faux = createFauxCore({});
		faux.setResponses([
			async (ctx: TranscriptContext): Promise<AssistantMessage> => {
				seen.push(ctx.messages.map((m) => JSON.stringify((m as { content?: unknown }).content)).join("\n"));
				return fauxAssistantMessage([fauxText("Because the window shrinks.")]);
			},
		]);
		const engine = { model: faux.getModel(), streamFn: faux.streamSimple };

		// Card 1: the judge rules the recall right.
		setFlashJudgeEngine({ model: {} as never, streamFn: (async function* () { yield { type: "done", message: { role: "assistant", content: [{ type: "text", text: '{"verdict":"right","why":"ok"}' }] } }; }) as never });
		const first = await act(chat.id, { action: "next" });
		const id1 = pendingFlashOf(record(chat.id) as never)!.toolCallId;
		assert.equal(first.item.gist, "gist-1");
		assert.deepEqual(await act(chat.id, { action: "recall", toolCallId: id1, said: "my words" }), { recall: "right", why: "ok" });
		await act(chat.id, { action: "answer", toolCallId: id1, picks: [], dontKnow: false, conf: 70, secs: 4, said: "my words", recall: "right" });
		assert.equal(revealedFlashOf(record(chat.id) as never)!.details.answer!.correct, true);

		// Card 2: a miss by choice.
		await act(chat.id, { action: "next" });
		const id2 = pendingFlashOf(record(chat.id) as never)!.toolCallId;
		await act(chat.id, { action: "answer", toolCallId: id2, picks: [2], dontKnow: false, conf: 70, secs: 6 });
		assert.equal(revealedFlashOf(record(chat.id) as never)!.details.answer!.correct, false);

		// `e`: one model turn with the flash-context marker.
		const req = new Request("http://test/api/chat", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ chatId: chat.id, input: { type: "flash-context", toolCallId: id2, ask: "explain" } }),
		});
		const ack = await handleChatRequest(req, (opts) => createPracticeAgent({ chatId: chat.id, chatStore }, { engine, messages: opts.messages }));
		assert.equal(ack.status, 200);
		const handle = runningTurn(chat.id);
		if (handle) await new Response(handle.subscribe()).text();
		assert.equal(seen.length, 1);
		assert.match(seen[0]!, /Flash card: gist-2/);
		assert.match(seen[0]!, /He asks you to explain this card/);
		assert.doesNotMatch(seen[0]!, /gist-1/);
		assert.equal(flashDeckOpen(record(chat.id) as never), true);

		// Enter: back to the deck, card 3 shows.
		const third = await act(chat.id, { action: "next" });
		assert.equal(third.item.gist, "gist-3");
		assert.equal(pendingFlashOf(record(chat.id) as never)!.item.gist, "gist-3");

		// `q` ends the run: the pending card is closed, flash-end is last, nothing owed.
		const end = await act(chat.id, { action: "end" });
		assert.equal(end.end.items, 3);
		const last = record(chat.id).at(-1) as { customType?: string };
		assert.equal(last.customType, "flash-end");
		assert.equal(needsContinuation(record(chat.id) as never), false);
		assert.equal(pendingFlashOf(record(chat.id) as never), null);
	});
});
