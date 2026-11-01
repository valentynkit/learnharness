/** Teach queue render tests: the home's queue panel above the Teach composer. */
import React from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { TeachQueuePanel, queuedAgo, shortDate, teachChatFor, teachOpening, type TeachTopic } from "../components/teach-queue.tsx";

const topics: TeachTopic[] = [
	{ id: "algo.loop-invariant-statement", title: "Stating a loop invariant as a formula", lane: "algorithms",
		goal: "State the invariant as a formula before writing the loop",
		evidence: [{ text: "quiz 10-31 item 3: gave the precondition", at: "2026-10-31" }, { text: "quiz 11-01 item 2: no formula", at: "2026-11-01", session: "chat_abc" }],
		confident: true, added: "2026-11-01", newest: "2026-11-01" },
	{ id: "algo.whole-run-cost-sum", title: "Counting a whole run", lane: "algorithms",
		evidence: [{ text: "quiz 10-31 item 1: no sum" }], confident: false, added: "2026-10-28" },
];
const render = (props: Partial<React.ComponentProps<typeof TeachQueuePanel>> = {}) =>
	renderToStaticMarkup(<TeachQueuePanel topics={topics} today="2026-11-01" onStart={() => {}} onContinue={() => {}} {...props} />);

describe("TeachQueuePanel", () => {
	it("opens the first topic with its evidence newest first, its markers and a start button; the rest are one line", () => {
		const html = render();
		assert.match(html, /Up next to learn/);
		assert.doesNotMatch(html, /2 of/, "no count");
		assert.match(html, />View all</, "the full view is always one click away");
		const [first, second] = html.split('data-testid="teach-queue-topic"').slice(1);
		assert.match(first!, /data-open="true"/);
		assert.match(first!, /Wrong at high confidence/);
		assert.match(first!, /2 times/);
		assert.match(first!, /queued today/);
		assert.ok(first!.indexOf("no formula") < first!.indexOf("gave the precondition"), "newest evidence first");
		assert.match(first!, /State the invariant as a formula/);
		assert.match(first!, /href="\/chat\/chat_abc"[^>]*>quiz 11-01 item 2: no formula/, "evidence with a session links to its chat");
		assert.doesNotMatch(html, /Leaves the queue/);
		assert.match(first!, /Start learning/);
		assert.match(second!, /data-open="false"/);
		assert.match(second!, /Counting a whole run/);
		assert.doesNotMatch(second!, /no sum/, "a closed row hides its evidence");
		assert.doesNotMatch(html, /[A-Z]{4,} [A-Z]{4,}/, "no all-caps labels");
	});

	it("shows Continue for a topic whose teaching chat exists, and in progress on a closed row", () => {
		const chats = [
			{ id: "c1", title: "teach algo.loop-invariant-statement: Stating a loop invariant as a formula", kind: "teach", createdAt: "2026-11-01T10:00:00Z" },
			{ id: "c2", title: "teach algo.whole-run-cost-sum: Counting a whole run", kind: "teach", createdAt: "2026-11-01T11:00:00Z" },
		];
		const html = render({ chats });
		assert.match(html, />Continue</);
		assert.doesNotMatch(html, /Start learning/);
		assert.match(html, /in progress/);
	});

	it("collapsed: one line with the next title, no rows", () => {
		const html = render({ initialCollapsed: true });
		assert.match(html, /data-testid="teach-queue-peek"[^>]*>Stating a loop invariant as a formula/);
		assert.doesNotMatch(html, /teach-queue-topic/);
		assert.match(html, /aria-label="Show the queue"/);
	});

	it("shows the top 5 and a View all link without a count when more are queued", () => {
		const many = Array.from({ length: 8 }, (_, i) => ({ id: `algo.t${i}`, title: `Topic ${i}`, lane: "algorithms", evidence: [], confident: false }));
		const html = render({ topics: many });
		assert.equal(html.split('data-testid="teach-queue-topic"').length - 1, 5);
		assert.doesNotMatch(html, /Topic 5/);
		assert.match(html, />View all</);
	});

	it("offers View all when something is done, even for a short queue", () => {
		assert.match(render({ done: [{ id: "algo.x", title: "X", how: "taught" }] }), />View all</);
	});

	it("renders nothing for an empty queue", () => {
		assert.equal(render({ topics: [] }), "");
	});
});

describe("teach queue helpers", () => {
	it("opening message, age, date", () => {
		assert.equal(teachOpening(topics[0]!), "teach algo.loop-invariant-statement: Stating a loop invariant as a formula");
		assert.equal(queuedAgo("2026-11-01", "2026-11-01"), "queued today");
		assert.equal(queuedAgo("2026-10-31", "2026-11-01"), "queued yesterday");
		assert.equal(queuedAgo("2026-10-28", "2026-11-01"), "queued 4 days ago");
		assert.equal(shortDate("2026-11-29"), "Nov 29");
	});

	it("a chat started before the topic was queued, or a practice chat, is not its session", () => {
		const t = topics[0]!;
		const title = teachOpening(t);
		assert.equal(teachChatFor(t, [{ id: "old", title, kind: "teach", createdAt: "2026-10-20T00:00:00Z" }]), undefined);
		assert.equal(teachChatFor(t, [{ id: "p", title, kind: "practice", createdAt: "2026-11-01T00:00:00Z" }]), undefined);
		assert.equal(teachChatFor(t, [
			{ id: "a", title, kind: "teach", createdAt: "2026-11-01T08:00:00Z" },
			{ id: "b", title, kind: "teach", createdAt: "2026-11-01T09:00:00Z" },
		])?.id, "b");
	});
});
