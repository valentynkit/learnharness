// The new-day Start review: one start at a time, and a failure says so (phase 6 plan Task 6).
import React, { act } from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import type { TodayBlock } from "../src/core/contracts/review.ts";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, { window: dom.window, document: dom.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
const { createRoot } = await import("react-dom/client");
const { ReviewProgress } = await import("../components/review-progress.tsx");
const today = { ...JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "learn", "today.json"), "utf-8")), date: "2026-11-28" } as TodayBlock;

async function mount(onStartReview: () => Promise<void>) {
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	await act(async () => root.render(<ReviewProgress today={today} chatDate="2026-11-27" onStartReview={onStartReview} />));
	return { host, done: async () => { await act(async () => root.unmount()); host.remove(); } };
}
const click = async (el: Element) => act(async () => { el.dispatchEvent(new dom.window.Event("click", { bubbles: true })); });

test("a second click while starting does nothing", async () => {
	let calls = 0;
	let release!: () => void;
	const { host, done } = await mount(() => { calls++; return new Promise<void>((r) => (release = r)); });
	try {
		const btn = host.querySelector('[data-testid="notice"] button')!;
		await click(btn);
		await click(btn);
		assert.equal(calls, 1);
		await act(async () => release());
	} finally { await done(); }
});

test("a failed start shows an error notice", async () => {
	const { host, done } = await mount(() => Promise.reject(new Error("could not create the Review chat")));
	try {
		await click(host.querySelector('[data-testid="notice"] button')!);
		const err = host.querySelector('[data-testid="notice"][data-level="error"]');
		assert.ok(err, host.innerHTML);
		assert.match(err!.textContent!, /could not start the review/i);
	} finally { await done(); }
});
