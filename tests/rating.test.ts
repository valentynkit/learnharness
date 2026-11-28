// Rating meanings, back-in and calibration for the Review reveal (spec 2026-11-28 review reveal).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { backIn, calibration, ratingMeta } from "../src/core/rating.ts";

describe("ratingMeta", () => {
	it("names each rating with its meaning and tone", () => {
		assert.deepEqual(ratingMeta(1), { word: "Again", meaning: "missed", tone: "again" });
		assert.deepEqual(ratingMeta(2), { word: "Hard", meaning: "right, with gaps", tone: "hard" });
		assert.deepEqual(ratingMeta(3), { word: "Good", meaning: "right", tone: "good" });
		assert.deepEqual(ratingMeta(4), { word: "Easy", meaning: "right, fast and sure", tone: "easy" });
	});
	it("falls back for an unknown rating", () => {
		assert.deepEqual(ratingMeta(7), { word: "Rating 7", meaning: "", tone: "none" });
	});
});

describe("backIn", () => {
	const now = new Date(2026, 10, 28, 15, 0);
	it("counts local calendar days", () => {
		assert.equal(backIn(new Date(2026, 10, 28, 23, 0).toISOString(), now), "back today");
		assert.equal(backIn(new Date(2026, 10, 29, 1, 0).toISOString(), now), "back tomorrow");
		assert.equal(backIn(new Date(2026, 11, 1, 9, 0).toISOString(), now), "back in 3 days");
	});
	it("shows nothing without a date", () => {
		assert.equal(backIn(undefined, now), null);
		assert.equal(backIn("not a date", now), null);
	});
});

describe("calibration", () => {
	it("calls out a confident error and an unsure right answer only", () => {
		assert.deepEqual(calibration(false, 90), { text: "confident error · you were 90% sure", tone: "again" });
		assert.deepEqual(calibration(true, 40), { text: "you were only 40% sure", tone: "none" });
		assert.equal(calibration(true, 80), null);
		assert.equal(calibration(false, 60), null);
	});
});
