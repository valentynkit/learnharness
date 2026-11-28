import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, afterEach, beforeEach, describe, it } from "node:test";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "lh-concept-route-"));
process.env.LH_DATA_DIR = root;
const { POST } = await import("../app/api/concepts/route.ts");
const { chatStore } = await import("../src/store/chats.ts");
const { setConceptEngine, setConceptTimeoutMs, conceptPrefetchIdle, resetConceptState } = await import("../src/server/concept-deck.ts");
const { WRITE_SYSTEM_PROMPT, GRADE_SYSTEM_PROMPT, TARGET_SYSTEM_PROMPT } = await import("../src/agent/concept-prompts.ts");
const { pendingConceptOf, ungradedConceptsOf, consecutiveGradeFailures, PAUSED_LINE, REWRITE_LINE } = await import("../src/core/index.ts");

const TODAY = fs.readFileSync(path.join(import.meta.dirname, "fixtures", "learn", "today.json"), "utf-8").replace(/\s*\n\s*/g, " ");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lh-concept-fake-"));
const argvLog = path.join(dir, "argv.log");
const cmd = path.join(dir, "fake-learn");
const keyOf = (id: string) => `Rule for ${id}: shrink the smaller side because the smaller wall caps the area.`;
const TARGET = (id: string) => `shrink the smaller side because the smaller wall caps the area`;
const card = (id: string) => JSON.stringify({ id, title: `Title ${id}`, lane: "l", unit: "u", source: "s", key: keyOf(id), shape: "explain", cue: "near", mode: "recall", left: 3 });

/** `next` answers from files so a test can change what the CLI would serve. */
function fakeLearn(next: { plain: string; excluding: string }, opts: { gradeFails?: boolean } = {}) {
	fs.writeFileSync(path.join(dir, "next-plain"), next.plain);
	fs.writeFileSync(path.join(dir, "next-ex"), next.excluding);
	fs.rmSync(path.join(dir, "grade-fail"), { force: true });
	if (opts.gradeFails) fs.writeFileSync(path.join(dir, "grade-fail"), "x");
	fs.writeFileSync(
		cmd,
		`#!/bin/sh
printf '%s\\n' "$*" >> "${argvLog}"
case "$1" in
  next) case "$*" in *--exclude*) cat "${dir}/next-ex" ;; *) cat "${dir}/next-plain" ;; esac ;;
  concept) case "$*" in *--probes*) echo '{"probes":["an earlier question?"]}' ;; *) echo "{\\"id\\":\\"$2\\",\\"title\\":\\"Title $2\\",\\"key\\":\\"Rule for $2: shrink the smaller side because the smaller wall caps the area.\\"}" ;; esac ;;
  grade) if [ -f "${dir}/grade-fail" ]; then echo 'boom' >&2; exit 2; fi; echo '{"rating":3,"next":"2026-12-01","today":${TODAY}}' ;;
  today) echo '${TODAY}' ;;
  concept-flag) echo '{"ok": true}' ;;
  *) echo '{}' ;;
esac
`,
		{ mode: 0o755 },
	);
	process.env.LH_QUEUE_CMD = cmd;
}
const argv = () => (fs.existsSync(argvLog) ? fs.readFileSync(argvLog, "utf-8").trim().split("\n").filter(Boolean) : []);

const calls = { write: 0, grade: 0, target: 0 };
let engineFails = { write: false, grade: false };
const reply = (text: string) =>
	(async function* () {
		yield { type: "done", message: { role: "assistant", content: [{ type: "text", text }] } };
	})();
const failing = () =>
	(async function* () {
		yield { type: "error", reason: "error", error: { errorMessage: "out" } };
	})();
function engine() {
	return {
		model: { id: "fake" },
		streamFn: (_m: unknown, context: { messages: { content: unknown }[] }) => {
			const last = context.messages.at(-1)!.content as unknown;
			const user = typeof last === "string" ? last : (last as { text?: string }[]).map((p) => p.text ?? "").join("");
			const system = String(context.messages[0]!.content);
			if (system === WRITE_SYSTEM_PROMPT) {
				calls.write++;
				if (engineFails.write) return failing();
				const id = /Concept: Title (\S+)/.exec(user)![1]!;
				return reply(JSON.stringify({ probe: `Which wall moves for ${id}, and what does that buy?`, target: TARGET(id), value: "smaller", hint: "Think about what limits the area." }));
			}
			if (system === GRADE_SYSTEM_PROMPT) {
				calls.grade++;
				if (engineFails.grade) return failing();
				return reply(JSON.stringify({ outcome: "solved", miss: null, feedback: "Right: the smaller wall caps the area." }));
			}
			assert.equal(system, TARGET_SYSTEM_PROMPT);
			calls.target++;
			const id = /Key: Rule for (\S+):/.exec(user)![1]!;
			return reply(JSON.stringify({ target: TARGET(id), value: null }));
		},
	} as never;
}

const post = (body: unknown) => POST(new Request("http://x/api/concepts", { method: "POST", body: JSON.stringify(body) }));
const json = async (body: unknown) => (await post(body)).json() as Promise<Record<string, any>>;
const newChat = () => chatStore.createChat("review", "practice").id;
const msgs = (id: string) => chatStore.getChat(id)!.messages as never[];
const lastOf = <T>(id: string) => msgs(id).at(-1) as unknown as T;

beforeEach(() => {
	fs.rmSync(argvLog, { force: true });
	calls.write = calls.grade = calls.target = 0;
	engineFails = { write: false, grade: false };
	resetConceptState("all");
	setConceptEngine(engine());
	setConceptTimeoutMs(500);
});
afterEach(async () => {
	await conceptPrefetchIdle();
	delete process.env.LH_QUEUE_CMD;
	setConceptEngine(null);
	setConceptTimeoutMs(null);
});
after(() => {
	fs.rmSync(root, { recursive: true, force: true });
	fs.rmSync(dir, { recursive: true, force: true });
});

const answer = (chatId: string, toolCallId: string, extra: Record<string, unknown> = {}) =>
	json({ chatId, action: "answer", toolCallId, answer: "move the smaller wall, it caps the area", conf: 50, secs: 40, ...extra });

describe("/api/concepts", () => {
	it("the key, target, value and hint are in no pose payload or record", async () => {
		fakeLearn({ plain: card("a.one"), excluding: card("a.two") });
		const id = newChat();
		const res = await json({ chatId: id, action: "next" });
		await conceptPrefetchIdle();
		const wire = JSON.stringify(res) + JSON.stringify(msgs(id));
		for (const secret of [keyOf("a.one"), TARGET("a.one"), "Think about what limits the area."]) assert.ok(!wire.includes(secret), secret);
		assert.ok(!/"value"/.test(wire));
		assert.deepEqual(Object.keys(res.pose).sort(), ["cue", "hintAvailable", "id", "mode", "probe"]);
		assert.equal(pendingConceptOf(msgs(id))?.toolCallId, res.toolCallId);
	});

	it("a paused deck serves nothing and says why", async () => {
		fakeLearn({ plain: JSON.stringify({ done: true, paused: true }), excluding: JSON.stringify({ done: true, paused: true }) });
		const id = newChat();
		const res = await json({ chatId: id, action: "next" });
		assert.deepEqual(res, { end: null, notice: "Concepts paused · rewrite in progress" });
		assert.equal(res.notice, REWRITE_LINE);
		assert.equal(calls.write, 0);
		assert.equal(msgs(id).length, 0);
	});

	it("uses the prefetched probe when next returns the cached card", async () => {
		fakeLearn({ plain: card("a.one"), excluding: card("a.two") });
		const id = newChat();
		const first = await json({ chatId: id, action: "next" });
		await conceptPrefetchIdle();
		assert.equal(calls.write, 2);
		assert.ok(argv().includes("next --exclude a.one"));
		await answer(id, first.toolCallId);
		fakeLearn({ plain: card("a.two"), excluding: JSON.stringify({ done: true }) });
		const second = await json({ chatId: id, action: "next" });
		assert.equal(second.pose.id, "a.two");
		assert.equal(calls.write, 2, "no fresh write for the cached card");
	});

	it("discards the prefetch when next returns another card", async () => {
		fakeLearn({ plain: card("a.one"), excluding: card("a.two") });
		const id = newChat();
		const first = await json({ chatId: id, action: "next" });
		await conceptPrefetchIdle();
		await answer(id, first.toolCallId);
		fakeLearn({ plain: card("a.nine"), excluding: JSON.stringify({ done: true }) });
		const second = await json({ chatId: id, action: "next" });
		assert.equal(second.pose.id, "a.nine");
		assert.equal(calls.write, 3);
	});

	it("passes earlier probes to the write call and audit fields to grade", async () => {
		fakeLearn({ plain: card("a.one"), excluding: JSON.stringify({ done: true }) });
		const id = newChat();
		const first = await json({ chatId: id, action: "next" });
		const out = await answer(id, first.toolCallId, { answer: "--starts with a dash" });
		assert.equal(out.graded, true);
		assert.ok(out.today);
		const grade = argv().find((l) => l.startsWith("grade a.one"))!;
		assert.match(grade, /--json --outcome solved --hints 0 --conf 50 --secs 40 --cue near --mode recall/);
		assert.match(grade, /--probe=Which wall moves for a\.one/);
		assert.match(grade, /--target=shrink the smaller side/);
		assert.match(grade, /--grader app:sonnet:p1g2/);
		assert.match(grade, /--answer=--starts with a dash/);
		assert.match(grade, /--feedback=Right/);
		assert.ok(argv().includes("concept a.one --json --probes"));
	});

	it("keeps the answer when the grader fails, and r retries once", async () => {
		fakeLearn({ plain: card("a.one"), excluding: JSON.stringify({ done: true }) });
		const id = newChat();
		const first = await json({ chatId: id, action: "next" });
		engineFails.grade = true;
		const out = await answer(id, first.toolCallId);
		assert.deepEqual([out.graded, out.failed, out.paused], [false, true, false]);
		const [saved] = ungradedConceptsOf(msgs(id));
		assert.equal(saved!.details.answer, "move the smaller wall, it caps the area");
		assert.equal(saved!.details.failures, 1);
		engineFails.grade = false;
		const retry = await json({ chatId: id, action: "retry", toolCallId: first.toolCallId });
		assert.equal(retry.graded, true);
		assert.equal(ungradedConceptsOf(msgs(id)).length, 0);
		assert.equal((await json({ chatId: id, action: "retry", toolCallId: first.toolCallId })).error, "nothing to retry");
	});

	it("two failures in a row end the deck, and the next start grades the answer first", async () => {
		fakeLearn({ plain: card("a.one"), excluding: JSON.stringify({ done: true }) });
		const id = newChat();
		const first = await json({ chatId: id, action: "next" });
		engineFails.grade = true;
		await answer(id, first.toolCallId);
		const retry = await json({ chatId: id, action: "retry", toolCallId: first.toolCallId });
		assert.equal(retry.paused, true);
		assert.equal(ungradedConceptsOf(msgs(id))[0]!.details.failures, 2);
		assert.equal(consecutiveGradeFailures(msgs(id)), 0, "the closing marker resets the run");
		const last = lastOf<{ customType: string; details: { notice: string } }>(id);
		assert.equal(last.customType, "flash-end");
		assert.equal(last.details.notice, PAUSED_LINE);
		assert.equal(ungradedConceptsOf(msgs(id)).length, 1, "left ungraded in the record");
		assert.equal((await json({ chatId: id, action: "retry", toolCallId: first.toolCallId })).error, "already retried");

		engineFails.grade = false;
		fakeLearn({ plain: card("a.two"), excluding: JSON.stringify({ done: true }) });
		fs.rmSync(argvLog, { force: true });
		const second = await json({ chatId: id, action: "next" });
		assert.equal(second.pose.id, "a.two");
		const lines = argv();
		assert.ok(lines.findIndex((l) => l.startsWith("grade a.one")) >= 0);
		assert.ok(lines.findIndex((l) => l.startsWith("grade a.one")) < lines.findIndex((l) => l === "next"));
		assert.equal(ungradedConceptsOf(msgs(id)).length, 0);
	});

	it("a failed first start still pauses when the saved answer cannot be graded again", async () => {
		fakeLearn({ plain: card("a.one"), excluding: JSON.stringify({ done: true }) });
		const id = newChat();
		const first = await json({ chatId: id, action: "next" });
		engineFails.grade = true;
		await answer(id, first.toolCallId);
		const out = await json({ chatId: id, action: "next" });
		assert.equal(out.paused, true);
	});

	it("surrender grades surrendered with no model call", async () => {
		fakeLearn({ plain: card("a.one"), excluding: JSON.stringify({ done: true }) });
		const id = newChat();
		const first = await json({ chatId: id, action: "next" });
		const writes = calls.write;
		const out = await json({ chatId: id, action: "surrender", toolCallId: first.toolCallId, secs: 12 });
		assert.equal(out.graded, true);
		assert.equal(calls.grade, 0);
		assert.equal(calls.write, writes);
		const grade = argv().find((l) => l.startsWith("grade a.one"))!;
		assert.match(grade, /--outcome surrendered --hints 0 --conf 0 --secs 12/);
	});

	it("hint is served once from the server, kept in the record, and sets hints 1", async () => {
		fakeLearn({ plain: card("a.one"), excluding: JSON.stringify({ done: true }) });
		const id = newChat();
		const first = await json({ chatId: id, action: "next" });
		const h1 = await json({ chatId: id, action: "hint", toolCallId: first.toolCallId });
		const h2 = await json({ chatId: id, action: "hint", toolCallId: first.toolCallId });
		assert.equal(h1.hint, "Think about what limits the area.");
		assert.equal(h2.hint, h1.hint);
		assert.equal(pendingConceptOf(msgs(id))?.pose.hint, h1.hint);
		await answer(id, first.toolCallId);
		assert.match(argv().find((l) => l.startsWith("grade a.one"))!, /--hints 1/);
	});

	it("after a server restart the key is re-read and the target re-derived", async () => {
		fakeLearn({ plain: card("a.one"), excluding: JSON.stringify({ done: true }) });
		const id = newChat();
		const first = await json({ chatId: id, action: "next" });
		resetConceptState("restart");
		assert.equal((await json({ chatId: id, action: "hint", toolCallId: first.toolCallId })).error, "hint unavailable");
		const out = await answer(id, first.toolCallId);
		assert.equal(out.graded, true);
		assert.equal(calls.target, 1);
		assert.ok(argv().includes("concept a.one --json"));
	});

	it("a card whose probe cannot be written is skipped; all of them out pauses the deck", async () => {
		fakeLearn({ plain: card("a.one"), excluding: JSON.stringify({ done: true }) });
		engineFails.write = true;
		const id = newChat();
		const out = await json({ chatId: id, action: "next" });
		assert.equal(out.paused, true);
		const last = lastOf<{ details: { notice: string } }>(id);
		assert.equal(last.details.notice, PAUSED_LINE);
		assert.ok(argv().some((l) => l === "next --exclude a.one"), "the skipped card joins the exclude list");
	});

	it("flag writes a concept-flag event for a graded card", async () => {
		fakeLearn({ plain: card("a.one"), excluding: JSON.stringify({ done: true }) });
		const id = newChat();
		const first = await json({ chatId: id, action: "next" });
		assert.equal((await json({ chatId: id, action: "flag", toolCallId: first.toolCallId, note: "x" })).error, "no graded card to flag");
		await answer(id, first.toolCallId);
		assert.deepEqual(await json({ chatId: id, action: "flag", toolCallId: first.toolCallId, note: "key was fine" }), { ok: true });
		assert.ok(argv().includes("concept-flag a.one --note=key was fine"));
	});

	it("next with nothing due ends the run with the closing marker", async () => {
		fakeLearn({ plain: JSON.stringify({ done: true }), excluding: JSON.stringify({ done: true }) });
		const id = newChat();
		assert.deepEqual(await json({ chatId: id, action: "next" }), { end: null });
	});
});
