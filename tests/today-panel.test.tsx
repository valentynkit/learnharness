import React from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { TodayPanel, deckCells } from "../components/today-panel.tsx";
import { findTodayReview, reviewTitle, startTodayReview, type ReviewChatRow } from "../components/review-chat.ts";
import type { DeckBlock, TodayBlock, WeekBlock } from "../src/core/contracts/review.ts";

const fx = (f: string) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "learn", f), "utf-8"));
const today = fx("today.json") as TodayBlock;
const week = fx("week.json") as WeekBlock;
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ").trim();
const deck = (over: Partial<DeckBlock>): DeckBlock => ({ ...today.problems, ...over });
const block = (p: Partial<DeckBlock>, c: Partial<DeckBlock>, rest: Partial<TodayBlock> = {}): TodayBlock => ({ ...today, ...rest, problems: deck(p), concepts: deck({ ...today.concepts, ...c }) });
const render = (props: Partial<React.ComponentProps<typeof TodayPanel>> = {}) =>
	renderToStaticMarkup(<TodayPanel today={today} week={week} conceptsEnabled onStart={() => {}} onProgress={() => {}} {...props} />);

describe("Daily review panel", () => {
	it("title, one bar per card of today's set, counts with nouns, Start review and the week line", () => {
		const html = render();
		const out = text(html);
		assert.match(out, /Daily review/);
		assert.match(out, /~23 min left/);
		assert.match(out, /Problem cards.*10 of 15 in today's set/);
		assert.match(out, /Concept cards.*0 of 4 in today's set/);
		assert.match(out, /from memory with help missed to do/);
		assert.match(out, /Start review/);
		assert.match(out, /This week reviewed on 3 of 4 days Week →/);
		assert.doesNotMatch(out, /\bplan\b|Progress|Recalled/i);
		// 15 problem cells + 4 concept cells: 6 from memory, 3 with help, 1 missed, 5 to do
		assert.equal(html.match(/bg-\[var\(--result-good\)\]/g)?.length, 6 + 1 + 1); // one palette (spec 2026-11-28 coherent UX §4.1); // cells, legend swatch, the LeetCode dot
		assert.equal(html.match(/bg-muted-foreground\/25/g)?.length, 5 + 4 + 1); // cells and the legend swatch
	});

	it("deckCells: results first, to do after, cards past the set after the divider", () => {
		assert.deepEqual(deckCells(deck({ plan: 4, done: 2, recalled: 1, helped: 1, missed: 0 })), { set: ["good", "help", "todo", "todo"], extra: [] });
		assert.deepEqual(deckCells(deck({ plan: 2, done: 4, recalled: 2, helped: 1, missed: 1 })), { set: ["good", "good"], extra: ["help", "miss"] });
	});

	it("Concepts not shipped: the row points at /warmup and the minutes are problem cards only", () => {
		const out = text(render({ conceptsEnabled: false }));
		assert.match(out, /Concept cards · off/);
		assert.match(out, /~5 min left/);
	});

	it("both decks past their set: the set is done, k reviews more, Review more (optional)", () => {
		const t = block({ state: "plan_done", done: 17, plan: 15, recalled: 17, helped: 0, missed: 0, left: 3 }, { state: "plan_done", done: 4, plan: 4, recalled: 4, helped: 0, missed: 0, left: 2, secs: 600 });
		const out = text(render({ today: t }));
		assert.match(out, /Today's set done · more are optional/);
		assert.match(out, /Review more \(optional\)/);
		assert.match(out, /✓ 15 of 15 done · 2 extra/);
		assert.doesNotMatch(out, /Start review/);
	});

	it("both decks done: the day's total in the header and no button", () => {
		const t = block({ state: "done", done: 14, plan: 14, recalled: 11, helped: 2, missed: 1, left: 0, secs: 700 }, { state: "done", done: 4, plan: 4, recalled: 3, helped: 1, missed: 0, left: 0, secs: 620 });
		const html = render({ today: t });
		assert.match(text(html), /Daily review ✓ done · 18 cards · 22 min/);
		assert.doesNotMatch(html, /<button[^>]*data-testid="(start|more)-review"/);
	});

	it("both decks empty: nothing due, never 0 cards", () => {
		const e = { state: "empty" as const, done: 0, plan: 0, left: 0, minutes_left: 0 };
		const out = text(render({ today: block(e, e) }));
		assert.match(out, /Daily review · nothing due today/);
		assert.doesNotMatch(out, /0 cards|Start review/);
	});

	it("the LeetCode row is a sentence, only when something was logged", () => {
		const p = { logged: 3, solved: 1, helped: 1, gave_up: 1 };
		const html = render({ today: { ...today, practice: p } });
		assert.match(text(html), /LeetCode today 3 logged: 1 solved alone · 1 with hints · 1 gave up/);
		assert.match(html, /title="Problems logged with `learn log` in your LeetCode session today\."/);
		assert.doesNotMatch(text(render({ today: { ...today, practice: { logged: 0, solved: 0, helped: 0, gave_up: 0 } } })), /LeetCode/);
	});

	it("six or more LeetCode problems show counts per outcome, five show dots", () => {
		const many = render({ today: { ...today, practice: { logged: 8, solved: 4, helped: 3, gave_up: 1 } } });
		assert.match(many, /data-testid="practice-counts"/);
		assert.match(text(many), /LeetCode today 4 3 1 8 logged: 4 solved alone · 3 with hints · 1 gave up/);
		assert.doesNotMatch(render({ today: { ...today, practice: { logged: 5, solved: 3, helped: 1, gave_up: 1 } } }), /practice-counts/);
	});

	it("a CLI failure says so and offers no start", () => {
		const html = render({ today: null, error: "learn: no store" });
		assert.match(text(html), /Review unavailable: learn: no store/);
		assert.doesNotMatch(html, /Start review/);
	});

	it("a short window collapses the deck rows into the button line", () => {
		const out = text(render({ short: true }));
		assert.match(out, /Start review · 10 of 15 · 0 of 4/);
		assert.doesNotMatch(out, /Problem cards/);
	});

	it("nothing before the first load, and the button is disabled while starting", () => {
		assert.equal(render({ today: null }), "");
		assert.match(render({ busy: true }), /data-testid="start-review"[^>]*disabled=""|disabled=""[^>]*data-testid="start-review"/);
	});
});

describe("review chat lookup", () => {
	const row = (id: string, over: Record<string, unknown> = {}) => ({ id, title: "Review · Fri 27 Nov", kind: "practice", activity: "review", createdAt: new Date(2026, 10, 27, 9).toISOString(), updatedAt: new Date(2026, 10, 27, 10).toISOString(), ...over }) as unknown as ReviewChatRow;

	it("title format", () => {
		assert.equal(reviewTitle(new Date(2026, 10, 27, 23, 59)), "Review · Fri 27 Nov");
		assert.equal(reviewTitle(new Date(2026, 0, 4)), "Review · Sun 4 Jan");
	});

	it("finds today's chat by activity and local date, and the legacy title", () => {
		assert.equal(findTodayReview([row("a")], "2026-11-27")?.id, "a");
		assert.equal(findTodayReview([row("a", { createdAt: new Date(2026, 10, 26, 22).toISOString() })], "2026-11-27"), undefined);
		assert.equal(findTodayReview([row("old", { title: "Review 2026-11-27", activity: undefined })], "2026-11-27")?.id, "old");
		assert.equal(findTodayReview([row("x", { title: "quiz rust", activity: undefined })], "2026-11-27"), undefined);
		assert.equal(findTodayReview([row("a"), row("b", { updatedAt: new Date(2026, 10, 27, 12).toISOString() })], "2026-11-27")?.id, "b");
	});

	it("Start review creates the day's chat once and reopens it afterwards", async () => {
		const created: unknown[] = [];
		const chats: unknown[] = [];
		const fetchLike = (async (url: string, init?: RequestInit) => {
			if (init?.method === "POST") {
				const body = JSON.parse(String(init.body));
				created.push(body);
				chats.push(row("new1", { title: body.title }));
				return new Response(JSON.stringify({ id: "new1" }));
			}
			return new Response(JSON.stringify({ chats }));
		}) as unknown as typeof fetch;
		const now = new Date(2026, 10, 27, 10);
		assert.equal(await startTodayReview(fetchLike, now), "/chat/new1?start=1");
		assert.equal(await startTodayReview(fetchLike, now), "/chat/new1?start=1");
		assert.deepEqual(created, [{ title: "Review · Fri 27 Nov", kind: "practice", activity: "review" }]);
	});

	it("a legacy-titled chat of the day is reused, not duplicated", async () => {
		let posts = 0;
		const fetchLike = (async (_u: string, init?: RequestInit) => {
			if (init?.method === "POST") { posts++; return new Response(JSON.stringify({ id: "zzz" })); }
			return new Response(JSON.stringify({ chats: [row("leg", { title: "Review 2026-11-27", activity: undefined })] }));
		}) as unknown as typeof fetch;
		assert.equal(await startTodayReview(fetchLike, new Date(2026, 10, 27, 10)), "/chat/leg?start=1");
		assert.equal(posts, 0);
	});
});

// Phase 6 plan Task 6: the set hint says the configured minutes.
describe("set hint", () => {
	it("reads each deck's budget minutes", () => {
		const html = render({ today: block({ state: "in_plan", budget_minutes: 20 }, { state: "in_plan", budget_minutes: 23 }) });
		assert.match(html, /title="As many cards as fit in 20 min \(problems\) \/ 23 min \(concepts\) at your usual pace\. More are optional\."/);
		assert.ok(!html.includes("12 min (problems)"));
	});
	it("without budgets it names no minutes", () => {
		const html = render();
		assert.match(html, /title="As many cards as fit in your daily minutes at your usual pace\. More are optional\."/);
	});
});
