// Quiz rows in Today and Week (spec 2026-11-28 coherent UX §5.2, phase 3 plan Task 7).
import React from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { TodayPanel } from "../components/today-panel.tsx";
import { dayTile, statRows } from "../components/progress-panel.tsx";
import type { QuizBlock, TodayBlock, WeekBlock } from "../src/core/contracts/review.ts";

const fx = (f: string) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "learn", f), "utf-8"));
const today = fx("today.json") as TodayBlock;
const week = fx("week.json") as WeekBlock;
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const quiz: QuizBlock = { runs: 1, items: 3, right: 1, partly: 1, missed: 1, confident_errors: 1 };
const panel = (t: TodayBlock) => text(renderToStaticMarkup(<TodayPanel today={t} week={week} conceptsEnabled onStart={() => {}} onProgress={() => {}} />));

describe("Today", () => {
	it("shows the quiz row when items were graded today", () => {
		assert.match(panel({ ...today, quiz }), /Quiz today .*3 items · 1 right · 1 confident error/);
	});
	it("no quiz block (older CLI) or no items: no row", () => {
		assert.doesNotMatch(panel(today), /Quiz today/);
		assert.doesNotMatch(panel({ ...today, quiz: { ...quiz, items: 0, right: 0, partly: 0, missed: 0, confident_errors: 0 } }), /Quiz today/);
	});
});

describe("Week", () => {
	it("adds a Quiz stat row only when the week has a quiz total", () => {
		const withQuiz = { ...week, total: { ...week.total, quiz } };
		const row = statRows(withQuiz, null).find((r) => r.label === "Quiz");
		assert.equal(row?.now, "3 items: 1 right · 1 partly · 1 missed");
		assert.equal(statRows(week, null).find((r) => r.label === "Quiz"), undefined);
	});
	it("a day's hover counts its quiz items, and a quiz-only day is not empty", () => {
		const day = { ...week.days[0]!, problems: { done: 0, recalled: 0, helped: 0, missed: 0, confident_errors: 0 }, concepts: { done: 0, recalled: 0, helped: 0, missed: 0, confident_errors: 0 }, practice: { logged: 0, solved: 0, helped: 0, gave_up: 0 }, review_day: false, quiz };
		const t = dayTile(day);
		assert.match(t.hover, /Quiz 3 \(1 right, 1 partly, 1 missed\)/);
		assert.equal(t.empty, false);
	});
});
