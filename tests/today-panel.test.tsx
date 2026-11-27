import React from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { TodayPanel } from "../components/today-panel.tsx";
import { findTodayReview, reviewTitle, startTodayReview, type ReviewChatRow } from "../components/review-chat.ts";
import type { DeckBlock, TodayBlock, WeekBlock } from "../src/core/contracts/review.ts";

const fx = (f: string) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "learn", f), "utf-8"));
const today = fx("today.json") as TodayBlock;
const week = fx("week.json") as WeekBlock;
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const deck = (over: Partial<DeckBlock>): DeckBlock => ({ ...today.problems, ...over });
const block = (p: Partial<DeckBlock>, c: Partial<DeckBlock>, rest: Partial<TodayBlock> = {}): TodayBlock => ({ ...today, ...rest, problems: deck(p), concepts: deck({ ...today.concepts, ...c }) });
const render = (props: Partial<React.ComponentProps<typeof TodayPanel>> = {}) =>
	renderToStaticMarkup(<TodayPanel today={today} week={week} conceptsEnabled onStart={() => {}} onProgress={() => {}} {...props} />);

describe("Today panel", () => {
	it("week dots, deck rows and the Start review button with the minutes", () => {
		const out = text(render());
		assert.match(out, /Today/);
		assert.match(out, /Mon ● Tue ○ Wed ● Thu ● Fri · Sat · Sun ·/);
		assert.match(out, /Problems.*10 \/ 15/);
		assert.match(out, /Concepts.*0 \/ 4/);
		assert.match(out, /Start review · ~23 min/);
		assert.match(out, /Progress/);
	});

	it("Concepts not shipped: the Concepts row points at /warmup and the minutes are Problems only", () => {
		const out = text(render({ conceptsEnabled: false }));
		assert.match(out, /Concepts · \/warmup in Claude Code/);
		assert.match(out, /Start review · ~5 min/);
	});

	it("both decks past their plan: Plan done and a quiet More", () => {
		const t = block({ state: "plan_done", done: 15 }, { state: "plan_done", done: 4 });
		const out = text(render({ today: t }));
		assert.match(out, /Plan done ✓/);
		assert.match(out, /More/);
		assert.doesNotMatch(out, /Start review/);
	});

	it("both decks done: the day's total and no button", () => {
		const t = block({ state: "done", done: 20, recalled: 15, left: 0 }, { state: "done", done: 14, recalled: 11, left: 0 });
		const html = render({ today: t });
		assert.match(text(html), /Review done · 34 cards · 26 recalled/);
		assert.doesNotMatch(html, /<button[^>]*data-testid="start-review"/);
	});

	it("both decks empty: nothing due, never 0 cards", () => {
		const e = { state: "empty" as const, done: 0, plan: 0, left: 0, minutes_left: 0 };
		const out = text(render({ today: block(e, e) }));
		assert.match(out, /Nothing due today/);
		assert.doesNotMatch(out, /0 cards|Start review/);
	});

	it("the LeetCode row only when something was logged", () => {
		assert.match(text(render()), /LeetCode 1 solved today/);
		assert.doesNotMatch(text(render({ today: { ...today, practice: { logged: 0, solved: 0, helped: 0, gave_up: 0 } } })), /LeetCode/);
	});

	it("a CLI failure says so and offers no start", () => {
		const html = render({ today: null, error: "learn: no store" });
		assert.match(text(html), /Review unavailable: learn: no store/);
		assert.doesNotMatch(html, /Start review/);
	});

	it("a short window collapses the deck rows into the button line", () => {
		const out = text(render({ short: true }));
		assert.match(out, /Start review · 10\/15 · 0\/4/);
		assert.doesNotMatch(out, /Problems/);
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
