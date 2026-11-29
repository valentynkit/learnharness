import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, afterEach, beforeEach, describe, it } from "node:test";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "lh-flash-route-"));
process.env.LH_DATA_DIR = root;
const { GET, POST } = await import("../app/api/flash/route.ts");
const { chatStore } = await import("../src/store/chats.ts");
const { setFlashJudgeEngine, judgeFlashRecall } = await import("../src/server/flash-cli.ts");
const { beginTurn, endTurn } = await import("../src/server/turn-liveness.ts");
const { newMessageId, newFlashPose, newFlashResult, newConceptPose, pendingFlashOf, newCardContextMarker } = await import("../src/core/index.ts");

const TODAY = fs.readFileSync(path.join(import.meta.dirname, "fixtures", "learn", "today.json"), "utf-8").replace(/\n/g, " ");
const argvLog = path.join(root, "argv.log");
const cmd = path.join(root, "fake-learn");
const ITEM = {
	token: "tok-1", gist: "g", phrasing: "p", kind: "k", recall: true, multi: false,
	options: [{ n: 1, text: "a" }, { n: 2, text: "b" }], minutes: 3,
};
const ANSWER = { correct: true, recalled: null, key: ["a"], why: "w", rebuttal: null, title: "t", rating: 3, recall: null, fade: false };

function fake(overrides: Record<string, string> = {}, opts: { slow?: string[]; refuse?: Record<string, string> } = {}) {
	const out: Record<string, string> = {
		peek: '{"minutes": 7}',
		next: JSON.stringify({ item: ITEM }),
		recall: '{"recall":"judge"}',
		"judge-input": '{"gist":"g","phrasing":"p","keys":["k"],"why":"w","accept":[["x"]],"distractors":["d"]}',
		answer: JSON.stringify(ANSWER),
		flag: '{"ok": true}',
		code: '{"crate":"stack/x","path":"/p/lib.rs","source":"fn x() {}","truncated":false}',
		"--json": TODAY,
		...overrides,
	};
	const cases = Object.entries(out)
		.map(([k, v]) =>
			opts.refuse?.[k] ? `  ${k}) echo '${opts.refuse[k]}' >&2; exit 2 ;;` : `  ${k}) ${opts.slow?.includes(k) ? "sleep 0.3; " : ""}echo '${v}' ;;`,
		)
		.join("\n");
	fs.writeFileSync(cmd, `#!/bin/sh\nprintf '%s\\n' "$*" >> "${argvLog}"\ncase "$2" in\n${cases}\nesac\n`, { mode: 0o755 });
	process.env.LH_QUEUE_CMD = cmd;
}
const argv = () => (fs.existsSync(argvLog) ? fs.readFileSync(argvLog, "utf-8").trim().split("\n").filter(Boolean) : []);
const post = (body: unknown) => POST(new Request("http://x/api/flash", { method: "POST", body: JSON.stringify(body) }));
const newChat = (messages: unknown[] = []) => {
	const c = chatStore.createChat("flash", "practice");
	if (messages.length) chatStore.saveMessages(c.id, messages as never);
	return c.id;
};
const msgs = (id: string) => chatStore.getChat(id)!.messages as { role: string; customType?: string; details?: Record<string, unknown>; toolCallId?: string }[];
const callId = () => `call_flash_${(newFlashPose(ITEM as never).content[0] as { id: string }).id.slice(-8)}`;

beforeEach(() => { fs.rmSync(argvLog, { force: true }); });
afterEach(() => { delete process.env.LH_QUEUE_CMD; setFlashJudgeEngine(null); });
after(() => fs.rmSync(root, { recursive: true, force: true }));

describe("/api/flash", () => {
	it("GET returns minutes and 0 when read-only", async () => {
		fake();
		assert.deepEqual(await (await GET()).json(), { minutes: 7 });
		delete process.env.LH_QUEUE_CMD;
		assert.deepEqual(await (await GET()).json(), { minutes: 0 });
	});

	it("next appends one pose and is idempotent while it is pending", async () => {
		fake();
		const id = newChat();
		assert.deepEqual(await (await post({ chatId: id, action: "next" })).json(), { item: ITEM });
		assert.deepEqual(await (await post({ chatId: id, action: "next" })).json(), { item: ITEM });
		assert.equal(msgs(id).length, 1);
		assert.deepEqual(argv(), ["flash next"]);
	});

	it("next refuses during an active problem, a running turn, a dangling question, and appends nothing", async () => {
		fake();
		const ask = (m: unknown[]) => post({ chatId: newChat(m), action: "next" });
		const quiz = { id: newMessageId(), role: "assistant", content: [{ type: "toolCall", id: "q1", name: "quiz", arguments: { question: "Q?", options: [{ label: "a" }, { label: "b" }], correctAnswer: "a", explanation: "e" } }] };
		const qChat = newChat([quiz]);
		const r1 = await post({ chatId: qChat, action: "next" });
		assert.equal(r1.status, 409);
		assert.equal((await r1.json() as { error: string }).error, "answer the question first");
		assert.equal(msgs(qChat).length, 1);
		const problem = [
			{ id: newMessageId(), role: "assistant", content: [{ type: "toolCall", id: "call_p1", name: "problem", arguments: { statement: "S", mode: "recall", modelSolution: "S" } }] },
			{ id: newMessageId(), role: "toolResult", toolCallId: "call_p1", toolName: "problem", content: [{ type: "text", text: "Problem posed" }], details: null, isError: false, timestamp: 2 },
		];
		const pChat = newChat(problem);
		const r3 = await post({ chatId: pChat, action: "next" });
		assert.equal(r3.status, 409);
		assert.equal((await r3.json() as { error: string }).error, "finish or dismiss the problem first");
		assert.equal(msgs(pChat).length, 2);
		const running = newChat();
		beginTurn(running);
		try {
			const r2 = await post({ chatId: running, action: "next" });
			assert.equal(r2.status, 409);
			assert.equal((await r2.json() as { error: string }).error, "a turn is running");
			assert.equal(msgs(running).length, 0);
		} finally { endTurn(running); }
		assert.deepEqual(argv(), []);
	});

	it("next refuses while a concept card is pending and appends nothing", async () => {
		fake();
		const cpose = newConceptPose("call_concept_00000001", { id: "algo.alpha", cue: "near", mode: "recall", probe: "Q?", hintAvailable: true, iid: "a1" } as never);
		const id = newChat([cpose]);
		const r = await post({ chatId: id, action: "next" });
		assert.equal(r.status, 409);
		assert.equal(msgs(id).length, 1);
		assert.deepEqual(argv(), []);
	});

	it("two quick next calls issue one card", async () => {
		fake();
		const id = newChat();
		const [a, b] = await Promise.all([post({ chatId: id, action: "next" }), post({ chatId: id, action: "next" })]);
		assert.deepEqual([await a.json(), await b.json()], [{ item: ITEM }, { item: ITEM }]);
		assert.equal(msgs(id).length, 1);
		assert.deepEqual(argv(), ["flash next"]);
	});

	it("two quick answers record one result and the second is 400", async () => {
		fake();
		const id = newChat();
		await post({ chatId: id, action: "next" });
		const body = { chatId: id, action: "answer", toolCallId: callId(), picks: [1], dontKnow: false, conf: 70, secs: 1 };
		const [a, b] = await Promise.all([post(body), post(body)]);
		assert.deepEqual([a.status, b.status], [200, 400]);
		assert.equal(msgs(id).length, 2);
		assert.equal(argv().filter((l) => l.startsWith("flash answer")).length, 1);
	});

	it("next with no item closes an open run with flash-end", async () => {
		fake({ next: '{"item": null, "reason": "none due"}' });
		const pose = newFlashPose(ITEM as never);
		const id = newChat([pose, newFlashResult(callId(), { item: ITEM as never, picks: [1], dontKnow: false, conf: 50, secs: 2 })]);
		const body = await (await post({ chatId: id, action: "next" })).json() as { end: { items: number } };
		assert.equal(body.end.items, 1);
		assert.equal(msgs(id).at(-1)!.customType, "flash-end");
		const empty = newChat();
		assert.deepEqual(await (await post({ chatId: empty, action: "next" })).json(), { end: null });
		assert.equal(msgs(empty).length, 0);
	});

	it("answer passes token, picks, conf and recall to the CLI and appends the result", async () => {
		fake();
		const id = newChat();
		await post({ chatId: id, action: "next" });
		const res = await post({ chatId: id, action: "answer", toolCallId: callId(), picks: [1, 2], dontKnow: false, conf: 70, secs: 12, said: "my words", recall: "partial", recallWhy: "close", confRecall: 30 });
		assert.deepEqual(await res.json(), { answer: ANSWER });
		assert.equal(argv().at(-1), "flash answer --token tok-1 --choice=1 --choice=2 --conf=70 --secs=12 --said my words --recall=partial --recall-why close --conf-recall=30");
		const last = msgs(id).at(-1)!;
		assert.equal(last.role, "toolResult");
		assert.equal(last.details!.conf, 70);
		assert.equal(pendingFlashOf(msgs(id) as never), null);
	});

	it("answer after a step-out passes the time away to the CLI (spec learning 2026-11-29 §5.7)", async () => {
		fake();
		const T = Date.now() - 600_000;
		const prevItem = { ...ITEM, token: "tok-0" };
		const prevPose = { ...newFlashPose(prevItem as never), timestamp: T };
		const prevId = (prevPose.content[0] as { id: string }).id;
		const prevDetails = { item: prevItem, answer: ANSWER, picks: [1], dontKnow: false, conf: 70, secs: 3 };
		const pose = { ...newFlashPose(ITEM as never), timestamp: T + 370_000 };
		const id = newChat([prevPose, { ...newFlashResult(prevId, prevDetails as never), timestamp: T + 5_000 }, { ...newCardContextMarker("problems", prevDetails as never, "explain"), timestamp: T + 10_000 }, pose]);
		const res = await post({ chatId: id, action: "answer", toolCallId: callId(), picks: [1], dontKnow: false, conf: 70, secs: 4 });
		assert.equal(res.status, 200);
		assert.match(argv().at(-1)!, / --away=360(\s|$)/);
	});

	it("answer for a call that is not pending is 400", async () => {
		fake();
		const id = newChat();
		await post({ chatId: id, action: "next" });
		const res = await post({ chatId: id, action: "answer", toolCallId: "call_flash_00000000", picks: [1], dontKnow: false, conf: 70, secs: 1 });
		assert.equal(res.status, 400);
		assert.equal(msgs(id).length, 1);
	});

	it("recall falls back to ungraded when the judge fails", async () => {
		fake();
		setFlashJudgeEngine({ model: {} as never, streamFn: (() => { throw new Error("boom"); }) as never });
		const id = newChat();
		await post({ chatId: id, action: "next" });
		const res = await post({ chatId: id, action: "recall", toolCallId: callId(), said: "x" });
		assert.deepEqual(await res.json(), { recall: "ungraded", fallback: true });
		assert.equal(msgs(id).length, 1);
		assert.equal(argv()[1], "flash recall --token tok-1 --said x");
	});

	const verdictEngine = (json: string) => ({ model: {} as never, streamFn: (async function* () { yield { type: "done", message: { role: "assistant", content: [{ type: "text", text: json }] } }; }) as never });

	it("recall: a keyword right still goes to the judge and returns its verdict", async () => {
		fake({ recall: '{"recall":"right"}' });
		setFlashJudgeEngine(verdictEngine('{"verdict":"partial","why":"roles reversed"}'));
		const id = newChat();
		await post({ chatId: id, action: "next" });
		assert.deepEqual(await (await post({ chatId: id, action: "recall", toolCallId: callId(), said: "x" })).json(), { recall: "partial" });
		assert.equal(argv().some((l) => l.includes("judge-input")), true);
	});

	it("recall: a keyword right with a failing judge returns right", async () => {
		fake({ recall: '{"recall":"right"}' });
		setFlashJudgeEngine({ model: {} as never, streamFn: (() => { throw new Error("boom"); }) as never });
		const id = newChat();
		await post({ chatId: id, action: "next" });
		assert.deepEqual(await (await post({ chatId: id, action: "recall", toolCallId: callId(), said: "x" })).json(), { recall: "right", fallback: true });
	});

	it("recall: none never calls the judge", async () => {
		fake({ recall: '{"recall":"none"}' });
		setFlashJudgeEngine(verdictEngine('{"verdict":"right","why":"x"}'));
		const id = newChat();
		await post({ chatId: id, action: "next" });
		assert.deepEqual(await (await post({ chatId: id, action: "recall", toolCallId: callId(), said: "x" })).json(), { recall: "none" });
		assert.equal(argv().some((l) => l.includes("judge-input")), false);
	});

	it("flag marks the result", async () => {
		fake();
		const id = newChat();
		await post({ chatId: id, action: "next" });
		await post({ chatId: id, action: "answer", toolCallId: callId(), picks: [1], dontKnow: false, conf: 70, secs: 1 });
		assert.deepEqual(await (await post({ chatId: id, action: "flag", toolCallId: callId(), note: "wrong key" })).json(), { ok: true });
		assert.equal(msgs(id).at(-1)!.details!.flagged, true);
		assert.equal(argv().at(-1), "flash flag --token tok-1 --note wrong key");
	});

	it("code saves his crate source on the result", async () => {
		fake();
		const id = newChat();
		await post({ chatId: id, action: "next" });
		await post({ chatId: id, action: "answer", toolCallId: callId(), picks: [1], dontKnow: false, conf: 70, secs: 1 });
		assert.deepEqual(await (await post({ chatId: id, action: "code", toolCallId: callId() })).json(), { ok: true });
		assert.deepEqual(msgs(id).at(-1)!.details!.code, { crate: "stack/x", source: "fn x() {}", truncated: false });
		assert.equal(argv().at(-1), "flash code --token tok-1");
	});

	it("code with no crate source answers ok and saves nothing", async () => {
		fake({}, { refuse: { code: "no source for stack/x" } });
		const id = newChat();
		await post({ chatId: id, action: "next" });
		await post({ chatId: id, action: "answer", toolCallId: callId(), picks: [1], dontKnow: false, conf: 70, secs: 1 });
		assert.deepEqual(await (await post({ chatId: id, action: "code", toolCallId: callId() })).json(), { ok: false });
		assert.equal(msgs(id).at(-1)!.details!.code, undefined);
	});

	it("end on a pending card writes an ended result", async () => {
		fake();
		const id = newChat();
		await post({ chatId: id, action: "next" });
		const body = await (await post({ chatId: id, action: "end" })).json() as { end: { items: number } };
		assert.equal(body.end.items, 1);
		const m = msgs(id);
		assert.equal(m.at(-2)!.details!.ended, true);
		assert.equal(m.at(-1)!.customType, "flash-end");
		assert.deepEqual(argv(), ["flash next"]);
		const idle = newChat();
		assert.deepEqual(await (await post({ chatId: idle, action: "end" })).json(), { end: null });
		assert.equal(msgs(idle).length, 0);
	});

	it("a long answer with line breaks reaches the CLI whole", async () => {
		fake();
		const id = newChat();
		await post({ chatId: id, action: "next" });
		const said = `line one\nline two ${"y".repeat(5000)}`;
		const res = await post({ chatId: id, action: "answer", toolCallId: callId(), picks: [1], dontKnow: false, conf: 70, secs: 1, said, recall: "wrong" });
		assert.equal(res.status, 200);
		assert.ok(fs.readFileSync(argvLog, "utf-8").includes(`--said ${said}`));
	});

	it("bad conf, bad toolCallId, unknown and non-practice chats are rejected", async () => {
		fake();
		const id = newChat();
		await post({ chatId: id, action: "next" });
		const ok = { chatId: id, action: "answer", toolCallId: callId(), picks: [1], dontKnow: false, conf: 70, secs: 1 };
		for (const patch of [{ conf: 42 }, { toolCallId: "call_flash_xyz" }, { picks: [1, 1] }, { picks: [0] }, { secs: -1 }, { recall: "great" }]) {
			assert.equal((await post({ ...ok, ...patch })).status, 400, JSON.stringify(patch));
		}
		assert.equal((await post({ ...ok, chatId: "nope" })).status, 404);
		const teach = chatStore.createChat("teach").id;
		assert.equal((await post({ ...ok, chatId: teach })).status, 400);
		assert.equal(argv().filter((l) => l.startsWith("flash answer")).length, 0);
		delete process.env.LH_QUEUE_CMD;
		assert.equal((await post(ok)).status, 501);
	});

	it("a CLI refusal is 409 with its stderr line", async () => {
		fs.writeFileSync(cmd, "#!/bin/sh\necho 'cap reached' >&2\nexit 2\n", { mode: 0o755 });
		process.env.LH_QUEUE_CMD = cmd;
		const res = await post({ chatId: newChat(), action: "next" });
		assert.equal(res.status, 409);
		assert.deepEqual(await res.json(), { error: "cap reached" });
	});
	it("answer refused as a stale card writes an ended result and returns stale", async () => {
		for (const refusal of ["stale card", "already answered today", "unknown tell 'x' on lc.a", "unknown problem 'lc.a'", "--recall is for recall tells"]) {
			fake({}, { refuse: { answer: refusal } });
			const id = newChat();
			await post({ chatId: id, action: "next" });
			const res = await post({ chatId: id, action: "answer", toolCallId: callId(), picks: [1], dontKnow: false, conf: 70, secs: 1 });
			assert.deepEqual([res.status, await res.json()], [200, { stale: true }], refusal);
			assert.equal(pendingFlashOf(msgs(id) as never), null);
			assert.equal(msgs(id).at(-1)!.details!.ended, true);
		}
	});

	it("an unrelated answer refusal stays a 409 and the card stays pending", async () => {
		fake({}, { refuse: { answer: "--conf must be one of" } });
		const id = newChat();
		await post({ chatId: id, action: "next" });
		const res = await post({ chatId: id, action: "answer", toolCallId: callId(), picks: [1], dontKnow: false, conf: 70, secs: 1 });
		assert.equal(res.status, 409);
		assert.notEqual(pendingFlashOf(msgs(id) as never), null);
	});

	it("recall refused as a stale card ends the card and returns stale", async () => {
		fake({}, { refuse: { recall: "stale card" } });
		const id = newChat();
		await post({ chatId: id, action: "next" });
		const res = await post({ chatId: id, action: "recall", toolCallId: callId(), said: "x" });
		assert.deepEqual(await res.json(), { stale: true });
		assert.equal(pendingFlashOf(msgs(id) as never), null);
		assert.equal(msgs(id).at(-1)!.details!.ended, true);
	});

	it("next keeps a message written while the CLI runs", async () => {
		fake({}, { slow: ["next"] });
		const id = newChat();
		const pending = post({ chatId: id, action: "next" });
		await new Promise((r) => setTimeout(r, 100));
		chatStore.saveMessages(id, [{ id: newMessageId(), role: "user", content: "hello", timestamp: 1 }] as never);
		await pending;
		const m = msgs(id);
		assert.equal(m.length, 2);
		assert.equal(m[0]!.role, "user");
	});

	it("next drops the pose when a turn starts while the CLI runs", async () => {
		fake({}, { slow: ["next"] });
		const id = newChat();
		const pending = post({ chatId: id, action: "next" });
		await new Promise((r) => setTimeout(r, 100));
		beginTurn(id);
		try {
			assert.equal((await pending).status, 409);
		} finally { endTurn(id); }
		assert.equal(msgs(id).length, 0);
	});

	it("flag keeps a note saved on the card while the CLI runs", async () => {
		fake({}, { slow: ["flag"] });
		const id = newChat();
		await post({ chatId: id, action: "next" });
		await post({ chatId: id, action: "answer", toolCallId: callId(), picks: [1], dontKnow: false, conf: 70, secs: 1 });
		const f = post({ chatId: id, action: "flag", toolCallId: callId(), note: "n" });
		await new Promise((r) => setTimeout(r, 100));
		chatStore.saveMessages(id, msgs(id).map((m) => (m.role === "toolResult" ? { ...m, details: { ...(m as { details: object }).details, note: "Held: x" } } : m)) as never);
		await f;
		const details = (msgs(id).find((m) => m.role === "toolResult") as unknown as { details: { note?: string; flagged?: boolean } }).details;
		assert.equal(details.note, "Held: x");
		assert.equal(details.flagged, true);
	});

	it("answer and flag keep a message written while the CLI runs", async () => {
		fake({}, { slow: ["answer", "flag"] });
		const id = newChat();
		await post({ chatId: id, action: "next" });
		const body = { chatId: id, action: "answer", toolCallId: callId(), picks: [1], dontKnow: false, conf: 70, secs: 1 };
		const extra = (text: string) => chatStore.saveMessages(id, [...msgs(id), { id: newMessageId(), role: "user", content: text, timestamp: 1 }] as never);
		const a = post(body);
		await new Promise((r) => setTimeout(r, 100));
		extra("one");
		await a;
		assert.deepEqual(msgs(id).map((m) => m.role), ["assistant", "user", "toolResult"]);
		const f = post({ chatId: id, action: "flag", toolCallId: callId(), note: "n" });
		await new Promise((r) => setTimeout(r, 100));
		extra("two");
		await f;
		const last = msgs(id);
		assert.deepEqual(last.map((m) => m.role), ["assistant", "user", "toolResult", "user"]);
		assert.equal(last[2]!.details!.flagged, true);
	});

	it("recall carries why only for a right verdict", async () => {
		fake();
		const id = newChat();
		await post({ chatId: id, action: "next" });
		setFlashJudgeEngine(verdictEngine('{"verdict":"wrong","why":"reversed roles"}'));
		assert.deepEqual(await (await post({ chatId: id, action: "recall", toolCallId: callId(), said: "x" })).json(), { recall: "wrong" });
		setFlashJudgeEngine(verdictEngine('{"verdict":"right","why":"names the stack"}'));
		assert.deepEqual(await (await post({ chatId: id, action: "recall", toolCallId: callId(), said: "x" })).json(), { recall: "right", why: "names the stack" });
	});

	it("recall marks the keyword fallback when the judge is out", async () => {
		fake();
		setFlashJudgeEngine({ model: {} as never, streamFn: (() => { throw new Error("boom"); }) as never });
		const id = newChat();
		await post({ chatId: id, action: "next" });
		assert.deepEqual(await (await post({ chatId: id, action: "recall", toolCallId: callId(), said: "x" })).json(), { recall: "ungraded", fallback: true });
	});

	it("the judge returns null at its bound even when the provider ignores abort", async () => {
		setFlashJudgeEngine({ model: {} as never, streamFn: (() => ({ [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }) })) as never });
		const t0 = Date.now();
		const verdict = await judgeFlashRecall({ gist: "g", phrasing: "p", keys: ["k"], why: "w", accept: [], distractors: [] }, "x", 50);
		assert.equal(verdict, null);
		assert.ok(Date.now() - t0 < 1000);
	});
});

describe("/api/flash in a Review chat", () => {
	const reviewChat = (messages: unknown[] = []) => {
		const c = chatStore.createChat("Review", "practice", "review");
		if (messages.length) chatStore.saveMessages(c.id, messages as never);
		return c.id;
	};

	it("answer returns the day's block and keeps it out of the saved result", async () => {
		const today = JSON.parse(TODAY);
		fake({ answer: JSON.stringify({ ...ANSWER, today }) });
		const id = reviewChat();
		await post({ chatId: id, action: "next" });
		const body = await (await post({ chatId: id, action: "answer", toolCallId: callId(), picks: [1], dontKnow: false, conf: 70, secs: 1 })).json() as { answer: Record<string, unknown>; today: unknown };
		assert.deepEqual(body.today, today);
		assert.deepEqual(body.answer, ANSWER);
		assert.deepEqual((msgs(id).at(-1)!.details as { answer: unknown }).answer, ANSWER);
	});

	it("end carries the day's numbers on the marker", async () => {
		fake();
		const id = reviewChat();
		await post({ chatId: id, action: "next" });
		await post({ chatId: id, action: "end" });
		const marker = msgs(id).at(-1)!;
		assert.equal(marker.customType, "flash-end");
		assert.deepEqual(marker.details!.review, { problems: { done: 10, recalled: 6 }, concepts: { done: 0, recalled: 0 }, secs: 610, remember: null });
		assert.deepEqual(argv().at(-1), "today --json");
	});

	it("a failing today leaves the plain marker", async () => {
		fake({}, { refuse: { "--json": "learn: no store" } });
		const id = reviewChat();
		await post({ chatId: id, action: "next" });
		await post({ chatId: id, action: "end" });
		assert.equal(msgs(id).at(-1)!.details!.review, undefined);
	});

	it("a plain practice chat never calls today", async () => {
		fake();
		const id = newChat();
		await post({ chatId: id, action: "next" });
		await post({ chatId: id, action: "end" });
		assert.equal(argv().some((l) => l.startsWith("today")), false);
	});
});
