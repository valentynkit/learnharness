// One name per thing, every mode (spec 2026-11-28 coherent UX §4.3, §7a).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CONFIDENT_ERROR_AT, GLOSSARY, MODE, NEXT, VERDICT, sureText } from "../src/core/glossary.ts";

describe("glossary", () => {
	it("pins the names", () => {
		assert.deepEqual(GLOSSARY, {
			dontKnow: "Don't know", showOptions: "Show options", yourPick: "Your pick", yourAnswer: "Your answer",
			yourThinking: "Your thinking", key: "Key", wholeIdea: "Whole idea", why: "Why", modelSolution: "Model solution", modelAnswer: "Model answer",
			onYourAnswer: "On your answer", note: "Note", requiredPoints: "Required points", give: "Give", confidence: "Confidence",
			details: "Details", submit: "submit", newline: "newline", submitAnswer: "Submit answer", problemDismissed: "Problem dismissed.",
			skipped: "skipped", miss: "Miss", askedAbout: "Asked about", whyNot: "Why not", yourWords: "Your words", retry: "Retry", hint: "Hint",
			explain: "explain", onEmpty: "↵ on empty", back: "↵ on empty to go back", wrongIdea: "wrong idea",
		});
	});
	it("pins the way-back labels (spec learning 2026-11-29 step out and back §5.1)", () => {
		assert.deepEqual(NEXT, {
			problemCards: "Next problem card", conceptCards: "Next concept card", quiz: "Next quiz item",
			practice: "Next problem", startConcepts: "Start concept cards", finishReview: "Finish review",
		});
	});
	it("pins verdict words and tones", () => {
		assert.deepEqual(VERDICT, {
			right: { word: "Right", tone: "good" }, partly: { word: "Partly", tone: "help" }, missed: { word: "Missed", tone: "miss" },
			dontKnow: { word: "Don't know", tone: "neutral" }, guess: { word: "Your guess", tone: "neutral" },
		});
	});
	it("pins mode names, calibration and the threshold", () => {
		assert.deepEqual(MODE, { learn: "Learn", practice: "Practice", quiz: "Quiz", review: "Review", problemCards: "Problem cards", conceptCards: "Concept cards" });
		assert.equal(sureText(90), "you were 90% sure");
		assert.equal(CONFIDENT_ERROR_AT, 80);
	});
});
