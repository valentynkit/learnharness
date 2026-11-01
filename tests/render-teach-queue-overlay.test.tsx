/** Teach queue overlay render tests: the full backlog view opened from the home panel. */
import React from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { TeachQueueOverlay, type TeachQueueOverlayProps } from "../components/teach-queue-overlay.tsx";
import type { DoneTopic, TeachTopic } from "../components/teach-queue.tsx";

const topics: TeachTopic[] = [
	{ id: "algo.live-a", title: "Live A", lane: "algorithms", evidence: [{ text: "e1" }], confident: true, origin: "practice", added: "2026-10-28" },
	{ id: "algo.old-b", title: "Old B", lane: "algorithms", evidence: [{ text: "e2" }], confident: false, stale: true },
	{ id: "algo.live-c", title: "Live C", lane: "algorithms", evidence: [], confident: false },
];
const done: DoneTopic[] = [
	{ id: "algo.taught", title: "Was taught", how: "taught", at: "2026-11-01" },
	{ id: "algo.dropped", title: "Was dropped", how: "dropped", reason: "covered by cards", at: "2026-11-01" },
	{ id: "algo.merged", title: "Was merged", how: "merged", into: "algo.live-a", at: "2026-11-01" },
];
const render = (props: Partial<TeachQueueOverlayProps> = {}) =>
	renderToStaticMarkup(<TeachQueueOverlay open topics={topics} done={done} today="2026-11-01" write={async () => null} onStart={() => {}} onContinue={() => {}} onClose={() => {}} {...props} />);

describe("TeachQueueOverlay", () => {
	it("renders nothing when closed", () => {
		assert.equal(render({ open: false }), "");
	});

	it("is a modal dialog with both tabs and counts", () => {
		const html = render();
		assert.match(html, /role="dialog"[^>]*aria-modal="true"/);
		assert.match(html, /Queued \(3\)/);
		assert.match(html, /Done \(3\)/);
		assert.match(html, /aria-label="Close the backlog"/);
	});

	it("queued: live rows in file order, stale topics in their own collapsed group", () => {
		const html = render();
		assert.equal(html.split('data-testid="teach-backlog-row"').length - 1, 2);
		assert.ok(html.indexOf("Live A") < html.indexOf("Live C"));
		assert.match(html, /Stale \(no new evidence for 4 weeks\) · 1/);
		assert.doesNotMatch(html, /Old B/, "the stale group starts collapsed");
		assert.match(html, /aria-label="Wrong at high confidence"|Wrong at high confidence/);
		assert.doesNotMatch(html, /Search titles/, "no search up to 10 topics");
	});

	it("shows a search field past 10 topics", () => {
		const many = Array.from({ length: 11 }, (_, i) => ({ id: `algo.t${i}`, title: `T${i}`, lane: "", evidence: [], confident: false }));
		assert.match(render({ topics: many }), /Search titles/);
	});

	it("done tab: Restore on dropped only, with how, reason and merge target", () => {
		const html = render({ initialTab: "done" });
		const [taught, dropped, merged] = html.split('data-testid="teach-backlog-done"').slice(1);
		assert.doesNotMatch(taught!, /Restore/);
		assert.match(dropped!, /Restore/);
		assert.match(dropped!, /covered by cards/);
		assert.match(merged!, /merged into algo\.live-a/);
		assert.doesNotMatch(merged!, /Restore/);
	});

	it("read-only (no write): says so and hides Restore", () => {
		const html = render({ initialTab: "done", write: undefined });
		assert.match(html, /Editing needs the app started with learn app/);
		assert.doesNotMatch(html, /Restore/);
	});
});
