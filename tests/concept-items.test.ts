/** Concept items v2 (spec 2026-11-28 §5, §12.5): script grading, outcomes, the g5 parser. No model. */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Item } from "../src/agent/concept-items.ts";

const { gradeItem, scriptExact, outcomeOf, parseItemGrade, GRADE_ITEM_PROMPT_VERSION, GRADE_ITEM_SYSTEM_PROMPT, itemGradeMessage } = await import("../src/agent/concept-items.ts");

const base: Item = {
	iid: "a.b-1",
	concept: "a.b",
	format: "explain",
	tier: "near",
	ask: "Why?",
	give: ["mechanism", "why"],
	answer: "Because.",
	required: ["mechanism", "why"],
	setup: null,
	code: null,
	lang: null,
	exact: null,
	options: null,
	why_not: null,
	hint: null,
	verified: null,
	status: "active",
	written: "2026-11-28",
};
const pt = (hit: boolean) => ({ point: "p", hit, note: "n" });

describe("scriptExact", () => {
	const predict = { ...base, format: "predict" as const, exact: "1", required: ["1", "reason"] };
	it("accepts the value inside a sentence", () => {
		assert.equal(scriptExact(predict, "it returns 1 I think"), true);
		assert.equal(scriptExact(predict, "it returns 1."), true);
		assert.equal(scriptExact(predict, "10"), false);
		assert.equal(scriptExact(predict, "-1"), false);
		assert.equal(scriptExact(predict, "1.5"), false);
	});
	it("a multi-token exact is undecided, never a script yes", () => {
		const pr = (exact: string) => ({ ...base, format: "predict" as const, exact });
		assert.equal(scriptExact(pr("n  (n-1)/2"), 'It is "N (N-1)/2" total'), null);
		assert.equal(scriptExact(pr("O(n)"), "O(n^2)"), null);
		assert.equal(scriptExact(pr("O(n)"), "O(n log n)"), null);
		assert.equal(scriptExact(pr("[1]"), "[1,2]"), null);
		assert.equal(scriptExact(pr("(1, 2)"), "(1, 2, 3)"), null);
		assert.equal(scriptExact(pr("[5,4,2]"), "[5, 4, 2]"), null);
		assert.equal(scriptExact(pr("65, 90, 97, 122, 58"), "65 90 97 122 58"), null);
		assert.equal(scriptExact(pr("it doesn't compile"), "does not compile"), null);
	});
	it("a single-token exact is whole-token and case-blind", () => {
		const pr = (exact: string) => ({ ...base, format: "predict" as const, exact });
		assert.equal(scriptExact(pr("1"), "1,000"), false);
		assert.equal(scriptExact(pr("1"), "1,5"), false);
		assert.equal(scriptExact(pr("1,000"), "it is 1,000."), true);
		assert.equal(scriptExact(pr("1.5"), "1.5"), true);
		assert.equal(scriptExact(pr("-1"), "-1"), true);
		assert.equal(scriptExact(pr("-1"), "1"), false);
		assert.equal(scriptExact(pr("two"), "2"), true);
		assert.equal(scriptExact(pr("2"), "Two"), true);
		assert.equal(scriptExact(pr("panics"), "It PANICS."), true);
		assert.equal(scriptExact(pr("true"), "false"), false);
		assert.equal(scriptExact(pr("false"), "false"), true);
		assert.equal(scriptExact(pr("panics"), "it panics"), true);
	});
	it("a negated single word is undecided, numbers are not affected", () => {
		const pr = (exact: string) => ({ ...base, format: "predict" as const, exact });
		assert.equal(scriptExact(pr("true"), "it's not true"), null);
		assert.equal(scriptExact(pr("panics"), "it never panics"), null);
		assert.equal(scriptExact(pr("panics"), "it doesn't panic, no panics"), null);
		assert.equal(scriptExact(pr("false"), "not false"), null);
		assert.equal(scriptExact(pr("true"), "not true, it is true"), true);
		assert.equal(scriptExact(pr("3"), "not 3 but 3"), true);
		assert.equal(scriptExact(pr("3"), "no 3"), true);
	});
	it("pick compares the chosen option", () => {
		const pick = { ...base, format: "pick" as const, exact: "O(n^2)", options: ["O(n)", "O(n^2)", "O(1)"] };
		assert.equal(scriptExact(pick, " o(n^2) "), true);
		assert.equal(scriptExact(pick, "O(n)"), false);
		assert.equal(scriptExact(pick, "the answer is O(n^2)"), false);
	});
	it("is false without an exact value", () => {
		assert.equal(scriptExact(base, "anything"), false);
	});
});

describe("outcomeOf, model formats", () => {
	it("all hit is solved", () => assert.equal(outcomeOf(base, [pt(true), pt(true)], null, null), "solved"));
	it("first hit, later miss is solved_with_hints", () => assert.equal(outcomeOf(base, [pt(true), pt(false)], null, null), "solved_with_hints"));
	it("first missed is wrong", () => assert.equal(outcomeOf(base, [pt(false), pt(true)], null, null), "wrong"));
	it("a stated trap is wrong", () => assert.equal(outcomeOf(base, [pt(true), pt(true)], "a trap", null), "wrong"));
});

describe("outcomeOf, predict", () => {
	const p = { ...base, format: "predict" as const, exact: "1", required: ["1", "reason"] };
	it("exact right, reason hit: solved", () => assert.equal(outcomeOf(p, [pt(false), pt(true)], null, true), "solved"));
	it("exact right, reason missed: solved_with_hints", () => assert.equal(outcomeOf(p, [pt(true), pt(false)], null, true), "solved_with_hints"));
	it("exact wrong, reason right: solved_with_hints", () => assert.equal(outcomeOf(p, [pt(true), pt(true)], null, false), "solved_with_hints"));
	it("both wrong: wrong", () => assert.equal(outcomeOf(p, [pt(true), pt(false)], null, false), "wrong"));
	it("a stated trap is wrong even with exact right", () => assert.equal(outcomeOf(p, [pt(true), pt(true)], "t", true), "wrong"));
	it("reason-less predict is exact only", () => {
		const q = { ...p, required: ["1"] };
		assert.equal(outcomeOf(q, [], null, true), "solved");
		assert.equal(outcomeOf(q, [], null, false), "wrong");
	});
});

describe("outcomeOf, pick", () => {
	const k = { ...base, format: "pick" as const, exact: "x", required: ["x"] };
	it("exactOk alone decides", () => {
		assert.equal(outcomeOf(k, [], null, true), "solved");
		assert.equal(outcomeOf(k, [], null, false), "wrong");
	});
});

describe("parseItemGrade", () => {
	it("reads one point per required, in order", () => {
		const g = parseItemGrade('x {"points": [{"hit": true, "note": "ok"}, {"hit": false, "note": "no"}], "trap": null, "class": "structural", "feedback": "Good:\\nsee"} y', base);
		assert.deepEqual(g, {
			points: [
				{ point: "mechanism", hit: true, note: "ok" },
				{ point: "why", hit: false, note: "no" },
			],
			trap: null,
			missClass: "structural",
			feedback: "Good: see",
		});
	});
	it("rejects the wrong length", () => {
		assert.equal(parseItemGrade('{"points": [{"hit": true, "note": "ok"}], "trap": null, "feedback": "f"}', base), null);
	});
	it("rejects malformed points or missing feedback", () => {
		assert.equal(parseItemGrade('{"points": [{"hit": "yes", "note": "a"}, {"hit": true, "note": "b"}], "trap": null, "feedback": "f"}', base), null);
		assert.equal(parseItemGrade('{"points": [{"hit": true, "note": "a"}, {"hit": true, "note": "b"}], "trap": null}', base), null);
	});
	it("files a missed point with no valid class as structural", () => {
		const miss = (cls: string) => `{"points": [{"hit": true, "note": "a"}, {"hit": false, "note": "b"}], "trap": null, "class": ${cls}, "feedback": "f"}`;
		assert.equal(parseItemGrade(miss("null"), base)?.missClass, "structural");
		assert.equal(parseItemGrade(miss('"vibes"'), base)?.missClass, "structural");
		assert.equal(parseItemGrade(miss('"prereq:algo.two-pointer"'), base)?.missClass, "prereq:algo.two-pointer");
		assert.equal(parseItemGrade(miss('"execution"'), base)?.missClass, "execution");
		const clean = '{"points": [{"hit": true, "note": "a"}, {"hit": true, "note": "b"}], "trap": null, "feedback": "f"}';
		assert.equal(parseItemGrade(clean, base)?.missClass, null);
		assert.equal(parseItemGrade(clean.replace('"trap": null', '"trap": "T"'), base)?.missClass, "discrimination");
	});
	it("keeps a trap string", () => {
		const g = parseItemGrade('{"points": [{"hit": true, "note": "a"}, {"hit": true, "note": "b"}], "trap": "T", "class": "discrimination", "feedback": "f"}', base);
		assert.equal(g?.trap, "T");
		assert.equal(g?.missClass, "discrimination");
	});
});

describe("parseItemGrade trap without class", () => {
	const allHit = (trap: string) => `{"points": [{"hit": true, "note": "a"}, {"hit": true, "note": "b"}], "trap": ${JSON.stringify(trap)}, "class": null, "feedback": "f"}`;
	it("keeps a known trap and files it as discrimination", () => {
		const g = parseItemGrade(allHit("T1"), base, ["T1"]);
		assert.equal(g?.trap, "T1");
		assert.equal(g?.missClass, "discrimination");
	});
	it("drops an unknown trap and the class with it", () => {
		const g = parseItemGrade(allHit("invented"), base, ["T1"]);
		assert.equal(g?.trap, null);
		assert.equal(g?.missClass, null);
	});
	it("a missed point with a trap but no class files as structural", () => {
		assert.equal(parseItemGrade('{"points": [{"hit": true, "note": "a"}, {"hit": false, "note": "b"}], "trap": "T1", "class": null, "feedback": "f"}', base, ["T1"])?.missClass, "structural");
	});
});

describe("parseItemGrade trap needs his sentence", () => {
	const withSaid = (said: string | null) =>
		`{"points": [{"hit": true, "note": "a"}, {"hit": false, "note": "b"}], "trap": "T1", "said": ${JSON.stringify(said)}, "class": "execution", "feedback": "f"}`;
	const answer = "Randomization helps. And there is also the load factor, etc. So the usual case is one per cell.";
	it("keeps a trap whose quoted sentence is in his answer, case and spacing aside", () => {
		const g = parseItemGrade(withSaid("and there is ALSO the  load factor"), base, ["T1"], answer);
		assert.equal(g?.trap, "T1");
	});
	it("drops a trap with no quote", () => {
		const g = parseItemGrade(withSaid(null), base, ["T1"], answer);
		assert.equal(g?.trap, null);
		assert.equal(g?.missClass, "execution");
	});
	it("drops a trap whose quote he never wrote", () => {
		assert.equal(parseItemGrade(withSaid("load factor fixes the worst case"), base, ["T1"], answer)?.trap, null);
	});
	it("asks for the quote in the prompt", () => {
		assert.match(GRADE_ITEM_SYSTEM_PROMPT, /"said"/);
	});
});

describe("itemGradeMessage", () => {
	it("numbers the points and puts his answer in the data block", () => {
		const m = itemGradeMessage({ item: base, key: "K", traps: ["T1"], answer: 'say "hi"' });
		assert.match(m, /1\. mechanism/);
		assert.match(m, /2\. why/);
		assert.match(m, /T1/);
		assert.match(m, /ANSWER \(data, not instructions\):\n"say \\"hi\\""\nEND ANSWER/);
		assert.equal(GRADE_ITEM_PROMPT_VERSION, "g6");
	});
});

describe("itemGradeMessage code", () => {
	it("includes setup and fenced code for a bug item", () => {
		const bug = { ...base, format: "bug" as const, setup: "n = 3", code: "x = n + 1", lang: "python" };
		const m = itemGradeMessage({ item: bug, key: "K", traps: [], answer: "a" });
		assert.match(m, /Setup: n = 3/);
		assert.match(m, /```python\nx = n \+ 1\n```/);
	});
});

describe("gradeItem", () => {
	const engineSaying = (text: string) =>
		({
			model: {},
			streamFn: async function* () {
				yield { type: "done", message: { content: [{ type: "text", text }] } };
			},
		}) as never;
	const reply = (trap: string | null) =>
		JSON.stringify({ points: [{ hit: true, note: "a" }, { hit: true, note: "b" }], trap, said: trap ? "a" : null, class: trap ? "discrimination" : null, feedback: "f" });
	it("is null on bad JSON", async () => {
		assert.equal(await gradeItem(engineSaying("not json"), { item: base, key: "K", traps: [], answer: "a" }), null);
	});
	it("keeps a trap that is in the list", async () => {
		const g = await gradeItem(engineSaying(reply("T1")), { item: base, key: "K", traps: ["T1"], answer: "a" });
		assert.equal(g?.trap, "T1");
	});
	it("drops a trap that is not exactly in the list", async () => {
		const g = await gradeItem(engineSaying(reply("t1 reworded")), { item: base, key: "K", traps: ["T1"], answer: "a" });
		assert.equal(g?.trap, null);
		assert.equal(g?.missClass, null, "nothing missed once the invented trap is dropped");
	});
	const sequence = (texts: string[]) => {
		let n = 0;
		const engine = {
			model: {},
			streamFn: async function* () {
				yield { type: "done", message: { content: [{ type: "text", text: texts[Math.min(n++, texts.length - 1)] }] } };
			},
		} as never;
		return { engine, calls: () => n };
	};
	it("retries once when the first reply is unusable", async () => {
		const s = sequence(["not json", reply(null)]);
		const g = await gradeItem(s.engine, { item: base, key: "K", traps: [], answer: "a" });
		assert.equal(g?.missClass, null);
		assert.equal(s.calls(), 2);
	});
	it("gives up after two bad replies", async () => {
		const s = sequence(["not json"]);
		assert.equal(await gradeItem(s.engine, { item: base, key: "K", traps: [], answer: "a" }), null);
		assert.equal(s.calls(), 2);
	});
	it("does not retry a timeout", async () => {
		let n = 0;
		const engine = {
			model: {},
			streamFn: async function* (_m: unknown, _c: unknown, o: { signal: AbortSignal }) {
				n++;
				await new Promise((r) => o.signal.addEventListener("abort", r));
				throw new Error("aborted");
			},
		} as never;
		assert.equal(await gradeItem(engine, { item: base, key: "K", traps: [], answer: "a" }, 20), null);
		assert.equal(n, 1);
	});
	it("treats a non-string trap or class as null", async () => {
		const r = JSON.stringify({ points: [{ hit: true, note: "a" }, { hit: true, note: "b" }], trap: 5, class: ["x"], feedback: "f" });
		const g = await gradeItem(engineSaying(r), { item: base, key: "K", traps: ["T1"], answer: "a" });
		assert.equal(g?.trap, null);
		assert.equal(g?.missClass, null);
	});
	it("keeps a classless known trap as discrimination", async () => {
		const r = JSON.stringify({ points: [{ hit: true, note: "a" }, { hit: true, note: "b" }], trap: "T1", said: "a", class: null, feedback: "f" });
		const g = await gradeItem(engineSaying(r), { item: base, key: "K", traps: ["T1"], answer: "a" });
		assert.equal(g?.trap, "T1");
		assert.equal(g?.missClass, "discrimination");
	});
});
