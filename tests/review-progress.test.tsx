import React from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ReviewHandoff, ReviewProgress } from "../components/review-progress.tsx";
import { FlashEndLine } from "../components/flash-card-line.tsx";
import { handoffOf, reviewEndLines, summaryOf } from "../src/core/review.ts";
import type { DeckBlock, TodayBlock } from "../src/core/contracts/review.ts";

const today = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "learn", "today.json"), "utf-8")) as TodayBlock;
const withProblems = (over: Partial<DeckBlock>, rest: Partial<TodayBlock> = {}): TodayBlock => ({ ...today, ...rest, problems: { ...today.problems, ...over } });
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("ReviewProgress", () => {
	it("mid-card: counts and minutes, the other deck dimmed, no colours on the cells", () => {
		const html = renderToStaticMarkup(<ReviewProgress today={today} conceptsEnabled />);
		assert.match(text(html), /Problem cards 10 of 15 in today(&#x27;|')s set · ~5 min left/);
		assert.match(text(html), /Concept cards 0 of 4/);
		const cells = html.match(/data-testid="review-cell"[^>]*>/g) ?? [];
		assert.equal(cells.length, 15);
		assert.equal(cells.filter((c) => c.includes('data-filled="true"')).length, 10);
		for (const c of cells) assert.doesNotMatch(c, /emerald|amber|red|green|destructive|yellow/);
		assert.doesNotMatch(html, /%/);
	});

	it("hover title carries the buckets", () => {
		assert.match(renderToStaticMarkup(<ReviewProgress today={today} />), /title="6 from memory · 3 with help · 1 missed"/);
	});

	it("plan done: full bar and the k hint", () => {
		const t = withProblems({ state: "plan_done", done: 15, left: 20, minutes_left: 0 });
		const html = renderToStaticMarkup(<ReviewProgress today={t} />);
		assert.match(text(html), /Today&#x27;s set done · k more/);
		assert.equal((html.match(/data-filled="true"/g) ?? []).length, 15);
	});

	it("compact under 560 px", () => {
		assert.match(text(renderToStaticMarkup(<ReviewProgress today={today} compact conceptsEnabled />)), /^P 10\/15 · C 0\/4 · ~5 min$/);
	});

	it("Concepts slot points at /warmup while the deck is not shipped", () => {
		assert.match(text(renderToStaticMarkup(<ReviewProgress today={today} conceptsEnabled={false} />)), /Concept cards · off/);
		assert.match(text(renderToStaticMarkup(<ReviewProgress today={today} compact conceptsEnabled={false} />)), /^P 10\/15 · C off · ~5 min$/);
	});

	it("a session across midnight says new day instead of resetting the bar", () => {
		const html = renderToStaticMarkup(<ReviewProgress today={{ ...today, date: "2026-11-28" }} chatDate="2026-11-27" />);
		// A new day is a notice with its next action (spec 2026-11-28 coherent UX §5.6).
		assert.match(html, /data-testid="notice"[^>]*data-level="info"/);
		assert.match(text(html), /A new day\. Start review/);
		assert.doesNotMatch(html, /review-cell/);
	});

	it("an empty day says nothing is due, never 0 cards", () => {
		const t = withProblems({ state: "empty", done: 0, plan: 0, left: 0, minutes_left: 0 });
		const out = text(renderToStaticMarkup(<ReviewProgress today={t} />));
		assert.match(out, /Nothing due today/);
		assert.doesNotMatch(out, /0 cards/);
	});

	it("a CLI failure shows the first stderr line", () => {
		assert.match(text(renderToStaticMarkup(<ReviewProgress today={null} error="learn: no store" />)), /^Review unavailable: learn: no store$/);
	});

	it("renders nothing before the first load", () => {
		assert.equal(renderToStaticMarkup(<ReviewProgress today={null} />), "");
	});
});

describe("hand-off", () => {
	const crossed = withProblems({ state: "plan_done", done: 15, plan: 15, recalled: 11, helped: 3, missed: 1, secs: 610, left: 20, minutes_left: 0 });

	it("text is the spec's, with Enter start when Concepts can start", () => {
		const out = text(renderToStaticMarkup(<ReviewHandoff today={crossed} conceptsEnabled />));
		assert.match(out, /Problem cards 15 done in 11 min · 11 from memory · 3 with help · 1 missed/);
		assert.match(out, /Concept cards next 4 in today(&#x27;|')s set · ~18 min/);
		assert.match(out, /Enter start · k more problem cards · q stop/);
	});

	it("colours only here: recalled, helped, missed", () => {
		const html = renderToStaticMarkup(<ReviewHandoff today={crossed} conceptsEnabled />);
		// One result palette (spec 2026-11-28 coherent UX §4.1).
		assert.match(html, /--result-good/);
		assert.match(html, /--result-miss/);
	});

	it("without Concepts the slot points at /warmup and Enter finishes", () => {
		const out = text(renderToStaticMarkup(<ReviewHandoff today={crossed} conceptsEnabled={false} />));
		assert.match(out, /Concept cards · off/);
		assert.match(out, /Enter finish · k more problem cards · q stop/);
	});

	it("no k when the deck has nothing left", () => {
		const out = text(renderToStaticMarkup(<ReviewHandoff today={withProblems({ ...crossed.problems, state: "done", left: 0 })} conceptsEnabled />));
		assert.doesNotMatch(out, /k more problems/);
	});

	it("handoffOf: only on the card that crossed the plan", () => {
		assert.equal(handoffOf(today, true), null);
		assert.ok(handoffOf(crossed, true));
		assert.equal(handoffOf(withProblems({ ...crossed.problems, done: 16 }), true), null);
		assert.equal(handoffOf(withProblems({ state: "empty" }), true), null);
	});
});

describe("end lines", () => {
	const t: TodayBlock = {
		...today,
		problems: { ...today.problems, done: 15, recalled: 11, secs: 1000 },
		concepts: { ...today.concepts, done: 4, recalled: 3, secs: 740 },
		remember: { deck: "problems", title: "Rotate in place", conf: 90, key: "gcd(n, k) cycles of jumps by k" },
	};

	it("one line per deck and one Remember line", () => {
		assert.deepEqual(reviewEndLines(summaryOf(t)), [
			"Review done · Problem cards 15 · 11 from memory · Concept cards 4 · 3 from memory · 29 min",
			"Remember: Rotate in place · you said 90 · gcd(n, k) cycles of jumps by k",
		]);
	});

	it("a deck not worked is left out and no remember means one line", () => {
		const lines = reviewEndLines(summaryOf({ ...t, concepts: { ...t.concepts, done: 0, recalled: 0, secs: 0 }, remember: null }));
		assert.deepEqual(lines, ["Review done · Problem cards 15 · 11 from memory · 17 min"]);
	});

	it("the transcript line renders both", () => {
		const html = renderToStaticMarkup(<FlashEndLine data={{ items: 19, minutes: 29, review: summaryOf(t) }} />);
		assert.match(text(html), /Review done · Problem cards 15 · 11 from memory · Concept cards 4 · 3 from memory · 29 min/);
		assert.equal(text(html).match(/Review done/g)?.length, 1, "EndMarker adds the mode once");
		assert.match(html, /data-testid="end-marker"/);
		assert.match(text(html), /Remember: Rotate in place/);
		assert.doesNotMatch(html, /warmup/);
	});

	it("an old marker keeps the item line", () => {
		assert.match(text(renderToStaticMarkup(<FlashEndLine data={{ items: 3, minutes: 4 }} />)), /3 items, 4 min/);
	});
});

describe("set done tail", () => {
	it("offers d for the other deck when it has cards left", () => {
		const t = withProblems({ state: "plan_done", done: 15, left: 20, minutes_left: 0 });
		assert.match(text(renderToStaticMarkup(<ReviewProgress today={t} conceptsEnabled />)), /Today&#x27;s set done · k more · d concept cards/);
	});
	it("drops the d part when the other deck has nothing left or concepts are off", () => {
		const t = withProblems({ state: "plan_done", done: 15, left: 20, minutes_left: 0 }, { concepts: { ...today.concepts, left: 0, state: "done" } });
		const out = text(renderToStaticMarkup(<ReviewProgress today={t} conceptsEnabled />));
		assert.match(out, /Today&#x27;s set done · k more$|Today&#x27;s set done · k more /);
		assert.doesNotMatch(out, /d concept cards/);
		const off = withProblems({ state: "plan_done", done: 15, left: 20, minutes_left: 0 });
		assert.doesNotMatch(text(renderToStaticMarkup(<ReviewProgress today={off} conceptsEnabled={false} />)), /d concept cards/);
	});
	it("on the concept deck it offers d problem cards", () => {
		const t = { ...today, concepts: { ...today.concepts, state: "plan_done" as const, done: 4, left: 3 }, problems: { ...today.problems, left: 30, state: "in_plan" as const } };
		assert.match(text(renderToStaticMarkup(<ReviewProgress today={t} deck="concepts" conceptsEnabled />)), /set done · k more · d problem cards/);
	});
});
