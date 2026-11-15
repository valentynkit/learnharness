import React from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ReviewButton, reviewTitle } from "../components/home.tsx";
import { readOpeningPrompt } from "../components/opening-prompt.ts";
import { SessionStarter } from "../components/start-session.ts";
import { findOpenReviewChat } from "../components/review-chat.ts";
import { newFlashEndMarker, newFlashPose, newFlashResult } from "../src/core/flash.ts";

const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
beforeEach(() => {
	const data = new Map<string, string>();
	Object.defineProperty(globalThis, "sessionStorage", {
		configurable: true,
		value: { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } },
	});
});
afterEach(() => {
	if (original) Object.defineProperty(globalThis, "sessionStorage", original);
	else Reflect.deleteProperty(globalThis, "sessionStorage");
});

describe("Review button", () => {
	it("shows minutes and starts a practice chat whose opening prompt is flash", async () => {
		const html = renderToStaticMarkup(<ReviewButton minutes={12} onStart={() => {}} />);
		assert.match(html, />Review {2}~12 min</);
		assert.doesNotMatch(html, /disabled=""/);
		assert.equal(reviewTitle(new Date(2026, 10, 5, 23, 59)), "Review 2026-11-05");

		let sent: Record<string, unknown> = {};
		const fetchLike = (async (_url: string, init: RequestInit) => {
			sent = JSON.parse(String(init.body));
			return new Response(JSON.stringify({ id: "c9" }), { status: 200 });
		}) as unknown as typeof fetch;
		const target = await new SessionStarter().start({ title: "Review 2026-11-15", kind: "practice", openingPrompt: "flash" }, fetchLike);
		assert.equal(target, "/chat/c9");
		assert.equal(sent.kind, "practice");
		assert.equal(readOpeningPrompt("c9"), "flash");
	});

	it("disabled with nothing due", () => {
		const html = renderToStaticMarkup(<ReviewButton minutes={0} onStart={() => {}} />);
		assert.match(html, /disabled=""/);
		assert.match(html, />Review: nothing due</);
	});

	it("start-session stashes openingPrompt over the title", async () => {
		const fetchLike = (async () => new Response(JSON.stringify({ id: "c1" }), { status: 200 })) as unknown as typeof fetch;
		await new SessionStarter().start({ title: "T", openingPrompt: "flash" }, fetchLike);
		assert.equal(readOpeningPrompt("c1"), "flash");
		await new SessionStarter().start({ title: "Plain" }, (async () => new Response(JSON.stringify({ id: "c2" }), { status: 200 })) as unknown as typeof fetch);
		assert.equal(readOpeningPrompt("c2"), "Plain");
	});
});

describe("findOpenReviewChat", () => {
	const pose = newFlashPose({ token: "t", gist: "g", phrasing: "p", kind: "k", recall: false, multi: false, options: [], minutes: 1 });
	const callId = (pose.content[0] as { id: string }).id;
	const done = newFlashResult(callId, { item: pose.content[0]!.type === "toolCall" ? ((pose.content[0] as { arguments: unknown }).arguments as never) : (null as never), picks: [], dontKnow: false, conf: 50, secs: 1, ended: true });
	const fake = (chats: unknown[], records: Record<string, unknown[]>) =>
		(async (url: string) => {
			if (url === "/api/chats") return new Response(JSON.stringify({ chats }));
			const id = decodeURIComponent(url.split("/").pop()!);
			return new Response(JSON.stringify({ messages: records[id] ?? [] }));
		}) as unknown as typeof fetch;
	const row = (id: string, title = "Review 2026-11-15", kind = "practice") => ({ id, title, kind, updatedAt: "2026-11-15T10:00:00Z" });

	it("returns today's Review chat with a pending card, and ignores closed ones and other titles", async () => {
		assert.equal(await findOpenReviewChat("Review 2026-11-15", fake([row("a")], { a: [pose] })), "a");
		assert.equal(await findOpenReviewChat("Review 2026-11-15", fake([row("a")], { a: [pose, done, newFlashEndMarker(1, 1)] })), null);
		assert.equal(await findOpenReviewChat("Review 2026-11-15", fake([row("a", "Review 2026-11-14")], { a: [pose] })), null);
		assert.equal(await findOpenReviewChat("Review 2026-11-15", fake([row("a", "Review 2026-11-15", "teach")], { a: [pose] })), null);
		assert.equal(await findOpenReviewChat("Review 2026-11-15", (async () => { throw new Error("down"); }) as unknown as typeof fetch), null);
	});
});
