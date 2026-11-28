import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	conceptDeckOpen,
	consecutiveGradeFailures,
	needsContinuation,
	newConceptPose,
	newConceptResult,
	newFlashEndMarker,
	pendingConceptOf,
	questionCallsOf,
	revealedConceptOf,
	toLlmMessages,
	ungradedConceptsOf,
	type ConceptPose,
	type LhMessage,
} from "../src/core/index.ts";

const POSE: ConceptPose = { id: "algo.alpha", cue: "near", mode: "recall", probe: "Q?", hintAvailable: true };
const ID = "call_concept_0000000a";
const pose = () => newConceptPose(ID, POSE) as unknown as LhMessage;
const result = (over = {}) => newConceptResult(ID, { pose: POSE, answer: "a", conf: 50, secs: 5, hints: 0, failures: 0, ...over }) as unknown as LhMessage;

describe("concept deck in the record", () => {
	it("a reload restores the pending card, then its reveal", () => {
		assert.equal(pendingConceptOf([pose()])?.toolCallId, ID);
		assert.equal(pendingConceptOf([pose(), result()]), null);
		assert.equal(revealedConceptOf([pose(), result()])?.toolCallId, ID);
		assert.equal(revealedConceptOf([pose(), result(), newFlashEndMarker(1, 1) as never]), null);
	});
	it("never reaches the model and owes no turn", () => {
		assert.deepEqual(toLlmMessages([pose(), result()] as never), []);
		assert.equal(needsContinuation([pose(), result()]), false);
		assert.deepEqual(questionCallsOf([pose()]), []);
	});
	it("tracks ungraded answers and failures in a row until a graded card or the end marker", () => {
		const bad = result({ failures: 1 });
		assert.equal(ungradedConceptsOf([pose(), bad]).length, 1);
		assert.equal(consecutiveGradeFailures([pose(), bad]), 1);
		const graded = result({ graded: { outcome: "solved", rating: 3, feedback: "", miss: null, target: "t", key: "k", title: "T" } });
		assert.equal(consecutiveGradeFailures([pose(), bad, graded]), 0);
		assert.equal(consecutiveGradeFailures([pose(), result({ failures: 2 }), newFlashEndMarker(1, 1) as never]), 0);
	});
	it("a v2 pose and grade carry the item fields and no target", () => {
		const v2: ConceptPose = { ...POSE, iid: "a1", format: "pick", give: ["one option"], options: ["x", "y"] };
		assert.deepEqual(pendingConceptOf([newConceptPose(ID, v2) as unknown as LhMessage])?.pose, v2);
		const graded = { outcome: "solved", rating: 3, feedback: "", miss: null, key: "k", title: "T", points: [{ point: "p", hit: true, note: "" }], modelAnswer: "m", why: "w", hisWords: null } as const;
		assert.equal(consecutiveGradeFailures([pose(), result({ failures: 1 }), result({ graded })]), 0);
		assert.equal(revealedConceptOf([pose(), result({ graded })])?.details.graded?.modelAnswer, "m");
	});
	it("the deck is open after an answer and closed by the end marker", () => {
		assert.equal(conceptDeckOpen([pose(), result()]), true);
		assert.equal(conceptDeckOpen([pose(), result(), newFlashEndMarker(1, 1) as never]), false);
	});
});
