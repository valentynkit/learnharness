/** Teach queue render tests: the home's queued-topic buttons (Teach mode). */
import React from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { TeachQueueList, teachOpening } from "../components/teach-queue.tsx";

const topics = [
	{ id: "algo.loop-invariant-statement", title: "Stating a loop invariant", lane: "algorithms", evidence: ["quiz 10-31 item 3", "quiz 11-01 item 2"], confident: true },
	{ id: "algo.whole-run-cost", title: "Counting a whole run", lane: "algorithms", evidence: ["quiz 10-31 item 1"], confident: false },
];

describe("TeachQueueList", () => {
	it("renders one button per topic, in order, with its evidence count", () => {
		const html = renderToStaticMarkup(<TeachQueueList topics={topics} onPick={() => {}} />);
		assert.match(html, /Up next to learn/);
		assert.ok(html.indexOf("Stating a loop invariant") < html.indexOf("Counting a whole run"));
		assert.equal(html.match(/data-testid="teach-queue-topic"/g)?.length, 2);
		assert.match(html, /quiz 10-31 item 3/, "evidence rides the tooltip");
	});

	it("renders nothing for an empty queue", () => {
		assert.equal(renderToStaticMarkup(<TeachQueueList topics={[]} onPick={() => {}} />), "");
	});

	it("the opening message names the topic id and title", () => {
		assert.equal(teachOpening(topics[0]!), "teach algo.loop-invariant-statement: Stating a loop invariant");
	});
});
