// The shared foundation: result tokens and type roles (spec 2026-11-28 coherent UX §4.1-4.2).
import assert from "node:assert/strict";
import * as fs from "node:fs";
import { describe, it } from "node:test";
import { ROLE, resultColor } from "../lib/type-roles.ts";

const css = fs.readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

describe("result tokens", () => {
	it("defines every result token in :root and .dark", () => {
		for (const t of ["good", "help", "miss", "easy", "neutral"]) {
			assert.equal((css.match(new RegExp(`--result-${t}:`, "g")) ?? []).length >= 2, true, t);
		}
		assert.equal((css.match(/--error:/g) ?? []).length >= 2, true);
	});
	it("maps a tone to its variable", () => {
		assert.equal(resultColor("miss"), "var(--result-miss)");
	});
});

describe("type roles", () => {
	it("reads at his reading size, in the prose face", () => {
		assert.match(ROLE.reading, /font-prose/);
		assert.match(ROLE.reading, /--lh-prose-size/);
		// His line height too, from Settings (phase 6 plan Task 6).
		assert.match(ROLE.reading, /leading-\[var\(--lh-prose-leading\)\]/);
		assert.match(ROLE.hisWords, /leading-\[var\(--lh-prose-leading\)\]/);
		assert.doesNotMatch(Object.values(ROLE).join(" "), /text-\[15px\]/);
	});
	it("keeps his words readable, never italic", () => {
		assert.doesNotMatch(ROLE.hisWords, /italic/);
		assert.match(ROLE.hisWords, /foreground\/80/);
	});
});
