// The `w` key's target is the last Why fold in document order (phase 2 plan Task 4, ruling 5);
// the mounted-card case is in why-key.test.tsx.
import assert from "node:assert/strict";
import { test } from "node:test";
import { toggleLatestWhy } from "../components/why-registry.ts";

test("returns false with nothing registered and no document", () => {
	assert.equal(toggleLatestWhy(), false);
});
