import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, afterEach, beforeEach, describe, it } from "node:test";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "lh-concept-route-"));
process.env.LH_DATA_DIR = root;
const { POST } = await import("../app/api/concepts/route.ts");
const { chatStore } = await import("../src/store/chats.ts");
const { setConceptEngine, setConceptTimeoutMs, resetConceptState } = await import("../src/server/concept-deck.ts");
const { GRADE_ITEM_SYSTEM_PROMPT } = await import("../src/agent/concept-items.ts");
const { pendingConceptOf, ungradedConceptsOf, consecutiveGradeFailures, PAUSED_LINE, REWRITE_LINE, newConceptPose, newConceptResult, newCardContextMarker } = await import("../src/core/index.ts");

const TODAY = fs.readFileSync(path.join(import.meta.dirname, "fixtures", "learn", "today.json"), "utf-8").replace(/\s*\n\s*/g, " ");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lh-concept-fake-"));
const argvLog = path.join(dir, "argv.log");
const cmd = path.join(dir, "fake-learn");
const keyOf = (id: string) => `Rule for ${id}: shrink the smaller side because the smaller wall caps the area.`;
const SECRETS = {
	answer: "The smaller wall caps the area, so moving it is the only move that can help.",
	required: ["names the smaller wall as the mover", "says the smaller wall caps the area"],
	hint: "Think about what limits the area.",
	why_not: "Moving the taller wall never raises the cap.",
	exact: "smaller",
};
const item = (iid: string, over: Record<string, unknown> = {}) => ({
	iid,
	concept: "a.one",
	format: "explain",
	tier: "near",
	setup: null,
	code: null,
	lang: null,
	ask: `Which wall moves for ${iid}?`,
	give: ["the wall", "why it helps"],
	answer: SECRETS.answer,
	required: SECRETS.required,
	exact: null,
	options: null,
	why_not: SECRETS.why_not,
	hint: SECRETS.hint,
	verified: null,
	status: "active",
	written: "2026-11-28T00:00:00",
	...over,
});
const EXPLAIN = item("a.one-1");
const PREDICT = item("a.one-2", {
	format: "predict",
	code: "print(min(3, 7))",
	lang: "python",
	exact: "3",
	required: ["3", "min picks the smaller"],
	give: ["the output", "why"],
});
const PICK = item("a.one-3", { format: "pick", exact: "taller", options: ["smaller", "taller", "both", "neither"], required: ["taller"], give: ["one option"] });
const OPEN_OPTS = item("a.one-4", { options: ["smaller", "taller", "both"] });
const card = (id: string, it: unknown = EXPLAIN) => JSON.stringify({ id, title: `Title ${id}`, lane: "l", unit: "u", source: "s", key: keyOf(id), shape: "explain", cue: "near", mode: "recall", left: 3, item: it });

/** `next` and `concept-item` answer from files so a test can change what the CLI would serve. */
function fakeLearn(next: { plain: string; excluding: string }, opts: { gradeFails?: boolean; items?: unknown[] } = {}) {
	fs.writeFileSync(path.join(dir, "next-plain"), next.plain);
	fs.writeFileSync(path.join(dir, "next-ex"), next.excluding);
	fs.writeFileSync(path.join(dir, "items"), JSON.stringify(opts.items ?? [EXPLAIN, PREDICT, PICK, OPEN_OPTS]));
	fs.rmSync(path.join(dir, "grade-fail"), { force: true });
	fs.rmSync(path.join(dir, "grade-refuse"), { force: true });
	if (opts.gradeFails) fs.writeFileSync(path.join(dir, "grade-fail"), "x");
	fs.writeFileSync(
		cmd,
		`#!/bin/sh
printf '%s\\n' "$*" >> "${argvLog}"
case "$1" in
  next) case "$*" in *--exclude*) cat "${dir}/next-ex" ;; *) cat "${dir}/next-plain" ;; esac ;;
  concept-item) node -e 'const l=JSON.parse(require("fs").readFileSync(process.argv[1]));console.log(JSON.stringify(l.find((i)=>i.iid===process.argv[2])))' "${dir}/items" "$2" ;;
  concept) echo "{\\"id\\":\\"$2\\",\\"title\\":\\"Title $2\\",\\"key\\":\\"Rule for $2: shrink the smaller side because the smaller wall caps the area.\\",\\"lane\\":\\"l\\",\\"unit\\":\\"u\\",\\"why\\":\\"Because of the wall.\\",\\"traps\\":[\\"the taller wall moves\\"],\\"example\\":null,\\"his_words\\":\\"my own words\\"}" ;;
  grade) if [ -f "${dir}/grade-refuse" ]; then echo "cannot grade $2: suspended (status retired)" >&2; exit 2; fi; if [ -f "${dir}/grade-fail" ]; then echo 'boom' >&2; exit 2; fi; echo '{"rating":3,"next":"2026-12-01","today":${TODAY}}' ;;
  today) echo '${TODAY}' ;;
  concept-flag) echo '{"ok": true, "voided": true}' ;;
  *) echo '{}' ;;
esac
`,
		{ mode: 0o755 },
	);
	process.env.LH_QUEUE_CMD = cmd;
}
const argv = () => (fs.existsSync(argvLog) ? fs.readFileSync(argvLog, "utf-8").trim().split("\n").filter(Boolean) : []);

const calls = { grade: 0 };
let engineFails = { grade: false };
/** What the grade call answers: one entry per required point. */
let hits: boolean[] = [true, true];
let trap: string | null = null;
let missClass = "structural";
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
			const system = String(context.messages[0]!.content);
			assert.equal(system, GRADE_ITEM_SYSTEM_PROMPT, "the only model call is the item grade");
			calls.grade++;
			if (engineFails.grade) return failing();
			return reply(JSON.stringify({ points: hits.map((hit) => ({ hit, note: "n" })), trap, said: trap ? "move the smaller wall" : null, class: trap || hits.some((h) => !h) ? missClass : null, feedback: "Right: the smaller wall caps the area." }));
		},
	} as never;
}

const post = (body: unknown) => POST(new Request("http://x/api/concepts", { method: "POST", body: JSON.stringify(body) }));
const json = async (body: unknown) => (await post(body)).json() as Promise<Record<string, any>>;
const newChat = () => chatStore.createChat("review", "practice").id;
const msgs = (id: string) => chatStore.getChat(id)!.messages as never[];
const lastOf = <T>(id: string) => msgs(id).at(-1) as unknown as T;
const DONE = JSON.stringify({ done: true });
const gradeLine = () => argv().find((l) => l.startsWith("grade a.one"))!;

beforeEach(() => {
	fs.rmSync(argvLog, { force: true });
	calls.grade = 0;
	engineFails = { grade: false };
	hits = [true, true];
	trap = null;
	missClass = "structural";
	resetConceptState("all");
	setConceptEngine(engine());
	setConceptTimeoutMs(500);
});
afterEach(() => {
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
const start = async (it: unknown = EXPLAIN) => {
	fakeLearn({ plain: card("a.one", it), excluding: DONE });
	const id = newChat();
	return { id, first: await json({ chatId: id, action: "next" }) };
};

describe("/api/concepts", () => {
	it("a grade after a step-out passes the time away to the CLI (spec learning 2026-11-29 §5.7)", async () => {
		const { id, first } = await start();
		const T = Date.now() - 600_000;
		const prev = { pose: first.pose, answer: "x", conf: 50, secs: 30, hints: 0, failures: 0, graded: { outcome: "wrong", rating: 1, feedback: "f", miss: null, key: "k", title: "t" } };
		const [pose] = msgs(id) as unknown as { timestamp: number }[];
		chatStore.saveMessages(id, [
			{ ...newConceptPose("prev1", first.pose), timestamp: T },
			{ ...newConceptResult("prev1", prev as never), timestamp: T + 5_000 },
			{ ...newCardContextMarker("concepts", prev as never, "explain"), timestamp: T + 10_000 },
			{ ...pose!, timestamp: T + 130_000 },
		] as never);
		await answer(id, first.toolCallId);
		assert.match(gradeLine(), / --away=120(\s|$)/);
	});

	it("a grade with no step-out passes no --away", async () => {
		const { id, first } = await start();
		await answer(id, first.toolCallId);
		assert.doesNotMatch(gradeLine(), /--away/);
	});

	it("next poses the item without answer fields", async () => {
		const { id, first } = await start(PREDICT);
		const wire = JSON.stringify(first) + JSON.stringify(msgs(id));
		for (const secret of [keyOf("a.one"), SECRETS.answer, SECRETS.required[0]!, SECRETS.hint, SECRETS.why_not, "min picks the smaller"]) assert.ok(!wire.includes(secret), secret);
		for (const field of ['"answer"', '"required"', '"exact"', '"why_not"', '"hint"']) assert.ok(!wire.includes(field), field);
		assert.deepEqual(Object.keys(first.pose).sort(), ["code", "cue", "format", "give", "hintAvailable", "id", "iid", "lang", "mode", "probe"]);
		assert.equal(first.pose.probe, PREDICT.ask);
		assert.equal(first.pose.hintAvailable, true);
		assert.equal(first.pose.iid, "a.one-2");
		assert.equal(pendingConceptOf(msgs(id))?.toolCallId, first.toolCallId);
	});

	it("a paused deck serves nothing and says why", async () => {
		const paused = JSON.stringify({ done: true, paused: true });
		fakeLearn({ plain: paused, excluding: paused });
		const id = newChat();
		const res = await json({ chatId: id, action: "next" });
		assert.deepEqual(res, { end: null, notice: "Concepts paused · rewrite in progress" });
		assert.equal(res.notice, REWRITE_LINE);
		assert.equal(msgs(id).length, 0);
	});

	it("a v1 concept with item null is skipped", async () => {
		fakeLearn({ plain: card("a.v1", null), excluding: card("a.one") });
		const id = newChat();
		const res = await json({ chatId: id, action: "next" });
		assert.equal(res.pose.id, "a.one");
		assert.ok(argv().includes("next --exclude a.v1"));
		assert.equal(calls.grade, 0);
	});

	it("only v1 concepts left ends the deck as when nothing is due", async () => {
		fakeLearn({ plain: card("a.v1", null), excluding: DONE });
		const id = newChat();
		assert.deepEqual(await json({ chatId: id, action: "next" }), { end: null });
	});

	it("pick shows shuffled options in the pose, kept across a reload", async () => {
		const { id, first } = await start(PICK);
		assert.deepEqual([...first.pose.options].sort(), [...PICK.options!].sort());
		assert.equal(first.pose.hasOptions, undefined);
		const again = await json({ chatId: id, action: "next" });
		assert.deepEqual(again.pose.options, first.pose.options);
		assert.deepEqual(pendingConceptOf(msgs(id))?.pose.options, first.pose.options);
	});

	it("pick answer grades by script with no model call", async () => {
		const { id, first } = await start(PICK);
		const out = await answer(id, first.toolCallId, { answer: "taller" });
		assert.equal(out.graded, true);
		assert.equal(calls.grade, 0);
		const line = gradeLine();
		assert.match(line, /--outcome solved --hints 0 --conf 50 --secs 40/);
		assert.match(line, /--grader app:script/);
		assert.ok(!/--miss/.test(line));
		assert.match(line, /--iid a\.one-3 --format pick/);
		assert.match(line, /--points \[\{"point":"taller","hit":true,"note":""\}\]/);
		const wrongId = newChat();
		fakeLearn({ plain: card("a.one", PICK), excluding: DONE });
		const w = await json({ chatId: wrongId, action: "next" });
		await answer(wrongId, w.toolCallId, { answer: "smaller" });
		const wrong = argv().filter((l) => l.startsWith("grade a.one")).at(-1)!;
		assert.match(wrong, /--outcome wrong/);
		assert.match(wrong, /--miss=discrimination: taller/);
		assert.equal(calls.grade, 0);
	});

	it("predict exact right with the reason missed is solved_with_hints, one model call", async () => {
		hits = [true, false];
		const { id, first } = await start(PREDICT);
		await answer(id, first.toolCallId, { answer: "It prints 3" });
		assert.equal(calls.grade, 1);
		const line = gradeLine();
		assert.match(line, /--outcome solved_with_hints/);
		assert.match(line, /--grader app:sonnet:g6/);
		assert.match(line, /--miss=structural: min picks the smaller/);
	});

	it("predict exact wrong by script and by model, reason right is solved_with_hints", async () => {
		hits = [false, true];
		const { id, first } = await start(PREDICT);
		await answer(id, first.toolCallId, { answer: "It prints 7 because min picks the smaller" });
		const line = gradeLine();
		assert.match(line, /--outcome solved_with_hints/);
		assert.match(line, /"point":"3","hit":false/);
		assert.match(line, /--miss=structural: 3/);
	});

	it("predict: when the script says no, the model's point 0 decides; a script yes stays yes", async () => {
		hits = [true, true];
		const b = await start(PREDICT);
		await answer(b.id, b.first.toolCallId, { answer: "It prints the minimum value" });
		const line = argv().filter((l) => l.startsWith("grade a.one")).at(-1)!;
		assert.match(line, /--outcome solved /);
		assert.match(line, /"point":"3","hit":true/);
		hits = [false, true];
		const c = await start(PREDICT);
		await answer(c.id, c.first.toolCallId, { answer: "3, because min picks the smaller" });
		assert.match(argv().filter((l) => l.startsWith("grade a.one")).at(-1)!, /--outcome solved .*"point":"3","hit":true/);
	});

	it("marks a model-decided point 0 with model: and +m0 only when the script said no and the model yes", async () => {
		const list = item("a.one-7", { format: "predict", exact: "[5,4,2]", required: ["[5,4,2]", "reason"], give: ["the list", "why"], code: "print(x)" });
		hits = [true, true];
		const u = await start(list);
		await answer(u.id, u.first.toolCallId, { answer: "[5, 4, 2] because of the order" });
		let line = gradeLine();
		assert.match(line, /--outcome solved /);
		assert.match(line, /"point":"\[5,4,2\]","hit":true,"note":"model: n"/);
		assert.match(line, /--grader app:sonnet:g6 /);
		const w = await start(PREDICT);
		await answer(w.id, w.first.toolCallId, { answer: "It prints the minimum value" });
		line = argv().filter((l) => l.startsWith("grade a.one")).at(-1)!;
		assert.match(line, /--grader app:sonnet:g6\+m0 /);
		assert.match(line, /"point":"3","hit":true,"note":"model: n"/);
		const y = await start(PREDICT);
		await answer(y.id, y.first.toolCallId, { answer: "3 because min" });
		line = argv().filter((l) => l.startsWith("grade a.one")).at(-1)!;
		assert.match(line, /--grader app:sonnet:g6 /);
		assert.match(line, /"point":"3","hit":true,"note":"n"/);
	});

	it("a multi-token exact the model rejects is a miss", async () => {
		const list = item("a.one-8", { format: "predict", exact: "O(n)", required: ["O(n)"], give: ["the cost"], code: "f()" });
		hits = [false];
		const { id, first } = await start(list);
		await answer(id, first.toolCallId, { answer: "O(n^2)" });
		assert.equal(calls.grade, 1);
		assert.match(gradeLine(), /--outcome wrong .*"hit":false,"note":"model: n"/);
		assert.ok(!/\+m0/.test(gradeLine()));
	});

	it("predict exact wrong and reason wrong is wrong", async () => {
		hits = [false, false];
		missClass = "cue";
		const { id, first } = await start(PREDICT);
		await answer(id, first.toolCallId, { answer: "7" });
		assert.match(gradeLine(), /--outcome wrong/);
		assert.match(gradeLine(), /--miss=cue: 3/);
	});

	it("predict with one point is script-graded when the script says yes, the model decides when it says no", async () => {
		const solo = item("a.one-5", { format: "predict", exact: "3", required: ["3"], give: ["the output"], code: "print(3)" });
		const { id, first } = await start(solo);
		await answer(id, first.toolCallId, { answer: "3" });
		assert.equal(calls.grade, 0);
		assert.match(gradeLine(), /--outcome solved .*--grader app:script/);
		assert.ok(!/--miss/.test(gradeLine()));
		hits = [false];
		const w = await start(solo);
		await answer(w.id, w.first.toolCallId, { answer: "4" });
		assert.equal(calls.grade, 1);
		assert.match(argv().filter((l) => l.startsWith("grade a.one")).at(-1)!, /--outcome wrong .*--miss=structural: 3/);
		hits = [true];
		const m = await start(solo);
		await answer(m.id, m.first.toolCallId, { answer: "the output is the minimum of the two" });
		assert.equal(calls.grade, 2);
		assert.match(argv().filter((l) => l.startsWith("grade a.one")).at(-1)!, /--outcome solved /);
	});

	it("explain grades by points and passes --points, --iid, --format and the audit fields", async () => {
		const { id, first } = await start();
		const out = await answer(id, first.toolCallId, { answer: "--starts with a dash" });
		assert.equal(out.graded, true);
		assert.ok(out.today);
		assert.equal(calls.grade, 1);
		const line = gradeLine();
		assert.match(line, /--json --outcome solved --hints 0 --conf 50 --secs 40 --cue near --mode recall/);
		assert.match(line, /--probe=Which wall moves for a\.one-1/);
		assert.match(line, /--grader app:sonnet:g6/);
		assert.match(line, /--iid a\.one-1 --format explain/);
		assert.match(line, /--answer=--starts with a dash/);
		assert.match(line, /--feedback=Right/);
		assert.match(line, /--points \[\{"point":"names the smaller wall as the mover","hit":true,"note":"n"\},\{"point":"says the smaller wall caps the area","hit":true,"note":"n"\}\]/);
		assert.ok(!/--target/.test(line));
		const graded = (lastOf<{ details: { graded: Record<string, any> } }>(id)).details.graded;
		assert.equal(graded.points.length, 2);
		assert.equal(graded.modelAnswer, SECRETS.answer);
		assert.equal(graded.why, "Because of the wall.");
		assert.equal(graded.hisWords, "my own words");
	});

	it("explain with a stated trap is wrong", async () => {
		trap = "the taller wall moves";
		missClass = "discrimination";
		const { id, first } = await start();
		await answer(id, first.toolCallId);
		assert.match(gradeLine(), /--outcome wrong/);
		assert.match(gradeLine(), /--miss=discrimination: the taller wall moves/);
	});

	it("keeps the answer when the grader fails, and r retries once", async () => {
		const { id, first } = await start();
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
		const { id, first } = await start();
		engineFails.grade = true;
		await answer(id, first.toolCallId);
		const retry = await json({ chatId: id, action: "retry", toolCallId: first.toolCallId });
		assert.equal(retry.paused, true);
		assert.equal(ungradedConceptsOf(msgs(id))[0]!.details.failures, 2);
		assert.equal(consecutiveGradeFailures(msgs(id)), 0, "the closing marker resets the run");
		const last = lastOf<{ customType: string; details: { notice: string } }>(id);
		assert.equal(last.customType, "flash-end");
		assert.equal(last.details.notice, PAUSED_LINE);
		assert.equal((await json({ chatId: id, action: "retry", toolCallId: first.toolCallId })).error, "already retried");

		engineFails.grade = false;
		fakeLearn({ plain: card("a.two"), excluding: DONE });
		fs.rmSync(argvLog, { force: true });
		const second = await json({ chatId: id, action: "next" });
		assert.equal(second.pose.id, "a.two");
		const lines = argv();
		assert.ok(lines.findIndex((l) => l.startsWith("grade a.one")) >= 0);
		assert.ok(lines.findIndex((l) => l.startsWith("grade a.one")) < lines.findIndex((l) => l === "next"));
		assert.equal(ungradedConceptsOf(msgs(id)).length, 0);
	});

	it("a failed first start still pauses when the saved answer cannot be graded again", async () => {
		const { id, first } = await start();
		engineFails.grade = true;
		await answer(id, first.toolCallId);
		assert.equal((await json({ chatId: id, action: "next" })).paused, true);
	});

	it("a refused grade (suspended or retired concept) ends the saved answer and the deck goes on", async () => {
		const { id, first } = await start();
		engineFails.grade = true;
		await answer(id, first.toolCallId);
		assert.equal(ungradedConceptsOf(msgs(id)).length, 1);
		engineFails.grade = false;
		fakeLearn({ plain: card("a.two"), excluding: DONE }, {});
		fs.writeFileSync(path.join(dir, "grade-refuse"), "x");
		const second = await json({ chatId: id, action: "next" });
		assert.equal(second.pose?.id, "a.two");
		assert.equal(ungradedConceptsOf(msgs(id)).length, 0);
		const result = msgs(id).find((m) => (m as { toolCallId?: string }).toolCallId === first.toolCallId && (m as { role: string }).role === "toolResult") as unknown as { details: { ended?: boolean } };
		assert.equal(result.details.ended, true);
	});

	it("sends the posed item's tier as the cue", async () => {
		const varied = item("a.one-6", { tier: "varied" });
		const { id, first } = await start(varied);
		await answer(id, first.toolCallId);
		assert.match(gradeLine(), /--cue varied /);
	});

	it("surrender shows every required point as missed with the model answer", async () => {
		const { id, first } = await start();
		await json({ chatId: id, action: "surrender", toolCallId: first.toolCallId, secs: 5 });
		const g = lastOf<{ details: { graded: { points: { point: string; hit: boolean }[]; modelAnswer: string } } }>(id).details.graded;
		assert.deepEqual(g.points.map((p) => [p.point, p.hit]), SECRETS.required.map((r) => [r, false]));
		assert.equal(g.modelAnswer, SECRETS.answer);
	});

	it("surrender grades surrendered with no model call", async () => {
		const { id, first } = await start();
		const out = await json({ chatId: id, action: "surrender", toolCallId: first.toolCallId, secs: 12 });
		assert.equal(out.graded, true);
		assert.equal(calls.grade, 0);
		const line = gradeLine();
		assert.match(line, /--outcome surrendered --hints 0 --conf 0 --secs 12/);
		assert.match(line, /--grader app:surrender/);
		assert.match(line, /--iid a\.one-1 --format explain/);
		assert.ok(!/--points/.test(line));
		assert.equal(lastOf<{ details: { graded: { modelAnswer: string } } }>(id).details.graded.modelAnswer, SECRETS.answer);
	});

	it("hint is served from the held item, kept in the record, and sets hints 1", async () => {
		const { id, first } = await start();
		const h1 = await json({ chatId: id, action: "hint", toolCallId: first.toolCallId });
		const h2 = await json({ chatId: id, action: "hint", toolCallId: first.toolCallId });
		assert.equal(h1.hint, SECRETS.hint);
		assert.equal(h2.hint, h1.hint);
		assert.equal(pendingConceptOf(msgs(id))?.pose.hint, h1.hint);
		await answer(id, first.toolCallId);
		assert.match(gradeLine(), /--hints 1/);
	});

	it("an item without a hint has none to give", async () => {
		const { id, first } = await start(item("a.one-6", { hint: null }));
		assert.equal(first.pose.hintAvailable, false);
		assert.equal((await json({ chatId: id, action: "hint", toolCallId: first.toolCallId })).error, "hint unavailable");
	});

	it("options action reveals shuffled options and sets hints", async () => {
		const { id, first } = await start(OPEN_OPTS);
		assert.equal(first.pose.hasOptions, true);
		assert.equal(first.pose.options, undefined);
		assert.ok(!JSON.stringify(msgs(id)).includes('"taller"'));
		const r = await json({ chatId: id, action: "options", toolCallId: first.toolCallId });
		assert.deepEqual([...r.options].sort(), [...OPEN_OPTS.options!].sort());
		assert.deepEqual(pendingConceptOf(msgs(id))?.pose.options, r.options);
		assert.deepEqual((await json({ chatId: id, action: "options", toolCallId: first.toolCallId })).options, r.options);
		await answer(id, first.toolCallId, { answer: "smaller" });
		assert.match(gradeLine(), /--hints 1/);
	});

	it("an open item answered from revealed options is a pick: solved with hints by script, or wrong", async () => {
		const exactOpts = item("a.one-7", { options: ["smaller", "taller", "both"], exact: "smaller" });
		const { id, first } = await start(exactOpts);
		await json({ chatId: id, action: "options", toolCallId: first.toolCallId });
		await answer(id, first.toolCallId, { answer: "smaller" });
		assert.equal(calls.grade, 0);
		assert.match(gradeLine(), /--outcome solved_with_hints --hints 1 .*--grader app:script/);
		assert.ok(!/--miss/.test(gradeLine()), "a right pick has no miss");
		const w = await start(exactOpts);
		await json({ chatId: w.id, action: "options", toolCallId: w.first.toolCallId });
		await answer(w.id, w.first.toolCallId, { answer: "taller" });
		const line = argv().filter((l) => l.startsWith("grade a.one")).at(-1)!;
		assert.match(line, /--outcome wrong .*--miss=discrimination: /);
		assert.equal(calls.grade, 0);
	});

	it("options on an item without them is refused", async () => {
		const { id, first } = await start();
		assert.equal((await json({ chatId: id, action: "options", toolCallId: first.toolCallId })).error, "no options");
	});

	it("after a server restart the concept and item are re-read, nothing is re-derived", async () => {
		const { id, first } = await start();
		resetConceptState("restart");
		assert.equal((await json({ chatId: id, action: "hint", toolCallId: first.toolCallId })).hint, SECRETS.hint);
		resetConceptState("restart");
		const out = await answer(id, first.toolCallId);
		assert.equal(out.graded, true);
		assert.ok(argv().includes("concept a.one --json"));
		assert.ok(argv().includes("concept-item a.one-1 --json"));
		assert.match(gradeLine(), /--outcome solved/);
	});

	it("flag passes reason and iid, and needs a reason", async () => {
		const { id, first } = await start();
		assert.equal((await json({ chatId: id, action: "flag", toolCallId: first.toolCallId, reason: "unclear" })).error, "no graded card to flag");
		await answer(id, first.toolCallId);
		assert.equal((await json({ chatId: id, action: "flag", toolCallId: first.toolCallId, reason: "bogus" })).error, "bad reason");
		assert.deepEqual(await json({ chatId: id, action: "flag", toolCallId: first.toolCallId, reason: "key-wrong", note: "key was off" }), { ok: true, voided: true });
		assert.ok(argv().includes("concept-flag a.one --reason key-wrong --iid a.one-1 --note=key was off"));
		const d = lastOf<{ details: { flagged: boolean; voided: boolean } }>(id).details;
		assert.deepEqual([d.flagged, d.voided], [true, true]);
		await json({ chatId: id, action: "flag", toolCallId: first.toolCallId, reason: "missed" });
		assert.ok(argv().includes("concept-flag a.one --reason missed --iid a.one-1"));
	});

	it("next with nothing due ends the run with the closing marker", async () => {
		fakeLearn({ plain: DONE, excluding: DONE });
		const id = newChat();
		assert.deepEqual(await json({ chatId: id, action: "next" }), { end: null });
	});
});
