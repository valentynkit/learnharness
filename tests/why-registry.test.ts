// The `w` key's target: the last mounted Why fold in document order (phase 2 plan Task 4, ruling 5).
import assert from "node:assert/strict";
import { test } from "node:test";
import { registerWhy, toggleLatestWhy } from "../components/why-registry.ts";

// Node.DOCUMENT_POSITION_FOLLOWING
const FOLLOWING = 4;
const fakeEl = (pos: number) => ({ pos, compareDocumentPosition: (o: { pos: number }) => (o.pos > pos ? FOLLOWING : 2) }) as unknown as Element;

test("toggles only the entry last in document order", () => {
	const hits: string[] = [];
	const later = fakeEl(2), earlier = fakeEl(1);
	const offA = registerWhy({ el: () => later, toggle: () => hits.push("later") });
	const offB = registerWhy({ el: () => earlier, toggle: () => hits.push("earlier") });
	assert.equal(toggleLatestWhy(), true);
	assert.deepEqual(hits, ["later"]);
	offA(); offB();
});

test("returns false with nothing registered", () => {
	assert.equal(toggleLatestWhy(), false);
});
