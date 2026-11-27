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
const { ProgressPanel, statRows, weekTitle, dayTile } = await import("../components/progress-panel.tsx");

const fx = (f: string) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "learn", f), "utf-8")) as WeekBlock;
const week = fx("week.json");
const last = fx("week-last.json");
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

test("the stats rows are the spec's, this week against last", () => {
	const rows = statRows(week, last);
	assert.deepEqual(rows.map((r) => [r.label, r.now, r.last]), [
		["Days you reviewed", "3 of 4 so far", "5 of 7"],
		["Days you finished the daily set", "1", "0"],
		["Answered from memory", "20 of 31 (65%)", "25 of 39 (64%)"],
		["Right while sure (80%+)", "9 of 12", "10 of 14"],
		["Wrong while sure (80%+)", "3", "none"],
		["Time per concept card", "260 s · aim under 150 s", "240 s"],
		["LeetCode", "9 logged: 6 alone · 1 with hints · 2 gave up", "24: 16 · 5 · 3"],
	].map((r) => [r[0], r[1], r[2]]));
	assert.deepEqual(rows[4]!.alert, ["Rotate in place", "Contiguous Array", "Valid Sudoku"]);
});

test("title names the weekdays; a month end names both months", () => {
	assert.equal(weekTitle(week), "This week · Mon 23 – Sun 29 Nov");
	assert.equal(weekTitle({ ...week, start: "2026-11-30", end: "2026-12-06" }), "This week · Mon 30 Nov – Sun 6 Dec");
});

test("day tile hover reads as a sentence; empty and future days are told apart", () => {
	const fri = { ...week.days[4]!, problems: { done: 8, recalled: 6, helped: 1, missed: 1, confident_errors: 0 }, concepts: { done: 0, recalled: 0, helped: 0, missed: 0, confident_errors: 0 }, practice: { logged: 3, solved: 2, helped: 0, gave_up: 1 } };
	assert.equal(dayTile(fri).hover, `${"Fri 27"}: 8 cards (6 from memory, 1 with help, 1 missed) · LeetCode 3 (2 alone, 1 gave up)`);
	const quiet = { ...fri, problems: { ...fri.problems, done: 0, recalled: 0, helped: 0, missed: 0 }, practice: { logged: 0, solved: 0, helped: 0, gave_up: 0 } };
	assert.equal(dayTile(quiet).empty, true);
	assert.equal(dayTile({ ...quiet, review_day: null }).future, true);
});

test("the panel renders tiles, both legends, this week and last week columns, and names wrong-while-sure cards", () => {
	const html = renderToStaticMarkup(<ProgressPanel week={week} last={last} onClose={() => {}} />);
	const out = text(html);
	assert.match(out, /This week · Mon 23 – Sun 29 Nov/);
	assert.equal(html.match(/data-testid="day-tile"/g)?.length, 7);
	assert.equal(html.match(/data-today="true"/g)?.length, 1);
	assert.match(out, /from memory with help missed/);
	assert.match(out, /LeetCode: alone with hints gave up/);
	assert.match(out, /this week last week/);
	assert.match(out, /Right while sure \(80%\+\) is your confidence trustworthy 9 of 12/);
	assert.match(out, /Rotate in place, Contiguous Array, Valid Sudoku/);
	assert.doesNotMatch(out, /Calibration|Confident errors|Progress/);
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
