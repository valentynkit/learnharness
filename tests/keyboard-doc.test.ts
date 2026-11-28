// One key registry and its doc (spec 2026-11-28 coherent UX §5.7, §6 phase 5; plan Task 4).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { KEYBOARD_ACTIONS, docBinding, keyboardTable } from "../src/core/keyboard.ts";

test("docs/keyboard.md's table is the registry", () => {
	const doc = readFileSync("docs/keyboard.md", "utf8");
	const block = doc.slice(doc.indexOf("<!-- keys:start -->") + "<!-- keys:start -->".length, doc.indexOf("<!-- keys:end -->")).trim();
	assert.equal(block, keyboardTable().trim());
});

test("the Review keys are in the registry, display-only", () => {
	const review = KEYBOARD_ACTIONS.filter((a) => a.label.startsWith("Review · "));
	for (const b of ["enter", "e", "s", "c", "b", "n", "d", "k", "q", "0", "o", "alt+h"]) {
		assert.ok(review.some((a) => a.binding === b), b);
	}
	assert.ok(review.every((a) => a.displayOnly));
});

test("doc bindings are platform-neutral", () => {
	assert.equal(docBinding("mod+shift+f"), "Mod+Shift+F");
	assert.equal(docBinding("alt+h"), "Alt+H");
	assert.equal(docBinding("enter"), "Enter");
	assert.equal(docBinding("?"), "?");
	assert.equal(docBinding("arrowdown"), "↓");
});
