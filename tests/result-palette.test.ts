// One result palette (spec 2026-11-28 coherent UX §4.1, §6 phase 5): the old --res-* and --rate-* names are gone.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("globals.css defines only the --result-* palette", () => {
	const css = readFileSync("app/globals.css", "utf8");
	assert.doesNotMatch(css, /--res-|--rate-/);
	for (const t of ["good", "help", "miss", "easy", "neutral"]) assert.match(css, new RegExp(`--result-${t}:`));
});

test("v1 reveal folds have distinct ids and labels come from the glossary", async () => {
	const src = readFileSync("src/core/reveal-model.ts", "utf8");
	assert.doesNotMatch(src, /label: "(Your pick|Key|Why)"/);
	assert.doesNotMatch(src, /"Don't know"/);
	assert.doesNotMatch(readFileSync("components/review-reveal.tsx", "utf8"), /id: "idea", label: GLOSSARY\.wholeIdea/);
});
