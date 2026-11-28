// The feedback ladder's fields on the teach quizzing tools: a note on his
// previous answer and the rung it came from (learning spec 2026-11-28).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Value } from "typebox/value";
import { quizExampleBody } from "../src/agent/tools.ts";
import {
	explainDisplayInputSchema,
	explainInputObject,
	probeQuizInputSchema,
	quizDisplayInputSchema,
	quizInputObject,
} from "../src/core/question-core.ts";

const teachQuiz = { type: "check", nodeId: "n1", ...quizExampleBody };
const teachExplain = { type: "check", nodeId: "n1", question: "Why?", correctAnswer: "Because." };

describe("feedback and rung on teach quizzing tools", () => {
	it("teach quiz accepts feedback and rung", () => {
		assert.ok(Value.Check(quizInputObject, { ...teachQuiz, feedback: "Right: the seed is the empty prefix.", rung: 0 }));
	});

	it("teach quiz without feedback stays valid", () => {
		assert.ok(Value.Check(quizInputObject, teachQuiz));
	});

	it("rung outside 0-4 is rejected", () => {
		assert.ok(!Value.Check(quizInputObject, { ...teachQuiz, rung: 5 }));
	});

	it("display parse keeps feedback and rung", () => {
		const clean = Value.Clean(quizDisplayInputSchema, structuredClone({ ...teachQuiz, feedback: "x", rung: 2 })) as Record<string, unknown>;
		assert.equal(clean.feedback, "x");
		assert.equal(clean.rung, 2);
	});

	it("teach explain accepts feedback and rung, and its display parse keeps them", () => {
		assert.ok(Value.Check(explainInputObject, { ...teachExplain, feedback: "x", rung: 1 }));
		assert.ok(Value.Check(explainInputObject, teachExplain));
		const clean = Value.Clean(explainDisplayInputSchema, structuredClone({ ...teachExplain, feedback: "x", rung: 1 })) as Record<string, unknown>;
		assert.equal(clean.feedback, "x");
		assert.equal(clean.rung, 1);
	});

	it("probe quiz schema has no feedback", () => {
		assert.equal("feedback" in probeQuizInputSchema.properties, false);
	});
});
