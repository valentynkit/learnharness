// Keys stand down behind layers; every bound key is listed (spec 2026-11-28 coherent UX §5.7, phase 6 plan Task 4).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { parseHTML } from "linkedom";
import { KEYBOARD_ACTIONS, keyboardTable, layerOpen } from "../src/core/keyboard.ts";

describe("layers", () => {
	it("an open dialog or menu is a layer; a closed page is not", () => {
		const { document } = parseHTML("<html><body><main></main></body></html>");
		assert.equal(layerOpen(document as unknown as Document), false);
		const d = document.createElement("div");
		d.setAttribute("role", "dialog");
		document.body.append(d);
		assert.equal(layerOpen(document as unknown as Document), true);
		d.setAttribute("role", "menu");
		assert.equal(layerOpen(document as unknown as Document), true);
	});
});

describe("registry", () => {
	it("lists every key the Review and question docks bind", () => {
		const has = (binding: string, word: RegExp) => KEYBOARD_ACTIONS.some((a) => a.binding === binding && word.test(a.label));
		assert.ok(has("r", /retry/i), "r retry");
		assert.ok(has("arrowleft", /confidence/i) && has("arrowright", /confidence/i), "←/→ confidence");
		assert.ok(has("alt+arrowleft", /confidence/i) && has("alt+arrowright", /confidence/i), "Alt+←/→ in a field");
		assert.ok(has("1-4", /pick/i), "digit picks");
		assert.ok(has("1-4", /flag reason/i), "flag reasons");
	});
	it("docs/keyboard.md is the registry's table", () => {
		const doc = readFileSync(path.join(import.meta.dirname, "..", "docs", "keyboard.md"), "utf-8");
		const table = doc.slice(doc.indexOf("<!-- keys:start -->") + "<!-- keys:start -->".length, doc.indexOf("<!-- keys:end -->")).trim();
		assert.equal(table, keyboardTable());
	});
});
