// One context marker for both decks (spec learning 2026-11-29 step out and back §5.5).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isCardContext, newCardContextMarker } from "../src/core/card-context.ts";
import { newConceptPose, newConceptResult, type ConceptResultDetails } from "../src/core/concept.ts";
import { newFlashPose, newFlashResult, type FlashResultDetails } from "../src/core/flash.ts";
import { inputAppends, parseChatInput } from "../src/core/input-events.ts";
import { resumeOf } from "../src/core/resume.ts";
import type { LhMessage } from "../src/core/native-messages.ts";

const ITEM = { token: "p1:pattern:0:7", gist: "Sliding window", phrasing: "What moves?", kind: "pattern", recall: true, multi: false, options: [{ n: 1, text: "a" }, { n: 2, text: "b" }], minutes: 3 };
const FLASH = { item: ITEM, answer: { correct: false, recalled: false, key: ["a"], why: "w", rebuttal: "r", title: "T", rating: 1, recall: "wrong", fade: false }, picks: [2], dontKnow: false, conf: 90, secs: 12, recall: "the right wall", recallWhy: "wrong wall", confRecall: 80 } as unknown as FlashResultDetails;

const concept = (over: Partial<ConceptResultDetails> = {}): ConceptResultDetails => ({
	pose: { id: "algo.complement", cue: "near", mode: "recall", probe: "Count pairs summing to target in one pass.", hintAvailable: false, iid: "i1", format: "explain", give: ["what the map holds", "why lookup comes before insert"] },
	answer: "a set of seen values",
	conf: 85,
	secs: 70,
	hints: 0,
	failures: 0,
	graded: {
		outcome: "wrong", rating: 1, feedback: "f", miss: "structural: lookup order", key: "Map value to count; look up target - x before inserting x.", title: "Complement lookup",
		points: [{ point: "value to count", hit: false, note: "you said a set" }, { point: "lookup before insert", hit: true, note: "" }],
		modelAnswer: "A map from value to count; look up target - x, then insert x.", why: "Inserting first pairs x with itself.",
	},
	note: "Next time: say what the map stores.",
	...over,
});

describe("newCardContextMarker", () => {
	it("problems: the same lines the flash marker wrote", () => {
		const m = newCardContextMarker("problems", FLASH, "explain");
		assert.equal(m.content, "Flash card: Sliding window\nPhrasing: What moves?\nOptions:\n1. a\n2. b\nKey: a\nWhy: w\nRebuttal: r\nHis picks: 2\nHis recall: the right wall\nRecall verdict: wrong wall\nConfidence: 90\nRecall confidence: 80\nSeconds: 12\nHe asks you to explain this card.");
		assert.equal(newCardContextMarker("problems", FLASH, "code").content, "Flash card: Sliding window\nPhrasing: What moves?\nOptions:\n1. a\n2. b\nKey: a\nWhy: w\nRebuttal: r\nHis picks: 2\nHis recall: the right wall\nRecall verdict: wrong wall\nConfidence: 90\nRecall confidence: 80\nSeconds: 12\nProblem: p1\nNo crate source was found for this card.\nHe asks to see the code for this card.");
		assert.equal(m.customType, "card-context");
		assert.deepEqual(m.details, { deck: "problems", ask: "explain" });
		assert.equal(m.display, false);
	});

	it("concepts: the whole card, his answer and each point's verdict", () => {
		const lines = String(newCardContextMarker("concepts", concept(), "explain").content).split("\n");
		for (const l of [
			"Concept card: Complement lookup (algo.complement)",
			"Format: explain",
			"Ask: Count pairs summing to target in one pass.",
			"Give: what the map holds",
			"Give: why lookup comes before insert",
			"His answer: a set of seen values",
			"Confidence: 85",
			"Hints: 0",
			"Outcome: wrong · Again",
			"[missed] value to count: you said a set",
			"[hit] lookup before insert",
			"Model answer: A map from value to count; look up target - x, then insert x.",
			"Key: Map value to count; look up target - x before inserting x.",
			"Why: Inserting first pairs x with itself.",
			"Note: Next time: say what the map stores.",
		]) assert.ok(lines.includes(l), `missing: ${l}\n${lines.join("\n")}`);
		assert.equal(lines.at(-1), "He asks you to explain this card.");
	});

	it("concepts: code is fenced with its language; a surrender says so", () => {
		const d = concept({ pose: { ...concept().pose, format: "predict", setup: "Given:", code: "let x = 1;", lang: "rust" }, surrendered: true, answer: "" });
		const text = String(newCardContextMarker("concepts", d, "explain").content);
		assert.match(text, /Setup: Given:\n```rust\nlet x = 1;\n```/);
		assert.match(text, /He said he did not know\./);
	});

	it("isCardContext reads both the new and the legacy marker", () => {
		assert.ok(isCardContext(newCardContextMarker("problems", FLASH, "explain")));
		assert.ok(isCardContext({ role: "custom", customType: "flash-context" } as unknown as LhMessage));
		assert.ok(!isCardContext({ role: "custom", customType: "flash-end" } as unknown as LhMessage));
	});
});

describe("card-context input", () => {
	const record = (messages: LhMessage[]) => ({ messages }) as never;
	const conceptRecord = (d: ConceptResultDetails) => record([newConceptPose("cc1", d.pose), newConceptResult("cc1", d)]);

	it("a legacy flash-context input parses as problems", () => {
		assert.deepEqual(parseChatInput({ type: "flash-context", toolCallId: "x", ask: "explain" }), { type: "card-context", deck: "problems", toolCallId: "x", ask: "explain" });
	});

	it("concepts accept explain only", () => {
		assert.throws(() => parseChatInput({ type: "card-context", deck: "concepts", toolCallId: "x", ask: "similar" }), /explain/);
		assert.throws(() => parseChatInput({ type: "card-context", deck: "decks", toolCallId: "x", ask: "explain" }), /deck/);
	});

	it("a graded concept card gets its marker; ungraded and ended cards are refused", () => {
		const input = { type: "card-context", deck: "concepts", toolCallId: "cc1", ask: "explain" } as const;
		const [m] = inputAppends(conceptRecord(concept()), input);
		assert.equal((m as { customType?: string }).customType, "card-context");
		assert.throws(() => inputAppends(conceptRecord(concept({ graded: undefined })), input), /graded/);
		assert.throws(() => inputAppends(conceptRecord(concept({ ended: true })), input), /graded/);
	});

	it("a problem card still gets its marker", () => {
		const pose = newFlashPose(ITEM) as unknown as LhMessage;
		const id = (pose as unknown as { content: { id: string }[] }).content[0]!.id;
		const [m] = inputAppends(record([pose, newFlashResult(id, FLASH) as unknown as LhMessage]), { type: "card-context", deck: "problems", toolCallId: id, ask: "explain" });
		assert.deepEqual((m as { details?: unknown }).details, { deck: "problems", ask: "explain" });
	});

	it("old flash-context record still resumes", () => {
		const pose = newFlashPose(ITEM) as unknown as LhMessage;
		const id = (pose as unknown as { content: { id: string }[] }).content[0]!.id;
		const legacy = { id: "m1", role: "custom", customType: "flash-context", content: "x", display: false, details: { ask: "explain" }, timestamp: 1 } as unknown as LhMessage;
		const reply = { id: "r1", role: "assistant", content: [{ type: "text", text: "t" }], stopReason: "stop", timestamp: 2 } as unknown as LhMessage;
		const r = resumeOf({ messages: [pose, newFlashResult(id, FLASH) as unknown as LhMessage, legacy, reply], today: null, review: false, conceptsEnabled: true, cardOnScreen: false, practiceNextReady: true });
		assert.equal(r?.label, "Next problem card");
	});
});

describe("awayBefore", async () => {
	const { awayBefore } = await import("../src/core/card-context.ts");
	const T = 1_700_000_000_000;
	const at = <M extends LhMessage>(m: M, t: number): M => ({ ...m, timestamp: t });
	const flashCard = (t: number) => {
		const pose = at(newFlashPose(ITEM) as unknown as LhMessage, t);
		const id = (pose as unknown as { content: { id: string }[] }).content[0]!.id;
		return { id, pose, result: at(newFlashResult(id, FLASH) as unknown as LhMessage, t + 5_000) };
	};
	const marker = (t: number) => at(newCardContextMarker("problems", FLASH, "explain"), t) as unknown as LhMessage;

	it("seconds from the first step-out marker after the previous card to the next pose", () => {
		const a = flashCard(T);
		const b = flashCard(T + 375_000);
		const msgs = [a.pose, a.result, marker(T + 15_000), marker(T + 100_000), b.pose];
		assert.equal(awayBefore(msgs, b.id, "problems"), 360);
	});

	it("0 with no step-out, on the first card, or across decks", () => {
		const a = flashCard(T);
		const b = flashCard(T + 60_000);
		assert.equal(awayBefore([a.pose, a.result, b.pose], b.id, "problems"), 0);
		assert.equal(awayBefore([a.pose], a.id, "problems"), 0);
		const c = concept();
		const between = [a.pose, a.result, marker(T + 15_000), at(newConceptPose("cc1", c.pose), T + 20_000), at(newConceptResult("cc1", c), T + 30_000), b.pose];
		assert.equal(awayBefore(between as LhMessage[], b.id, "problems"), 0, "a concept card between them");
	});

	it("concepts: the same measure over concept cards", () => {
		const c = concept();
		const msgs = [at(newConceptPose("c1", c.pose), T), at(newConceptResult("c1", c), T + 5_000), at(newCardContextMarker("concepts", c, "explain"), T + 10_000), at(newConceptPose("c2", c.pose), T + 130_000)];
		assert.equal(awayBefore(msgs as LhMessage[], "c2", "concepts"), 120);
	});
});

describe("card-context on a repeated card", () => {
	it("a problem card asked twice in one chat explains the latest answer", () => {
		const pose = newFlashPose(ITEM) as unknown as LhMessage;
		const id = (pose as unknown as { content: { id: string }[] }).content[0]!.id;
		const older = newFlashResult(id, { ...FLASH, picks: [1] } as FlashResultDetails) as unknown as LhMessage;
		const latest = newFlashResult(id, { ...FLASH, picks: [2] } as FlashResultDetails) as unknown as LhMessage;
		const [m] = inputAppends({ messages: [pose, older, pose, latest] } as never, { type: "card-context", deck: "problems", toolCallId: id, ask: "explain" });
		assert.match(String((m as { content?: unknown }).content), /His picks: 2/);
	});
});
