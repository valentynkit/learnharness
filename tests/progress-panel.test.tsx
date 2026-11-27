import React, { act } from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { parseHTML } from "linkedom";
import type { WeekBlock } from "../src/core/contracts/review.ts";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, { window: dom.window, document: dom.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
Object.assign(dom.document, { oninput: null });
const { createRoot } = await import("react-dom/client");
const { ProgressPanel, progressLines } = await import("../components/progress-panel.tsx");

const fx = (f: string) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "learn", f), "utf-8")) as WeekBlock;
const week = fx("week.json");
const last = fx("week-last.json");
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

test("lines are the spec's, this week against last", () => {
	assert.deepEqual(progressLines(week, last), {
		title: "Progress · 23–29 Nov",
		rows: [
			["Review days", "3 of 4 so far · plan reached 1", "5 · 0"],
			["Recall", "20 of 31 recalled from memory", "25 of 39"],
			["Confident errors", "3: Rotate in place, Contiguous Array, Valid Sudoku", ""],
			["Calibration", "at 80%+ sure: 9 of 12 right", "10 of 14"],
			["Concepts", "5 cards · 260 s each (aim < 150 s)", ""],
			["LeetCode", "9 logged · 6 solved · 1 with hints · 2 gave up", "24 · 16 · 5 · 3"],
		],
	});
});

test("a week across a month end, no confident errors, no last week", () => {
	const w = { ...week, start: "2026-11-30", end: "2026-12-06", total: { ...week.total, confident_errors: [] } };
	const l = progressLines(w, null);
	assert.equal(l.title, "Progress · 30 Nov–6 Dec");
	assert.deepEqual(l.rows[2], ["Confident errors", "none", ""]);
	assert.equal(l.rows[0]![2], "");
});

test("the panel renders the lines and the last-week header", () => {
	const out = text(renderToStaticMarkup(<ProgressPanel week={week} last={last} onClose={() => {}} />));
	assert.match(out, /Progress · 23–29 Nov/);
	assert.match(out, /last week/);
	assert.match(out, /Calibration at 80%\+ sure: 9 of 12 right 10 of 14/);
});

test("a CLI failure shows Review unavailable", () => {
	assert.match(text(renderToStaticMarkup(<ProgressPanel week={null} last={null} error="learn: no store" onClose={() => {}} />)), /Review unavailable: learn: no store/);
});

test("Esc closes the panel", async () => {
	let closed = 0;
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	await act(async () => root.render(<ProgressPanel week={week} last={last} onClose={() => { closed++; }} />));
	try {
		await act(async () => { window.dispatchEvent(Object.assign(new dom.window.Event("keydown", { bubbles: true, cancelable: true }), { key: "Escape" })); });
		assert.equal(closed, 1);
	} finally { await act(async () => root.unmount()); host.remove(); }
});
